import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ChevronLeftIcon, ChevronRightIcon, RefreshCwIcon, SearchIcon, SearchXIcon, ScrollTextIcon, WaypointsIcon, XIcon } from "lucide-react"

import { CopyButton, Failed, LevelBadge } from "@/components/common"
import { LogVolume } from "@/components/log-volume"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api, type GroupsAnswer, type Row, type RowsAnswer, type Stream } from "@/lib/api"
import { clock, dateTime, num } from "@/lib/format"
import { filtersOf, LEVELS, RANGES, term, type Range } from "@/lib/query"
import { isTraceId, traceStreamOf } from "@/lib/traces"
import { useLoad } from "@/lib/use-load"

type Search = { stream?: string; range?: Range; q?: string; levels?: string }

export const Route = createFileRoute("/_app/logs")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    stream: typeof s.stream === "string" ? s.stream : undefined,
    range: typeof s.range === "string" && s.range in RANGES ? (s.range as Range) : undefined,
    q: typeof s.q === "string" && s.q ? s.q : undefined,
    levels: typeof s.levels === "string" && s.levels ? s.levels : undefined,
  }),
  component: LogsPage,
})

const SIZE = 50
/** The server gives at most this many rows of a query, over all pages. */
const MOST = 10_000
const TAIL_ROWS = 500

function LogsPage() {
  const streams = useLoad((signal) => api<{ streams: Stream[] }>("GET", "/api/v1/streams", undefined, signal), [])
  const search = Route.useSearch()
  if (streams.error && !streams.data) return <Failed title="The streams cannot be read" error={streams.error} retry={streams.reload} />
  if (!streams.data) return <Skeleton className="h-64 w-full" />
  const names = streams.data.streams.map((s) => s.name).sort()
  const stream = search.stream ?? names[0]
  if (!stream) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon"><ScrollTextIcon /></EmptyMedia>
          <EmptyTitle>No logs yet</EmptyTitle>
          <EmptyDescription>Send records to /api/v1/ingest or /v1/logs with an API key, then reload this page.</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" onClick={streams.reload}><RefreshCwIcon />Reload</Button>
      </Empty>
    )
  }
  return <StreamLogs key={stream} stream={stream} names={names.includes(stream) ? names : [stream, ...names]} />
}

