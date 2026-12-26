# HTTP API

Errors are JSON ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)): `{"type":"about:blank","title":"Bad Request","status":400,"detail":"..."}`.
A 503 has `Retry-After`; the request can be sent again.

## Who may ask

Every route but `/health` and `/ready` needs a key, as `Authorization: Bearer <id>.<secret>` or as Basic with the id as the user name and
the secret as the password. The administrator of the settings (`--admin-user`, `IZCI_ADMIN_PASSWORD`) works as Basic and may do everything.
The sender of the settings (`--ingest-user`, `IZCI_INGEST_PASSWORD`) works as Basic too, with the scope `ingest` only.
A login to the dashboard (below) works with its cookie instead.

| Scope | Allows |
|---|---|
| `ingest` | `/api/v1/ingest`, `/v1/logs`, `/v1/traces`, `/v1/metrics` |
| `query` | `/api/v1/query`, `/api/v1/traces`, `/api/v1/metrics`, `/api/v1/streams`, `/api/v1/tail`, `GET` of `/api/v1/alerts/...` |
| `admin` | everything, also the keys |

A key without a scope or for other streams gets 403, a wrong one 401.

- `POST /api/v1/keys` with `{"name":"backend","scopes":["ingest"],"streams":["web"]}` gives 201 with `key`, `secret` and `token`. The
  secret is shown only here. Without `streams` the key is for all of them.
- `GET /api/v1/keys` lists them without secrets.
- `DELETE /api/v1/keys/<id>` gives 204, or 404. Another server on the same bucket takes up to a minute to notice.

## Dashboard users

People log in with a username and a password. A user has the role `admin` (everything) or `viewer` (the scope `query`). The
administrator of the settings can always log in and is changed only in the settings.

- `POST /api/v1/session` with `{"username":"ann","password":"..."}` gives `{"username","role","fromSettings"}` and the cookie
  `izci_session` (HttpOnly, SameSite=Strict, Secure when `X-Forwarded-Proto` is `https`), for 7 days. 401 when the two do not belong
  together, 429 after 10 failures for one name within 5 minutes, or when 4 passwords are being checked already.
- `GET /api/v1/session` says who is logged in; `DELETE /api/v1/session` logs out.
- `PUT /api/v1/session/password` with `{"current","password"}` changes one's own password.
- `GET /api/v1/users`, `POST /api/v1/users` with `{"username","password","role"}`, `PATCH /api/v1/users/<name>` with any of `role`,
  `password` and `enabled` (`"true"` or `"false"`), `DELETE /api/v1/users/<name>`. For admins.

A request with the cookie that is not a `GET` needs the header `X-Izci: 1`. A new password, a disabled or a deleted account ends its
sessions, and a running live tail with them within seconds. A password has 12 to 256 bytes; it is kept as scrypt (32 MiB, N=32768).
With several servers on one bucket, another one takes up to a minute to know a new session or user.

## The server

`GET /api/v1/server`, for admins: `version`, `healthy`, `storage` (`disk` or `s3`), `location`, `endpoint`, and `settings`, a list of
`{"flag","env","value","from"}` where `from` is `flag`, `env` or `default`. Secrets are not in it.

## Sending logs

### `POST /api/v1/ingest`

The header `X-P-Stream` names the stream, which is made by its first record: 1 to 100 of `a-z A-Z 0-9 . _ -`, not starting with a dot. The
body is a JSON array of objects or one object, plain or with `Content-Encoding: gzip`.

The answer 200 `{"accepted":498,"rejected":2,"errors":["a record must be an object"]}` comes when the records are stored. `errors` has the
first five reasons. It is 400 when the body is not JSON (nothing is stored then) or when every record was rejected.

What happens to a record:

- Its time is the first of `timestamp`, `time`, `@timestamp`, `ts` that can be read: RFC 3339, or a number of seconds, milliseconds,
  microseconds or nanoseconds since 1970. Without one, or more than a day in the future, it is the time of arrival. A record older than
  the retention is rejected.
- `{"http":{"status":200}}` becomes the field `http.status`. An array is kept as its JSON text. `null` is left out.
- `level` is put in lower case, and `warning` becomes `warn`.
- The values of the fields in `--redact-fields` become `[redacted]`, also inside objects.
- A field left over with the name `time` or `_rest` gets a `_` in front. A field name of more than 256 bytes rejects the record.

