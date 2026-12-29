#!/usr/bin/env python3
"""Runs the server as a program and checks what a sender and a reader see.

    test/e2e.py <server> disk
    test/e2e.py <server> s3 <endpoint>      an S3 service that has the bucket `e2e` or can make it

The server is killed with SIGKILL while requests are under way. Every record it had acknowledged must be there after a restart.
"""
import atexit
import base64
import datetime
import gzip
import http.client
import http.server
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

PASSWORD = "0123456789abcdef"
ADMIN = "Basic " + base64.b64encode(f"admin:{PASSWORD}".encode()).decode()
NOW = datetime.datetime.now(datetime.timezone.utc)


def stamp(seconds):
    return (NOW + datetime.timedelta(seconds=seconds)).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def check(ok, what):
    if not ok:
        raise SystemExit(f"FAILED: {what}")


class Server:
    def __init__(self, program, args, env=None, log=None):
        self.port = free_port()
        self.log = log or tempfile.NamedTemporaryFile("w+", suffix=".log", delete=False)
        settings = {"PATH": os.environ["PATH"], "IZCI_ADMIN_PASSWORD": PASSWORD, "IZCI_LISTEN": f"127.0.0.1:{self.port}", **(env or {})}
        self.process = subprocess.Popen([program, *args], env=settings, stdout=self.log, stderr=self.log)
        atexit.register(self.process.kill)

    def wait(self, seconds=20):
        end = time.time() + seconds
        while time.time() < end:
            if self.process.poll() is not None:
                break
            try:
                if self.call("GET", "/ready")[0] == 200:
                    return self
            except OSError:
                time.sleep(0.02)
        raise SystemExit(f"the server did not start:\n{open(self.log.name).read()}")

    def call(self, method, path, body=None, key=ADMIN, headers=None, connection=None):
        c = connection or http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        if isinstance(body, (dict, list)):
            body = json.dumps(body)
        c.request(method, path, body, {"Authorization": key, "Content-Type": "application/json", **(headers or {})})
        r = c.getresponse()
        data = r.read()
        if connection is None:
            c.close()
        return r.status, data

    def send(self, records, stream="web", **more):
        headers = {"X-P-Stream": stream, **more.pop("headers", {})}
        return self.call("POST", "/api/v1/ingest", records, headers=headers, **more)

    def query(self, stream="web", **members):
        body = {"stream": stream, "from": stamp(-86400), "to": stamp(86400), **members}
        status, data = self.call("POST", "/api/v1/query", body)
        check(status == 200, f"query {members}: {status} {data[:300]}")
        return json.loads(data)

    def kill(self):
        self.process.send_signal(signal.SIGKILL)
        self.process.wait()

    def stop(self, sent=signal.SIGTERM):
        self.process.send_signal(sent)
        check(self.process.wait(20) == 0, f"{sent.name} must end the server with 0")


def load(server, writer, acknowledged, stop):
    """Sends small requests, each with two records, until the server is gone."""
    n = 0
    connection = http.client.HTTPConnection("127.0.0.1", server.port, timeout=30)
    while not stop.is_set():
        ids = [f"{writer}-{n}-{i}" for i in range(2)]
        n += 1
        try:
            status, _ = server.send([{"timestamp": stamp(0), "level": "info", "message": "load", "id": i} for i in ids], "load",
                                    connection=connection)
        except (OSError, http.client.HTTPException):
            return
        if status == 200:
            acknowledged.extend(ids)


def survives_kills(program, args, env):
    acknowledged = []
    for turn in range(3):
        server = Server(program, args, env).wait()
        stop = threading.Event()
        writers = [threading.Thread(target=load, args=(server, f"{turn}{w}", acknowledged, stop)) for w in range(16)]
        for w in writers:
            w.start()
        time.sleep(1.0)
        server.kill()
        stop.set()
        for w in writers:
            w.join()
    server = Server(program, args, env).wait()
    total = server.query("load", aggregates=[{"fn": "count"}])["groups"][0]["count"]
    lost = [i for i in acknowledged[-300:] + acknowledged[:300]
            if len(server.query("load", filters=[{"field": "id", "op": "eq", "value": i}])["rows"]) != 1]
    check(not lost, f"acknowledged records are gone or there twice: {lost[:5]}")
    check(total >= len(acknowledged) > 100, f"{len(acknowledged)} records were acknowledged and {total} are there")
    server.stop()
    return len(acknowledged)


