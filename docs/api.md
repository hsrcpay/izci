# HTTP API

Errors are JSON ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)): `{"type":"about:blank","title":"Bad Request","status":400,"detail":"..."}`.
A 503 has `Retry-After`; the request can be sent again.

## Who may ask

Every route but `/health` and `/ready` needs a key, as `Authorization: Bearer <id>.<secret>` or as Basic with the id as the user name and
the secret as the password. The administrator of the settings (`--admin-user`, `IZCI_ADMIN_PASSWORD`) works as Basic and may do everything.
A login to the dashboard (below) works with its cookie instead.

| Scope | Allows |
|---|---|
| `ingest` | `/api/v1/ingest`, `/v1/logs` |
| `query` | `/api/v1/query`, `/api/v1/streams`, `/api/v1/tail` |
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

### `GET /api/v1/streams`

`{"streams":[{"name":"web","rows":500,"bytes":20312,"first":"...","last":"..."}]}`

### `GET /api/v1/tail?stream=web&filters=<JSON>`

Server-sent events. `rows` has an array of new rows, oldest first, about every half second; `filters` is the member of a query. `gap` says
that rows were left out, because more than 500 came at once or the reader was too slow. With several servers on one bucket it shows what
came in through the server that is asked.

## State of the server

`GET /health` answers 200 while the program runs. `GET /ready` answers 503 while the last write to the store failed.

## Not built

- Traces (`/v1/traces`), metrics and alerts.
- The dashboard itself.
- Deleting a stream, percentiles, regular expressions, SQL.
