# izci

An observability server in xlang: logs, traces, metrics, alerts and a dashboard.

## Commits

- Never add `Co-Authored-By` trailers or any AI attribution to commits, pull requests, tags or release notes unless explicitly asked.
- Write short [Conventional Commits](https://www.conventionalcommits.org/) (`feat: ...`, `fix: ...`) that say what changed.
- release-please makes the releases from them; never edit `CHANGELOG.md` or `.release-please-manifest.json`, or push a version tag, by hand.
- The only long-lived branch is `main`.

## Layout

| Folder | What it does | What it does not do |
|---|---|---|
| `src/row` | a record: its time, fields and columns | |
| `src/store` | the journal, the catalog, the segments; the only one that reads and writes objects | know HTTP or queries |
| `src/ingest` | bodies to records, and the rules every record goes through | know HTTP |
| `src/query` | reads a query and runs it on the pieces the store gives | know HTTP |
| `src/alert` | alert rules, their checks and notifications; the only one that calls out to other servers | know HTTP routes |
| `src/auth` | API keys, dashboard users, passwords and sessions | know HTTP |
| `ui` | the dashboard: a TanStack Start single page app with shadcn/ui; its build writes `src/dashboard/`, which is not in git | show sample data; have a page without a server behind it |
| `src/memory.xl` | the heap of the program: gives free memory back to the system | |
| `vendor` | xl-cmd and xl-column with the changes that std v2 needs; goes away when their releases have them | get other changes |
| `src/http` | routes; the only one besides `src/main.xl` that uses xl-web | |

- `src/json.xl` is the only file that names the package of the JSON reader. xl-web will change when HTTP leaves xl-std; keep it that way.
- The name of the product stands in `src/name.xl`, `xlang.toml`, `release-please-config.json`, `test/` and the documents only.
- `src/store/index.xl` is the facade of the store. A `Store` must not move after `start`.
- An acknowledged record must survive `kill -9`. `test/e2e.py` checks that.
- What a released version wrote must stay readable: `docs/storage.md`. A new member of the catalog is `@optional`.
- Tests that use helpers under `#if test` stand under it too.

## Documents

- They live in `docs/`; `docs/INDEX.md` lists them. A change that makes one wrong corrects it in the same commit.
- ASCII dashes only.
