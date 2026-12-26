# izci

An observability server in [xlang](https://github.com/hasirciogluhq/xlang). It takes logs, traces and metrics in over HTTP, keeps them on a disk or in an S3
bucket, and searches them. One program, no database.

Logs, traces, metrics and [alerts](docs/alerts.md) with webhook and Slack notifications work, with a dashboard in the browser.

## Start

```sh
xl pkg install
(cd ui && bun install && bun run build)      # the dashboard, with https://bun.com; its files become part of the program
xl build -O2 -o build/izci src/main.xl
IZCI_ADMIN_PASSWORD=at-least-16-characters build/izci --data-dir ./data
```

```sh
curl -u admin:at-least-16-characters -H 'X-P-Stream: web' localhost:8000/api/v1/ingest \
  -d '[{"timestamp":"2026-12-26T10:00:00Z","level":"error","message":"payment failed","service":"api"}]'

curl -u admin:at-least-16-characters localhost:8000/api/v1/query \
  -d '{"stream":"web","from":"2026-12-26T00:00:00Z","to":"2026-12-27T00:00:00Z",
       "filters":[{"field":"message","op":"contains","value":"failed"}]}'
```

An answer to a request with logs means that they are stored: a crash after it loses nothing.

Then the dashboard is at http://localhost:8000. Log in as `admin` with that password.

## Documents

[docs/INDEX.md](docs/INDEX.md): the API, the settings and how data is stored.

## Tests

```sh
test/run.sh                               # inline tests, then the program on a disk
MOTO=<path of moto_server> test/run.sh    # and on a local S3 service
```

## License

Apache 2.0