These names have a meaning in every stream: `time`, `level`, `message`, `service`, `trace_id`, `span_id`, `request_id`.

### `POST /v1/logs`

An OTLP request as `application/x-protobuf` or `application/json`. The stream is `logs` without `X-P-Stream`. The severity becomes `level`,
the body `message`, the resource attribute `service.name` `service`; other resource attributes get `resource.` in front, and the name of
the scope is in `scope`.

## Sending traces

### `POST /v1/traces`

An OTLP request as `application/x-protobuf` or `application/json`. The stream is `traces` without `X-P-Stream`. A span without a trace id and a
span id is rejected; the answer then has `partialSuccess` with `rejectedSpans`.

Every span is one row, at the time it started, so `/api/v1/query` finds spans like logs:

| Field | |
|---|---|
| `trace_id`, `span_id`, `parent_span_id` | hex; a root span has no `parent_span_id` |
| `name` | |
| `kind` | `internal`, `server`, `client`, `producer` or `consumer` |
| `service` | the resource attribute `service.name` |
| `duration_ms` | a number with a fraction |
| `status`, `status_message` | `ok` or `error`; left out when the span set none |
| `scope` | the name of the instrumentation scope |
| `events`, `links` | JSON text of an array |

The attributes of the span are fields under their own names, those of the resource get `resource.` in front. An attribute with the name of
one of the fields above gets a `_` in front.

## Sending metrics

### `POST /v1/metrics`

An OTLP request as `application/x-protobuf` or `application/json`. The stream is `metrics` without `X-P-Stream`. Every data point is one
row, at its time, so `/api/v1/query` and the live tail work on points too. A point flagged as having no value is passed over. A point of a
gauge or sum without a number, of a metric without a name, or of a histogram whose buckets and bounds do not fit is rejected; the answer
then has `partialSuccess` with `rejectedDataPoints`.

| Field | |
|---|---|
| `metric` | the name |
| `type` | `gauge`, `sum`, `histogram`, `exponential_histogram` or `summary` |
| `unit`, `description` | |
| `temporality`, `monotonic` | `delta` or `cumulative`; `true` for a sum that only grows |
| `series` | 16 hex digits, the same for the points that have one metric, resource, scope and attributes |
| `start_ns` | when a cumulative series started counting |
| `value` | of a gauge or sum |
| `count`, `sum`, `min`, `max` | of a histogram or summary |
| `buckets`, `quantiles`, `exemplars` | JSON text |
| `service`, `scope` | as for spans |

The attributes of the point are fields under their own names, those of the resource get `resource.` in front. An attribute with the name of
one of the fields above gets a `_` in front.

## Queries

### `POST /api/v1/query`

| Member | |
|---|---|
| `stream` | required |
| `from`, `to` | required; RFC 3339 or a number; `to` is not included |
| `filters` | `[{"field":"level","op":"eq","value":["warn","error"]}]`; a row must pass all of them, at most 50 |
| `limit`, `offset` | 100 and 0 when missing; together at most 10000 |
| `order` | `desc` (newest first, the default) or `asc` |
| `groupBy` | up to 3 fields |
| `interval` | `30s`, `5m`, `1h`, `1d`; at most 10000 of them between `from` and `to` |
| `aggregates` | `[{"fn":"avg","field":"duration_ms"}]` with `count`, `sum`, `min`, `max`, `avg`; at most 10 |

Members that are not in this table are ignored.

| `op` | A row passes when the field |
|---|---|
| `eq`, `ne` | is, or is not, one of the values |
| `contains`, `not_contains` | has, or has not, one of the values in it; ASCII letters match in either case |
| `gt`, `gte`, `lt`, `lte` | is above or below; texts are compared by their bytes |
| `exists`, `missing` | is there, or is not |

`ne` and `not_contains` also pass rows without the field. `"200"` and `200` both find the number and the text.

Without `groupBy`, `interval` and `aggregates` the answer has rows:

```json
{"rows":[{"time":"2026-12-26T10:00:00.000Z","level":"error","message":"payment failed"}],
 "more":true,"partial":false,"scannedRows":8192,"scannedBytes":0,"tookMs":3}
```