def two_servers(program, args, env):
    """Both write to one bucket at the same time."""
    servers = [Server(program, args, env).wait() for _ in range(2)]
    before = servers[0].query("both", aggregates=[{"fn": "count"}])["groups"]
    check(not before, "the stream must be new")
    sent = [0, 0]

    def write(which):
        for n in range(20):
            check(servers[which].send([{"timestamp": stamp(0), "n": n, "who": which}], "both")[0] == 200, "ingest with two servers")
            sent[which] += 1

    threads = [threading.Thread(target=write, args=(w,)) for w in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    for s in servers:
        s.stop()
    server = Server(program, args, env).wait()
    groups = {g["by"]["who"]: g["count"] for g in server.query("both", groupBy=["who"])["groups"]}
    check(groups == {"0": 20, "1": 20}, f"two servers wrote 20 each, found {groups}")
    server.stop()


def one_directory(program, args, env):
    """A second server must not touch the directory of the first, and takes over when it ends."""
    first = Server(program, args, env).wait()
    second = Server(program, args, env)
    time.sleep(0.5)
    check(second.process.poll() is None, "the second server must wait for the directory")
    first.stop()
    second.wait()
    second.stop()


def flushes_at_the_end(program, root):
    """A signal moves the journal into segments, so the catalog of a stopped server needs no journal entry."""
    for turn, sent in enumerate((signal.SIGTERM, signal.SIGINT), 1):
        server = Server(program, ["--data-dir", root]).wait()
        check(server.send([{"timestamp": stamp(0), "message": "last words"}] * 10)[0] == 200, "sending")
        server.stop(sent)
        catalog = json.loads(open(f"{root}/catalog/{max(os.listdir(root + '/catalog'))}").read())
        check(catalog["journalFrom"] > int(max(os.listdir(root + "/journal"))), f"{sent.name} leaves the journal: {catalog['journalFrom']}")
    server = Server(program, ["--data-dir", root]).wait()
    check(server.query(aggregates=[{"fn": "count"}])["groups"][0]["count"] == 20, "the rows after two stops")
    server.stop()


def api(program, args, env):
    server = Server(program, args, env).wait()
    records = [{"timestamp": stamp(-i), "level": "error" if i % 4 == 0 else "INFO", "message": f"request {i}", "service": "api",
                "http": {"status": 500 if i % 4 == 0 else 200}, "trace_id": f"t{i}", "password": "hunter2"} for i in range(500)]
    status, data = server.send(records)
    check((status, json.loads(data)) == (200, {"accepted": 500, "rejected": 0}), f"ingest: {status} {data}")

    page = server.query(limit=50)
    check([r["message"] for r in page["rows"]] == [f"request {i}" for i in range(50)] and page["more"], "the newest page")
    check(all(r["password"] == "[redacted]" and r["level"] in ("info", "error") for r in page["rows"]), "redaction and levels")
    page = server.query(limit=50, offset=50)
    check(page["rows"][0]["message"] == "request 50", "the second page")
    errors = server.query(filters=[{"field": "http.status", "op": "gte", "value": 500}], limit=1000)
    check(len(errors["rows"]) == 125 and errors["rows"][0]["http.status"] == 500, "a filter on a number")
    one = server.query(filters=[{"field": "trace_id", "op": "eq", "value": "t77"}])["rows"]
    check(len(one) == 1 and one[0]["message"] == "request 77", "one trace")
    text = server.query(filters=[{"field": "message", "op": "contains", "value": "QUEST 49"}], limit=100)
    check(len(text["rows"]) == 11, "words in a message")
    groups = server.query(groupBy=["level"], interval="1h", aggregates=[{"fn": "max", "field": "http.status"}])["groups"]
    count = {}
    for g in groups:
        count[g["by"]["level"]] = count.get(g["by"]["level"], 0) + g["count"]
    check(count == {"info": 375, "error": 125}, f"levels over time: {count}")

    check(server.send(gzip.compress(json.dumps(records[:3]).encode()), "zip", headers={"Content-Encoding": "gzip"})[0] == 200, "gzip")
    check(server.send("[{", "zip")[0] == 400 and server.send([1], "zip")[0] == 400, "bodies that are no records")
    check(server.send([{}], "a/b")[0] == 400 and server.send([{}], "")[0] == 400, "names of streams")
    try:
        check(server.send(b"[" + b" " * 9_000_000 + b"]", "zip")[0] == 413, "a body that is too large")
    except OSError:
        pass                            # the server may close before it has read all of it
    bomb = gzip.compress(b"[" + b" " * 9_000_000 + b"]")
    check(server.send(bomb, "zip", headers={"Content-Encoding": "gzip"})[0] == 413, "a body that is too large when unpacked")
    check(server.call("POST", "/api/v1/query", {"stream": "web"})[0] == 400, "a query without a time")
    streams = {s["name"]: s["rows"] for s in json.loads(server.call("GET", "/api/v1/streams")[1])["streams"]}
    check(streams["web"] == 500 and streams["zip"] == 3, f"streams: {streams}")

    otlp = {"resourceLogs": [{"resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "worker"}}]}, "scopeLogs": [
        {"logRecords": [{"timeUnixNano": str(time.time_ns()), "severityNumber": 17, "body": {"stringValue": "broken"}}]}]}]}
    check(server.call("POST", "/v1/logs", otlp)[0] == 200, "OTLP")
    row = server.query("logs")["rows"][0]
    check((row["service"], row["level"], row["message"]) == ("worker", "error", "broken"), f"an OTLP record: {row}")

    traces(server)
    metrics(server)
    keys(server)
    tail(server)
    dashboard(server)
    server.stop()

    again = Server(program, args, env).wait()
    check(again.query(aggregates=[{"fn": "count"}])["groups"][0]["count"] == 500, "the rows after a restart")
    again.stop()