function StreamLogs({ stream, names }: { stream: string; names: string[] }) {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const range = search.range ?? "1h"
  const query = search.q ?? ""
  const levels = search.levels?.split(",") ?? []
  const set = (change: Search) => void navigate({ search: (old: Search) => ({ ...old, ...change }), replace: true })
  const filters = JSON.stringify(filtersOf(query, levels))

  const [text, setText] = React.useState(query)
  React.useEffect(() => setText(query), [query])
  React.useEffect(() => {
    if (text === query) return
    const t = setTimeout(() => set({ q: text || undefined }), 300)
    return () => clearTimeout(t)
  }, [text])

  const [live, setLive] = React.useState(false)
  const [page, setPage] = React.useState(0)
  React.useEffect(() => setPage(0), [range, filters])
  // The end of the range stays the same while pages are turned, so that they do not move.
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => setNow(Date.now()), [range, filters, live])
  // A record may have a time up to a day ahead of this clock.
  const from = now - RANGES[range].ms
  const span = { stream, from: new Date(from).toISOString(), to: new Date(now + 60_000).toISOString(), filters: JSON.parse(filters) as unknown }

  const rows = useLoad(
    (signal) => api<RowsAnswer>("POST", "/api/v1/query", { ...span, limit: SIZE, offset: page * SIZE }, signal),
    [filters, range, now, page],
  )
  const volume = useLoad(
    (signal) => api<GroupsAnswer>("POST", "/api/v1/query", { ...span, groupBy: ["level"], interval: RANGES[range].interval, limit: MOST }, signal),
    [filters, range, now],
  )
  const tail = useTail(live, stream, filters)
  const [open, setOpen] = React.useState<Row | null>(null)

  const pick = (field: string, value: string) => {
    set({ q: `${query} ${term(field, value)}`.trim() })
    setOpen(null)
  }
  const stored = rows.data?.rows ?? []
  const shown = live && page === 0 ? [...tail.rows, ...stored].slice(0, TAIL_ROWS) : stored
  const partial = rows.data?.partial || volume.data?.partial

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={stream} onValueChange={(v) => set({ stream: v })}>
            <SelectTrigger className="w-48" aria-label="Stream"><SelectValue /></SelectTrigger>
            <SelectContent>{names.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={range} onValueChange={(v) => set({ range: v as Range })}>
            <SelectTrigger className="w-44" aria-label="Time range"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(RANGES).map(([k, r]) => <SelectItem key={k} value={k}>{r.label}</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="outline" size="icon" aria-label="Load again" onClick={() => setNow(Date.now())}>
            <RefreshCwIcon className={rows.loading ? "animate-spin" : undefined} />
          </Button>
          <div className="ml-auto flex items-center gap-2">
            <Switch id="live" checked={live} onCheckedChange={(on) => { setLive(on); setPage(0) }} />
            <Label htmlFor="live">Live tail</Label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="min-w-64 flex-1">
            <InputGroupAddon><SearchIcon /></InputGroupAddon>
            <InputGroupInput
              aria-label="Search logs"
              placeholder="Search messages, or a field such as service:api"
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              autoCapitalize="none"
            />
            {text && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setText("")}><XIcon /></InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <ToggleGroup
            type="multiple"
            variant="outline"
            value={levels}
            onValueChange={(v: string[]) => set({ levels: v.join(",") || undefined })}
            aria-label="Levels"
          >
            {LEVELS.map((l) => <ToggleGroupItem key={l} value={l} className="px-3">{l}</ToggleGroupItem>)}
          </ToggleGroup>
        </div>
      </div>

      {rows.error && !rows.loading && <Failed title="The query failed" error={rows.error} retry={rows.reload} />}
      {tail.error && <Failed title="Live tail stopped" error={tail.error} />}
      {(partial || tail.gap) && (
        <Alert>
          <AlertDescription>
            {partial && "Not everything is here: the query ran out of time or has too many groups. Try a shorter range. "}
            {tail.gap && "Live tail left lines out, because they came too fast."}
          </AlertDescription>
        </Alert>
      )}

      <Card className="py-4">
        <CardContent className="px-4">
          <LogVolume groups={volume.data?.groups ?? []} from={from} to={now} interval={RANGES[range].interval} />
        </CardContent>
      </Card>

      {rows.loading && !rows.data ? (
        <Skeleton className="h-64 w-full" />
      ) : shown.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
            <EmptyTitle>No log lines match</EmptyTitle>
            <EmptyDescription>Try a longer time range, or clear the search.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader className="bg-muted">
              <TableRow>
                <TableHead className="w-32 pl-4">Time (UTC)</TableHead>
                <TableHead className="w-24">Level</TableHead>
                <TableHead className="hidden w-48 @3xl/main:table-cell">Service</TableHead>
                <TableHead>Message</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row, i) => (
                <TableRow key={`${row.time} ${i}`} className="cursor-pointer" onClick={() => setOpen(row)}>
                  <TableCell className="pl-4 font-mono text-xs text-muted-foreground" title={dateTime(row.time)}>{clock(row.time)}</TableCell>
                  <TableCell><LevelBadge level={String(row.level ?? "")} /></TableCell>
                  <TableCell className="hidden text-muted-foreground @3xl/main:table-cell">{row.service}</TableCell>
                  <TableCell className="w-full max-w-0 min-w-56">
                    <button className="block w-full truncate rounded-sm text-left font-mono text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                      {row.message ?? JSON.stringify(row)}
                    </button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground tabular-nums">
          {rows.data && `Page ${page + 1}. ${num(rows.data.scannedRows)} rows read in ${num(rows.data.tookMs)} ms.`}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeftIcon />Newer</Button>
          <Button variant="outline" size="sm" disabled={!rows.data?.more || (page + 2) * SIZE > MOST} onClick={() => setPage(page + 1)}>
            Older<ChevronRightIcon />
          </Button>
        </div>
      </div>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
          {open && <Line row={open} traceStream={traceStreamOf(names, stream)} onPick={pick} />}
        </SheetContent>
      </Sheet>
    </>
  )
}

/** Everything of one record. */
function Line({ row, traceStream, onPick }: { row: Row; traceStream?: string; onPick: (field: string, value: string) => void }) {
  const fields = Object.entries(row).filter(([k]) => k !== "time" && k !== "message")
  const trace = row.trace_id
  return (
    <>
      <SheetHeader className="pr-12">
        <div className="mb-1"><LevelBadge level={String(row.level ?? "")} /></div>
        <SheetTitle className="leading-snug break-words">{row.message ?? "A record without a message"}</SheetTitle>
        <SheetDescription>{row.time.replace("T", " ").replace("Z", "")} UTC</SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-2 px-4">
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">Select a value to filter by it.</p>
          <CopyButton text={JSON.stringify(row, null, 2)} what="Record" />
        </div>
        <dl className="divide-y rounded-md border text-sm">
          {fields.map(([k, v]) => (
            <div key={k} className="grid grid-cols-2 gap-3 px-3 py-2">
              <dt className="break-words text-muted-foreground">{k}</dt>
              <dd className="font-mono text-xs leading-5 break-all">
                <button className="text-left underline-offset-4 hover:underline" title="Filter by this value" onClick={() => onPick(k, String(v))}>
                  {String(v)}
                </button>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {trace !== undefined && (
        <SheetFooter>
          {isTraceId(String(trace)) && (
            <Button asChild>
              <Link to="/traces/$traceId" params={{ traceId: String(trace).toLowerCase() }} search={{ stream: traceStream, at: row.time }}>
                <WaypointsIcon />Open the trace
              </Link>
            </Button>
          )}
          <Button variant="outline" onClick={() => onPick("trace_id", String(trace))}>Show all lines of this trace</Button>
        </SheetFooter>
      )}
    </>
  )
}

/** The rows that come in while it is on, newest first. */
function useTail(on: boolean, stream: string, filters: string) {
  const [state, setState] = React.useState<{ rows: Row[]; gap: boolean; error?: string }>({ rows: [], gap: false })
  React.useEffect(() => {
    setState({ rows: [], gap: false })
    if (!on) return
    const source = new EventSource(`/api/v1/tail?${new URLSearchParams({ stream, filters })}`)
    source.addEventListener("rows", (e) => {
      const fresh = (JSON.parse((e as MessageEvent<string>).data) as Row[]).reverse()
      setState((old) => ({ ...old, rows: [...fresh, ...old.rows].slice(0, TAIL_ROWS) }))
    })
    source.addEventListener("gap", () => setState((old) => ({ ...old, gap: true })))
    source.onopen = () => setState((old) => ({ ...old, error: undefined }))
    source.onerror = () => {
      // While it is only reconnecting the browser tries on by itself.
      if (source.readyState !== EventSource.CLOSED) return
      setState((old) => ({ ...old, error: "The server refused it. Reload the page, or log in again." }))
    }
    return () => source.close()
  }, [on, stream, filters])
  return state
}