With one of them it has groups. `by` has the values of `groupBy` as text (`null` for rows without the field), `values` one number for each
aggregate. They are in the order of `time`, then of `count` from the largest; without `interval`, `limit` counts groups.

```json
{"groups":[{"time":"2026-12-26T10:00:00.000Z","by":{"level":"error"},"count":12,"values":[48.5]}],
 "more":false,"partial":false,"scannedRows":81920,"scannedBytes":1048576,"tookMs":9}
```

`more` says that there are further rows or groups. `partial` says that something is not in the answer: the time was over
(`--query-timeout`), a segment could not be read, or there were more than 10000 groups. Sums are 64-bit floating point numbers.

### `POST /api/v1/traces`

The traces that started in a time range, one entry each.

| Member | |
|---|---|
| `stream`, `from`, `to` | required, as above |
| `filters` | as above; a trace is listed when one of its spans passes all of them |
| `status` | `ok` or `error`; a trace is `error` when a span of it is |
| `name` | the name of the root span contains this; ASCII letters match in either case |
| `minDurationMs`, `maxDurationMs` | of the whole trace |
| `limit`, `offset` | 100 and 0 when missing; together at most 10000 |
| `order` | `desc` (the default) or `asc` |
| `interval` | adds `buckets` with the count, the errors and the duration percentiles of each interval |

```json
{"traces":[{"traceId":"5b8efff798038103d269b633813fc60c","time":"2026-12-26T10:00:00.000Z","durationMs":412.5,"name":"POST /pay",
            "service":"api","kind":"server","httpStatus":500,"status":"error","error":"card declined","spans":7,"errors":2,
            "services":["api","bank"],"rootMissing":false}],
 "total":956,
 "buckets":[{"time":"2026-12-26T10:00:00.000Z","count":12,"errors":1,"p50Ms":80.0,"p95Ms":412.5}],
 "more":true,"partial":false,"scannedRows":81920,"scannedBytes":1048576,"tookMs":9}
```

`name`, `service`, `kind`, `httpStatus` and `durationMs` are those of the root span. Without a root in the range, `rootMissing` is true, the
earliest span stands for it and `durationMs` runs from the first start to the last end. Members without a value are left out. Spans up to
15 minutes before `from` and after `to` are read too, so that a trace at the edge is complete.

### `GET /api/v1/traces/<trace id>`

Every span of one trace, oldest first. The query string may have `stream` (`traces` when missing), `from` and `to`; a range makes the search
faster.

```json
{"traceId":"5b8efff798038103d269b633813fc60c",
 "spans":[{"offset_ms":0.0,"time":"2026-12-26T10:00:00.000000000Z","service":"api","trace_id":"5b8efff798038103d269b633813fc60c",
           "span_id":"eee19b7ec3c1b174","name":"POST /pay","kind":"server","duration_ms":412.5}],
 "more":false,"partial":false,"scannedRows":8192,"scannedBytes":0,"tookMs":2}
```

A span has `offset_ms`, how long after the first span it started, and the fields of its row. 404 means that no span has this id. After 5000
spans the answer stops and `more` is true. The logs of a trace are a query of their stream with a filter on `trace_id`.

### `GET /api/v1/metrics?stream=<name>&from=<time>&to=<time>`

The metrics that have points in the range. `stream` is `metrics`, `to` now and `from` 24 hours before `to` when missing.

```json
{"metrics":[{"name":"http.server.request.duration","type":"histogram","unit":"ms","description":"Time to answer",
             "temporality":"cumulative","services":["api","vault"]}],
 "partial":false,"scannedRows":81920,"scannedBytes":1048576,"tookMs":9}
```

### `POST /api/v1/metrics`

The values of one metric over time.

| Member | |
|---|---|
| `metric`, `from`, `to` | required |
| `stream` | `metrics` when missing |
| `filters` | as above, on the fields of the points |
| `groupBy` | up to 3 fields; one line for each set of values |
| `interval` | as above; a sixtieth of the range when missing |
| `agg` | see below |
| `limit` | lines at most: 20 when missing, 100 at most; those with the most points come first |