def spans(trace, start, service, items):
    """An OTLP body with spans of one service: (span id, parent id, name, offset ms, duration ms, failed)."""
    out = []
    for span, parent, name, offset, took, failed in items:
        begin = start + offset * 1_000_000
        s = {"traceId": trace, "spanId": span, "name": name, "kind": 2, "startTimeUnixNano": str(begin),
             "endTimeUnixNano": str(begin + took * 1_000_000),
             "attributes": [{"key": "http.response.status_code", "value": {"intValue": "500" if failed else "200"}}]}
        if parent:
            s["parentSpanId"] = parent
        if failed:
            s["status"] = {"code": 2, "message": "boom"}
        out.append(s)
    return {"resourceSpans": [{"resource": {"attributes": [{"key": "service.name", "value": {"stringValue": service}}]},
                               "scopeSpans": [{"spans": out}]}]}


def traces(server):
    """Two traces, one of them sent by two services and one with a failure."""
    start = time.time_ns() - 60_000_000_000
    one, two = "a" * 32, "b" * 32
    for body in (spans(one, start, "api", [("1" * 16, "", "POST /pay", 0, 100, False), ("2" * 16, "1" * 16, "db", 10, 20, False)]),
                 spans(one, start, "vault", [("3" * 16, "1" * 16, "reveal", 40, 30, False)]),
                 spans(two, start + 1_000_000_000, "api", [("4" * 16, "", "GET /pay", 0, 500, True)])):
        status, data = server.call("POST", "/v1/traces", body)
        check((status, data) == (200, b"{}"), f"OTLP traces: {status} {data}")
    status, data = server.call("POST", "/v1/traces", {"resourceSpans": [{"scopeSpans": [{"spans": [{"name": "no ids"}]}]}]})
    check(status == 200 and json.loads(data)["partialSuccess"]["rejectedSpans"] == "1", f"a span without ids: {data}")

    def listed(**members):
        body = {"stream": "traces", "from": stamp(-3600), "to": stamp(3600), **members}
        status, data = server.call("POST", "/api/v1/traces", body)
        check(status == 200, f"traces {members}: {status} {data[:300]}")
        return json.loads(data)

    found = listed(interval="1h")
    check(found["total"] == 2 and [t["traceId"] for t in found["traces"]] == [two, one], f"the list of traces: {found}")
    first = found["traces"][1]
    check((first["name"], first["service"], first["durationMs"], first["spans"], first["errors"], first["status"], first["services"],
           first["rootMissing"], first["httpStatus"]) == ("POST /pay", "api", 100, 3, 0, "ok", ["api", "vault"], False, "200"), f"a summary: {first}")
    check(found["traces"][0]["error"] == "boom" and sum(b["count"] for b in found["buckets"]) == 2, f"errors and buckets: {found}")
    check([t["traceId"] for t in listed(filters=[{"field": "service", "op": "eq", "value": "vault"}])["traces"]] == [one], "one service")
    check(listed(filters=[{"field": "service", "op": "eq", "value": "vault"}])["traces"][0]["spans"] == 3, "all spans of a filtered trace")
    check([t["traceId"] for t in listed(status="error")["traces"]] == [two], "traces that failed")
    check([t["traceId"] for t in listed(status="ok", name="pay")["traces"]] == [one], "traces that did not")
    check([t["traceId"] for t in listed(minDurationMs=200)["traces"]] == [two], "slow traces")
    check(listed(limit=1, offset=1)["traces"][0]["traceId"] == one and listed(limit=1)["more"], "pages")

    status, data = server.call("GET", "/api/v1/traces/" + one.upper())
    trace = json.loads(data)
    check(status == 200 and [(s["name"], s["offset_ms"], s["service"]) for s in trace["spans"]]
          == [("POST /pay", 0, "api"), ("db", 10, "api"), ("reveal", 40, "vault")], f"one trace: {status} {data[:400]}")
    check(trace["spans"][1]["parent_span_id"] == "1" * 16 and trace["spans"][1]["duration_ms"] == 20, "the fields of a span")
    check(server.call("GET", "/api/v1/traces/" + "c" * 32)[0] == 404, "no such trace")
    check(server.call("GET", "/api/v1/traces/xyz")[0] == 400, "no trace id")


