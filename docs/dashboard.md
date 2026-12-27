# Dashboard

The server serves it at `/`. Log in with a username and a password; `docs/api.md` says who has which.

| Page | For | |
|---|---|---|
| Logs | everyone | a stream and a time range, search, levels, volume over time, live tail, one record in full |
| Traces | everyone | the traces of a time range with their p50 and p95 duration, filters by name, status, duration and span fields; one trace as a waterfall with the attributes of each span and its log lines |
| Metrics | everyone | one metric over time with the aggregation that fits it (rates, p50, p95, p99), grouped by service or an attribute, filtered by fields; the other metrics as small charts |
| Alerts | everyone; admins change | rules with their state and last value, what has fired, the channels; a form with a preview of the last hours |
| API keys | admins | make and revoke |
| Users | admins | add, change the role, disable, set a new password, delete |
| Storage | admins | where the data is, its size by stream, the settings of the server |

In the search, words match the message and `field:value` matches a field; quotes keep spaces together. All times are UTC.

On Traces, words are a part of the name of the root span and `field:value` must match one span of the trace; a whole trace id and Enter
opens that trace. On Metrics only `field:value` filters count. A rate, increase, count or sum shows finished intervals only, and
an interval is never shorter than a minute.

A log line with a trace id has a link to its trace. The trace is looked for in the stream named like the one of the line (`shop-logs` and
`shop-traces`), else in `traces`, else in the first whose name ends in `traces`; Traces opens with the same choice. The logs of a trace are
looked for in the other streams, at most 20 of them, within an hour of its start.

## Working on it

The source is in `ui/`. `bun run build` there makes the page and writes its files into `src/dashboard/assets.xl`, which the program is
then built with; the program does not build without it. `bun run dev` serves the page with a server on `127.0.0.1:8000` behind it.
`bun run typecheck` and `bun run test` check it.

`ui/src/components/ui/` is copied from shadcn/ui, and `ui/src/shadcn.css` from its package.

## Not built

- Sorting traces by duration; the list is in the order of time.
- An overview page.
- Fonts other than the Latin ones; other letters use a font of the system.
- Tests in a browser.
