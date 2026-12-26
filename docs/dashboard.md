# Dashboard

The server serves it at `/`. Log in with a username and a password; `docs/api.md` says who has which.

| Page | For | |
|---|---|---|
| Logs | everyone | a stream and a time range, search, levels, volume over time, live tail, one record in full |
| API keys | admins | make and revoke |
| Users | admins | add, change the role, disable, set a new password, delete |
| Storage | admins | where the data is, its size by stream, the settings of the server |

In the search, words match the message and `field:value` matches a field; quotes keep spaces together. All times are UTC.

## Working on it

The source is in `ui/`. `bun run build` there makes the page and writes its files into `src/dashboard/assets.xl`, which the program is
then built with; the program does not build without it. `bun run dev` serves the page with a server on `127.0.0.1:8000` behind it.
`bun run typecheck` and `bun run test` check it.

`ui/src/components/ui/` is copied from shadcn/ui, and `ui/src/shadcn.css` from its package.

## Not built

- Pages for traces (the server has the API, `docs/api.md`), metrics and alerts.
- An overview page.
- Fonts other than the Latin ones; other letters use a font of the system.
- Tests in a browser.