def metrics(server):
    """A counter and a histogram, sent as OTLP and asked for over time."""
    base = int((NOW - datetime.timedelta(seconds=600)).timestamp()) * 10**9

    def point(seconds, **members):
        return {"startTimeUnixNano": str(base), "timeUnixNano": str(base + seconds * 10**9), **members}

    counter = {"name": "requests", "unit": "{request}", "sum": {"aggregationTemporality": 2, "isMonotonic": True,
               "dataPoints": [point(10, asInt="5"), point(70, asInt="12")]}}
    histogram = {"name": "duration", "unit": "ms", "histogram": {"aggregationTemporality": 1, "dataPoints": [
        point(10, count="100", sum=1500, explicitBounds=[10, 20], bucketCounts=["50", "50", "0"])]}}
    body = {"resourceMetrics": [{"resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "api"}}]},
                                 "scopeMetrics": [{"metrics": [counter, histogram]}]}]}
    status, data = server.call("POST", "/v1/metrics", body)
    check((status, data) == (200, b"{}"), f"OTLP metrics: {status} {data}")
    status, data = server.call("POST", "/v1/metrics", {"resourceMetrics": [{"scopeMetrics": [{"metrics": [{"name": "m", "gauge": {"dataPoints": [{}]}}]}]}]})
    check(status == 200 and json.loads(data)["partialSuccess"]["rejectedDataPoints"] == "1", f"a point without a value: {data}")

    status, data = server.call("GET", "/api/v1/metrics")
    names = [(m["name"], m["type"], m["services"]) for m in json.loads(data)["metrics"]]
    check(status == 200 and names == [("duration", "histogram", ["api"]), ("requests", "sum", ["api"])], f"the list of metrics: {data}")

    def values(metric, **members):
        body = {"metric": metric, "from": stamp(-3600), "to": stamp(3600), "interval": "1d", **members}
        status, data = server.call("POST", "/api/v1/metrics", body)
        check(status == 200, f"metric {metric} {members}: {status} {data[:300]}")
        return json.loads(data)["series"]

    check(sum(p["value"] for p in values("requests")[0]["points"]) == 12, f"what a counter grew by: {values('requests')}")
    grouped = values("duration", agg="p95", groupBy=["service"])
    check(grouped[0]["by"] == {"service": "api"} and 19 < grouped[0]["points"][0]["value"] < 20, f"a percentile: {grouped}")
    status, data = server.call("POST", "/api/v1/metrics", {"metric": "requests", "from": stamp(-3600), "to": stamp(3600), "agg": "p99"})
    check(status == 400, f"an aggregation that does not fit: {status} {data}")


