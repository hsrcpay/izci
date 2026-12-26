# Settings

Each setting is a flag and an environment variable; the flag wins. `izci --help` prints this list too.

| Flag | Variable | Default | |
|---|---|---|---|
| `--listen` | `IZCI_LISTEN` | `[::]:8000` | address and port |
| `--threads` | `IZCI_THREADS` | `0` | threads that serve requests; 0 is one for each CPU |
| `--max-body` | `IZCI_MAX_BODY` | `8m` | largest body, before and after gzip |
| `--storage` | `IZCI_STORAGE` | `disk` | `disk` or `s3` |
| `--data-dir` | `IZCI_DATA_DIR` | `./data` | with `disk` |
| `--s3-endpoint` | `IZCI_S3_ENDPOINT` | | `https://...` |
| `--s3-region` | `IZCI_S3_REGION` | `us-east-1` | |
| `--s3-bucket` | `IZCI_S3_BUCKET` | | |
| `--s3-prefix` | `IZCI_S3_PREFIX` | | a folder in the bucket |
| `--s3-path-style` | `IZCI_S3_PATH_STYLE` | off | the bucket in the path, for MinIO and the like |
| `--flush-interval` | `IZCI_FLUSH_INTERVAL` | `50ms`, on S3 `1s` | how long a write waits for others |
| `--memory-limit` | `IZCI_MEMORY_LIMIT` | `512m` | for rows that are not in segments yet and requests being read; above it 503 |
| `--retention-days` | `IZCI_RETENTION_DAYS` | `30` | 0 keeps everything |
| `--query-threads` | `IZCI_QUERY_THREADS` | `2` | queries that compute at the same time |
| `--query-timeout` | `IZCI_QUERY_TIMEOUT` | `30s` | |
| `--redact-fields` | `IZCI_REDACT_FIELDS` | `password,secret,...` | names, compared without case |
| `--admin-user` | `IZCI_ADMIN_USER` | `admin` | |
| `--ingest-user` | `IZCI_INGEST_USER` | `ingest` | see `IZCI_INGEST_PASSWORD` |
| `--alert-interval` | `IZCI_ALERT_INTERVAL` | `30s` | how often alerts are checked; 0 to not check them on this server |
| `--alert-allow-private` | `IZCI_ALERT_ALLOW_PRIVATE` | off | notifications may go to addresses inside the network |
| `--log-level` | `IZCI_LOG_LEVEL` | `info` | |
| `--log-format` | `IZCI_LOG_FORMAT` | `json` | or `text` |

Secrets are variables only, because the arguments of a process can be read by others:

| Variable | |
|---|---|
| `IZCI_ADMIN_PASSWORD` | required, at least 16 characters |
| `IZCI_INGEST_PASSWORD` | optional, at least 16 characters; with `--ingest-user` it may send data (scope `ingest`) and nothing else |
| `IZCI_S3_ACCESS_KEY`, `IZCI_S3_SECRET_KEY` | required with `--storage s3` |

## Container

The `Dockerfile` builds the dashboard and the program. The container listens on port 8000 and runs as the user with id 10001. With
`--storage disk` it keeps its data in `/data`; a volume mounted there must be writable by that user.

There is no HTTPS: put a proxy in front.

A sender waits for `--flush-interval` and the write itself. It should allow a few times that before it gives up.

## Senders made for Parseable

`/api/v1/ingest`, `X-P-Stream` and Basic work as there. Make a key with the scope `ingest`, use its `id` as the user name and its `secret`
as the password, and change the address.