| The metric is | `agg`, the first one when missing |
|---|---|
| a gauge | `avg`, `min`, `max`, `sum` (the last value of each series, added up), `count`, `p50`, `p95`, `p99` |
| a cumulative sum that goes up and down | `sum`, and the others of a gauge |
| a counter: a delta sum or one that only grows | `increase`, `rate` (per second) |
| a histogram | `avg`, `count`, `rate` (values per second), `sum`, `min`, `max` (delta only), `p50`, `p95`, `p99` |
| a summary | `avg`, `count`, `rate`, `sum`, `p50`, `p95`, `p99` (what the sender worked out, averaged; only those it sent) |

Of a cumulative series each point counts for what came since the point before. A new `start_ns` or a number that went down means that the
series started again. Points up to 15 minutes before `from` are read for the comparison; the first point of a series counts in full when
the series started within that time. Percentiles of histograms take the values of a bucket as spread evenly over it, and those above the
last bound as the last bound, or for delta points as far as `max`; they are within 1% of that.

```json
{"metric":"http.server.request.duration","type":"histogram","unit":"ms","agg":"p95","intervalSeconds":60,
 "series":[{"by":{"service":"api"},"points":[{"time":"2026-12-26T10:00:00.000Z","value":412.5}]}],
 "more":false,"partial":false,"scannedRows":81920,"scannedBytes":1048576,"tookMs":9}
```

An interval without points is left out. `partial` is also true when the query met more than 500000 points or 10000 series. An `agg` that
does not fit the metric is 400.

### `GET /api/v1/streams`

`{"streams":[{"name":"web","rows":500,"bytes":20312,"first":"...","last":"..."}]}`

### `GET /api/v1/tail?stream=web&filters=<JSON>`

Server-sent events. `rows` has an array of new rows, oldest first, about every half second; `filters` is the member of a query. `gap` says
that rows were left out, because more than 500 came at once or the reader was too slow. With several servers on one bucket it shows what
came in through the server that is asked.

## Alerts

[alerts.md](alerts.md) says what rules do. Reading needs `query`, and a key limited to streams sees the rules and incidents of those;
everything else needs `admin`.

### `/api/v1/alerts/rules`

`GET` gives `{"rules":[...],"intervalSeconds":30}`. `POST` makes a rule (201), `PUT /api/v1/alerts/rules/<id>` replaces one with a whole
new one, `DELETE` removes it and its incidents (204). At most 100 rules.

| Member | |
|---|---|
| `name` | required |
| `source` | `logs`, `traces` or `metrics` |
| `stream` | the name of the source when missing |
| `filters` | as in a query |
| `measure` | of logs `count` (default), `sum`, `avg`, `min`, `max`; of traces `count` (default), `error_count`, `error_rate`, `p50`, `p95`, `p99`; of metrics an `agg`, or the default of the metric when missing |
| `field` | of a log measure other than `count` |
| `metric` | required for metrics |
| `op` | `above`, `below` or `no_data` |
| `threshold` | a number; not needed with `no_data` |
| `windowSeconds` | 60 to 86400 |
| `forSeconds` | 0 (default) to 86400 |
| `severity` | `warning` (default) or `critical` |
| `channels` | ids, at most 10 |
| `enabled` | `true` when missing |

A rule in an answer also has `id`, `state`, `since`, `error`, `value` (left out when this server has made no check) and `checkedAt`.

### `/api/v1/alerts/channels`

`POST` with `{"name":"on-call","kind":"slack","url":"https://hooks.slack.com/services/..."}` (201); `kind` is `slack` or `webhook`. `GET`
lists them with the address cut to its host. `DELETE /api/v1/alerts/channels/<id>` (204) also takes it out of the rules.
`POST /api/v1/alerts/channels/<id>/test` sends one test message: 204, or 502 with why it did not arrive. At most 20 channels.

### `GET /api/v1/alerts/history`

`{"incidents":[{"id","rule","name","severity","startedAt","endedAt","value","peak","notifyError"}]}`, the newest first. `endedAt` is empty
while the alert fires.

## State of the server

`GET /health` answers 200 while the program runs. `GET /ready` answers 503 while the last write to the store failed.

## Not built

- Deleting a stream, percentiles in `/api/v1/query`, regular expressions, SQL.
- A limit on the number of series of a stream when points come in.