def keys(server):
    check(server.query("web", limit=1)["rows"] and server.call("GET", "/api/v1/streams", key="")[0] == 401, "no key")
    check(server.call("GET", "/api/v1/streams", key="Bearer admin.wrong")[0] == 401, "a wrong key")
    status, data = server.call("POST", "/api/v1/keys", {"name": "backend", "scopes": ["ingest"], "streams": ["web"]})
    check(status == 201, f"a new key: {status} {data}")
    made = json.loads(data)
    bearer = "Bearer " + made["token"]
    basic = "Basic " + base64.b64encode(f"{made['key']['id']}:{made['secret']}".encode()).decode()
    for key in (bearer, basic):
        check(server.send([{}], "own", key=key)[0] == 403, "a key for another stream")
        check(server.call("POST", "/api/v1/query", {}, key=key)[0] == 403, "a key without the scope")
        check(server.send([], key=key)[0] == 200, "a key for this stream")
    listed = server.call("GET", "/api/v1/keys")[1].decode()
    check(made["key"]["id"] in listed and made["secret"] not in listed and "hash" not in listed, "the list of keys")
    check(server.call("DELETE", "/api/v1/keys/" + made["key"]["id"])[0] == 204, "removing a key")
    check(server.send([], key=bearer)[0] == 401, "a removed key")


def login(server, username, password):
    """The answer and the cookie of a login."""
    c = http.client.HTTPConnection("127.0.0.1", server.port, timeout=30)
    c.request("POST", "/api/v1/session", json.dumps({"username": username, "password": password}), {"Content-Type": "application/json"})
    r = c.getresponse()
    data = r.read()
    cookie = r.getheader("Set-Cookie") or ""
    c.close()
    return r.status, data, cookie


def dashboard(server):
    def as_cookie(cookie, method, path, body=None, izci="1"):
        return server.call(method, path, body, key="", headers={"Cookie": cookie, **({"X-Izci": izci} if izci else {})})

    check(login(server, "admin", "wrong password here")[0] == 401, "a wrong password")
    status, data, header = login(server, "admin", PASSWORD)
    check((status, json.loads(data)["role"]) == (200, "admin"), f"the login of the administrator: {status} {data}")
    check("HttpOnly" in header and "SameSite=Strict" in header and "Secure" not in header, f"the cookie: {header}")
    admin = header.split(";")[0]
    check(as_cookie(admin, "GET", "/api/v1/session")[0] == 200 and as_cookie(admin, "GET", "/api/v1/users")[0] == 200, "a session")
    status, data = as_cookie(admin, "GET", "/api/v1/server")
    about = json.loads(data)
    check(status == 200 and about["storage"] in ("disk", "s3") and PASSWORD not in data.decode(), f"about the server: {data}")
    check(any(s["flag"] == "--storage" for s in about["settings"]), "the settings")

    ann = {"username": "ann", "password": "ann's long password", "role": "viewer"}
    check(as_cookie(admin, "POST", "/api/v1/users", ann, izci="")[0] == 403, "a change without the header")
    check(as_cookie(admin, "POST", "/api/v1/users", ann)[0] == 201, "a new user")
    check(as_cookie(admin, "POST", "/api/v1/users", ann)[0] == 409, "the same user again")
    check(as_cookie(admin, "POST", "/api/v1/users", {**ann, "username": "bo", "password": "short"})[0] == 422, "a short password")
    listed = as_cookie(admin, "GET", "/api/v1/users")[1].decode()
    check('"ann"' in listed and "scrypt" not in listed, f"the users: {listed}")

    status, _, header = login(server, "ann", ann["password"])
    check(status == 200, "the login of a viewer")
    viewer = header.split(";")[0]
    query = {"stream": "web", "from": stamp(-86400), "to": stamp(86400), "limit": 1}
    check(as_cookie(viewer, "POST", "/api/v1/query", query)[0] == 200, "a viewer reads")
    check(as_cookie(viewer, "GET", "/api/v1/users")[0] == 403 and as_cookie(viewer, "GET", "/api/v1/server")[0] == 403, "and only reads")

    new = {"current": ann["password"], "password": "another long password"}
    check(as_cookie(viewer, "PUT", "/api/v1/session/password", {**new, "current": "no"})[0] == 422, "the old password is asked")
    check(as_cookie(viewer, "PUT", "/api/v1/session/password", new)[0] == 204, "one's own password")
    check(as_cookie(viewer, "GET", "/api/v1/session")[0] == 401, "a new password ends the sessions")
    check(login(server, "ann", ann["password"])[0] == 401, "the old password")
    viewer = login(server, "ann", new["password"])[2].split(";")[0]
    check(as_cookie(admin, "PATCH", "/api/v1/users/ann", {"enabled": "false"})[0] == 204, "disabling")
    check(as_cookie(viewer, "GET", "/api/v1/session")[0] == 401 and login(server, "ann", new["password"])[0] == 401, "a disabled user")
    check(as_cookie(admin, "DELETE", "/api/v1/users/ann")[0] == 204 and as_cookie(admin, "DELETE", "/api/v1/users/ann")[0] == 404, "deleting")

    for _ in range(10):
        check(login(server, "guess", "not the password")[0] == 401, "guessing")
    check(login(server, "guess", "not the password")[0] == 429, "too many guesses")

    check(as_cookie(admin, "DELETE", "/api/v1/session")[0] == 204, "logging out")
    check(as_cookie(admin, "GET", "/api/v1/session")[0] == 401, "a session that was ended")


def tail(server):
    request = urllib.request.Request(f"http://127.0.0.1:{server.port}/api/v1/tail?stream=live&filters="
                                     + urllib.request.quote('[{"field":"level","op":"eq","value":"error"}]'), headers={"Authorization": ADMIN})
    with urllib.request.urlopen(request, timeout=10) as events:
        check(events.readline().startswith(b": connected"), "the start of the tail")
        server.send([{"level": "info", "message": "no"}, {"level": "error", "message": "yes"}], "live")
        while not (line := events.readline()).startswith(b"data: "):
            pass
        rows = json.loads(line[6:])
        check([r["message"] for r in rows] == ["yes"], f"the tail: {rows}")


class Receiver:
    """A local stand-in for a webhook or Slack: keeps what is posted to it. A path that starts with /refuse is answered with 400."""

    def __init__(self):
        got = self.got = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                got.append((self.path, json.loads(body)))
                self.send_response(400 if self.path.startswith("/refuse") else 200)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def on(self, path):
        return [body for p, body in list(self.got) if p == path]


def wait_for(found, what, seconds=30):
    end = time.time() + seconds
    while time.time() < end:
        got = found()
        if got:
            return got
        time.sleep(0.1)
    raise SystemExit(f"FAILED: waited for {what}")


def made(server, path, body, status=201):
    got, data = server.call("POST", path, body)
    check(got == status, f"{path} {body}: {got} {data}")
    return json.loads(data)


def listed(server, path):
    status, data = server.call("GET", path)
    check(status == 200, f"{path}: {status} {data}")
    return json.loads(data)


def alerts(program, args, env):
    receiver = Receiver()
    env = {**env, "IZCI_ALERT_INTERVAL": "1s"}
    server = Server(program, args, env).wait()
    hook = made(server, "/api/v1/alerts/channels", {"name": "hook", "kind": "webhook", "url": receiver.url + "/hook/secret-token"})
    check(hook["url"] == receiver.url + "/...", f"the address is a secret: {hook}")
    status, data = server.call("POST", f"/api/v1/alerts/channels/{hook['id']}/test")
    check(status == 502 and b"inside the network" in data and not receiver.got, f"an address inside: {status} {data}")
    check(server.call("POST", "/api/v1/alerts/channels", {"name": "x", "kind": "webhook", "url": "file:///etc/passwd"})[0] == 422, "a bad address")
    server.stop()

    env["IZCI_ALERT_ALLOW_PRIVATE"] = "1"
    server = Server(program, args, env).wait()
    check(server.call("POST", f"/api/v1/alerts/channels/{hook['id']}/test")[0] == 204 and receiver.on("/hook/secret-token")[0]["status"] == "test", "a test message")
    slack = made(server, "/api/v1/alerts/channels", {"name": "slack", "kind": "slack", "url": receiver.url + "/slack"})
    bad = made(server, "/api/v1/alerts/channels", {"name": "bad", "kind": "webhook", "url": receiver.url + "/refuse"})
    check("secret-token" not in server.call("GET", "/api/v1/alerts/channels")[1].decode(), "the list of channels")

    def rule(name, **members):
        return made(server, "/api/v1/alerts/rules", {"name": name, "source": "logs", "stream": "beat", "op": "above", "threshold": 0,
                                                    "windowSeconds": 60, **members})

    check(server.call("POST", "/api/v1/alerts/rules", {"name": "x", "source": "logs", "op": "above", "threshold": 1, "windowSeconds": 60,
                                                       "channels": ["none"]})[0] == 422, "a channel that is not there")
    quiet = rule("quiet <&>", op="below", threshold=1, severity="critical", channels=[hook["id"], slack["id"], bad["id"]])
    slow = rule("waits", op="below", threshold=1, forSeconds=3600)

    def of(which):
        return next(r for r in listed(server, "/api/v1/alerts/rules")["rules"] if r["id"] == which["id"])

    def messages(path, status):
        return [b for b in receiver.on(path) if b.get("status") == status]

    first = wait_for(lambda: messages("/hook/secret-token", "firing"), "the alert to fire")[0]
    check((first["rule"]["name"], first["value"], first["rule"]["op"]) == ("quiet <&>", 0, "below"), f"a message: {first}")
    wait_for(lambda: receiver.on("/slack"), "Slack")
    check(receiver.on("/slack")[0]["text"].startswith("[FIRING] quiet &lt;&amp;&gt; (critical)"), f"Slack: {receiver.on('/slack')}")
    wait_for(lambda: listed(server, "/api/v1/alerts/history")["incidents"][0]["notifyError"], "the note of a refused message")
    open_one = listed(server, "/api/v1/alerts/history")["incidents"][0]
    check(open_one["endedAt"] == "" and open_one["notifyError"] == "bad: the other side answered 400", f"the history: {open_one}")
    check(len(receiver.on("/refuse")) == 1, "a refusal is not tried again")
    check(of(quiet)["state"] == "firing" and of(slow)["state"] == "pending" and of(quiet)["value"] == 0, "the states")
    time.sleep(2.5)
    check(len(messages("/hook/secret-token", "firing")) == 1, "one message for one alert")

    server.kill()                       # where the alerts stand must outlive the server
    server = Server(program, args, env).wait()
    time.sleep(2.5)
    check(of(quiet)["state"] == "firing" and len(messages("/hook/secret-token", "firing")) == 1, "no second message after a restart")

    server.send([{"timestamp": stamp(0), "level": "error", "message": "beat", "ms": 40}], "beat")
    over = wait_for(lambda: messages("/hook/secret-token", "resolved"), "the alert to end")[0]
    check(over["value"] == 1 and over["incident"] == first["incident"], f"the end: {over}")
    wait_for(lambda: listed(server, "/api/v1/alerts/history")["incidents"][0]["endedAt"], "the end in the history")
    check(of(quiet)["state"] == "resolved" and of(slow)["state"] == "normal", "after the end")

    average = rule("average", measure="avg", field="ms", threshold=30, filters=[{"field": "level", "op": "eq", "value": "error"}])
    silent = rule("silent", stream="nothing", op="no_data")
    start = time.time_ns() - 5_000_000_000
    server.call("POST", "/v1/traces", spans("d" * 32, start, "api", [("5" * 16, "", "GET /x", 0, 700, True)]), headers={"X-P-Stream": "t"})
    failing = rule("failing", source="traces", stream="t", measure="error_rate", threshold=50)
    slowest = rule("slow traces", source="traces", stream="t", measure="p95", threshold=500)
    server.call("POST", "/v1/metrics", {"resourceMetrics": [{"scopeMetrics": [{"metrics": [{"name": "queue", "gauge": {"dataPoints": [
        {"timeUnixNano": str(time.time_ns()), "asInt": "9"}]}}]}]}]}, headers={"X-P-Stream": "m"})
    deep = rule("queue", source="metrics", stream="m", metric="queue", measure="max", threshold=5)
    for r, value in ((average, 40), (failing, 100), (slowest, 700), (deep, 9), (silent, 0)):
        wait_for(lambda: of(r)["state"] == "firing", f"{r['name']} to fire")
        check(of(r).get("value") == value, f"{r['name']}: {of(r)}")
    wrong = rule("wrong", source="metrics", stream="m", metric="queue", measure="rate")
    wait_for(lambda: of(wrong)["state"] == "error", "a check that fails")
    check("is a gauge" in of(wrong)["error"], f"why: {of(wrong)}")

    status, data = server.call("PUT", "/api/v1/alerts/rules/" + average["id"], {**average, "enabled": False})
    check(status == 200 and json.loads(data)["state"] == "paused", f"pausing: {status} {data}")
    check(all(i["endedAt"] for i in listed(server, "/api/v1/alerts/history")["incidents"] if i["rule"] == average["id"]), "a paused rule fires no more")
    check(server.call("DELETE", "/api/v1/alerts/rules/" + quiet["id"])[0] == 204, "removing a rule")
    check(quiet["id"] not in server.call("GET", "/api/v1/alerts/history")[1].decode(), "its history goes with it")
    check(server.call("DELETE", "/api/v1/alerts/channels/" + hook["id"])[0] == 204, "removing a channel")
    check(server.call("PUT", "/api/v1/alerts/rules/none", average)[0] == 404, "no such rule")
    server.stop()


def alerts_of_two(program, args, env):
    """Two servers on one bucket check the same rules: each alert is told once, also for rows that only one of them took in."""
    receiver = Receiver()
    env = {**env, "IZCI_ALERT_INTERVAL": "1s", "IZCI_ALERT_ALLOW_PRIVATE": "1"}
    first, second = Server(program, args, env).wait(), Server(program, args, env).wait()
    hook = made(first, "/api/v1/alerts/channels", {"name": "hook", "kind": "webhook", "url": receiver.url + "/hook"})
    time.sleep(1)
    first.send([{"timestamp": stamp(0), "message": "from the first"}], "pair")
    status, data = first.call("POST", "/api/v1/alerts/rules", {"name": "pair", "source": "logs", "stream": "pair", "op": "above",
                                                              "threshold": 0, "windowSeconds": 120, "channels": [hook["id"]]})
    check(status == 201, f"a rule: {status} {data}")
    wait_for(lambda: receiver.on("/hook"), "the alert")
    time.sleep(6)
    check(len(receiver.on("/hook")) == 1, f"one message of two servers: {receiver.got}")
    first.stop()
    second.stop()


def main():
    program, storage = sys.argv[1], sys.argv[2]
    started = time.time()
    if storage == "disk":
        with tempfile.TemporaryDirectory() as root:
            api(program, ["--data-dir", root + "/api"], {})
            alerts(program, ["--data-dir", root + "/alerts"], {})
            one_directory(program, ["--data-dir", root + "/api"], {})
            flushes_at_the_end(program, root + "/flush")
            n = survives_kills(program, ["--data-dir", root + "/kill"], {})
    else:
        endpoint = sys.argv[3]
        urllib.request.urlopen(urllib.request.Request(endpoint + "/e2e", method="PUT"))
        env = {"IZCI_STORAGE": "s3", "IZCI_S3_ENDPOINT": endpoint, "IZCI_S3_BUCKET": "e2e", "IZCI_S3_ACCESS_KEY": "k",
               "IZCI_S3_SECRET_KEY": "s", "IZCI_S3_PATH_STYLE": "1", "IZCI_FLUSH_INTERVAL": "100ms"}
        run = str(time.time_ns())
        api(program, ["--s3-prefix", run + "/api"], env)
        alerts(program, ["--s3-prefix", run + "/alerts"], env)
        alerts_of_two(program, ["--s3-prefix", run + "/pair"], env)
        two_servers(program, ["--s3-prefix", run + "/api"], env)
        n = survives_kills(program, ["--s3-prefix", run + "/kill"], env)
    print(f"{storage}: all good in {time.time() - started:.1f} s; {n} acknowledged records survived three kills")


main()
