import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, CircleCheckIcon, RefreshCwIcon, SearchIcon,
  SearchXIcon, WaypointsIcon, XIcon,
} from "lucide-react"

import { Failed } from "@/components/common"
import { Latency } from "@/components/latency"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, type Stream } from "@/lib/api"
import { clock, dateTime, num } from "@/lib/format"
import { RANGES, type Range } from "@/lib/query"
import { isTraceId, ms, TRACE_STREAM, traceSearch, type Bucket } from "@/lib/traces"
import { useLoad } from "@/lib/use-load"

type Search = { stream?: string; range?: Range; q?: string; status?: "ok" | "error"; min?: number; order?: "asc" }

type Trace = {
  traceId: string
  time: string
  durationMs: number
  name?: string
  service?: string
  httpStatus?: string
  status: "ok" | "error"
  error?: string
  spans: number
  services: string[]
  rootMissing: boolean
}
type Answer = { traces: Trace[]; total: number; buckets: Bucket[]; more: boolean; partial: boolean; scannedRows: number; tookMs: number }

const DURATIONS: Record<string, string> = { "0": "Any duration", "100": "Over 100 ms", "500": "Over 500 ms", "1000": "Over 1 s", "5000": "Over 5 s" }

export const Route = createFileRoute("/_app/traces/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    stream: typeof s.stream === "string" ? s.stream : undefined,
    range: typeof s.range === "string" && s.range in RANGES ? (s.range as Range) : undefined,
    q: typeof s.q === "string" && s.q ? s.q : undefined,
    status: s.status === "ok" || s.status === "error" ? s.status : undefined,
    min: typeof s.min === "number" && String(s.min) in DURATIONS && s.min > 0 ? s.min : undefined,
    order: s.order === "asc" ? "asc" : undefined,
  }),
  component: TracesPage,
})

const SIZE = 25
/** The server gives at most this many traces, over all pages. */
const MOST = 10_000

function TracesPage() {
  const streams = useLoad((signal) => api<{ streams: Stream[] }>("GET", "/api/v1/streams", undefined, signal), [])
  const search = Route.useSearch()
  if (streams.error && !streams.data) return <Failed title="The streams cannot be read" error={streams.error} retry={streams.reload} />
  if (!streams.data) return <Skeleton className="h-64 w-full" />
  const names = streams.data.streams.map((s) => s.name).sort()
  const stream = search.stream ?? (names.includes(TRACE_STREAM) ? TRACE_STREAM : names[0])
  if (!stream) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon"><WaypointsIcon /></EmptyMedia>
          <EmptyTitle>No traces yet</EmptyTitle>
          <EmptyDescription>Send OTLP spans to /v1/traces with an API key, then reload this page.</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" onClick={streams.reload}><RefreshCwIcon />Reload</Button>
      </Empty>
    )
  }
  return <StreamTraces key={stream} stream={stream} names={names.includes(stream) ? names : [stream, ...names]} />
}

function StreamTraces({ stream, names }: { stream: string; names: string[] }) {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const range = search.range ?? "1h"
  const query = search.q ?? ""
  const set = (change: Search) => void navigate({ search: (old: Search) => ({ ...old, ...change }), replace: true })
  const openId = (id: string) => void navigate({ to: "/traces/$traceId", params: { traceId: id.trim().toLowerCase() }, search: { stream } })

  const [text, setText] = React.useState(query)
  React.useEffect(() => setText(query), [query])
  React.useEffect(() => {
    // A whole trace id is not a search: Enter opens it.
    if (text === query || isTraceId(text)) return
    const t = setTimeout(() => set({ q: text || undefined }), 300)
    return () => clearTimeout(t)
  }, [text])

  const filtersKey = JSON.stringify([query, search.status, search.min, search.order])
  const [page, setPage] = React.useState(0)
  React.useEffect(() => setPage(0), [range, filtersKey])
  // The end of the range stays the same while pages are turned, so that they do not move.
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => setNow(Date.now()), [range, filtersKey])
  const from = now - RANGES[range].ms
  const { interval } = RANGES[range]

  const found = useLoad(
    (signal) => {
      const { name, filters } = traceSearch(query)
      const body = {
        stream, from: new Date(from).toISOString(), to: new Date(now + 60_000).toISOString(),
        name, filters, status: search.status, minDurationMs: search.min, order: search.order, interval,
        limit: SIZE, offset: page * SIZE,
      }
      return api<Answer>("POST", "/api/v1/traces", body, signal)
    },
    [filtersKey, range, now, page],
  )
  const data = found.data
  const traces = data?.traces ?? []
  const longest = traces.reduce((m, t) => Math.max(m, t.durationMs), 1)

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
            <RefreshCwIcon className={found.loading ? "animate-spin" : undefined} />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="min-w-64 flex-1">
            <InputGroupAddon><SearchIcon /></InputGroupAddon>
            <InputGroupInput
              aria-label="Search traces"
              placeholder="Root span name, service:api, or a whole trace id and Enter"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && isTraceId(text) && openId(text)}
              spellCheck={false}
              autoCapitalize="none"
            />
            {text && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setText("")}><XIcon /></InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <Tabs value={search.status ?? "all"} onValueChange={(v) => set({ status: v === "all" ? undefined : (v as "ok" | "error") })}>
            <TabsList aria-label="Status">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="ok">OK</TabsTrigger>
              <TabsTrigger value="error">Errors</TabsTrigger>
            </TabsList>
          </Tabs>
          <Select value={String(search.min ?? 0)} onValueChange={(v) => set({ min: Number(v) || undefined })}>
            <SelectTrigger className="w-40" aria-label="Shortest duration"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(DURATIONS).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>

      {found.error && !found.loading && <Failed title="The query failed" error={found.error} retry={found.reload} />}
      {data?.partial && (
        <Alert>
          <AlertDescription>Not everything is here: the query ran out of time or has too many traces. Try a shorter range.</AlertDescription>
        </Alert>
      )}

      {found.loading && !data ? (
        <Skeleton className="h-64 w-full" />
      ) : traces.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
            <EmptyTitle>No traces match</EmptyTitle>
            <EmptyDescription>Try a longer time range, or clear the search.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <Card className="gap-4 py-4">
            <CardHeader className="px-4">
              <CardTitle>Duration of matching traces</CardTitle>
              <CardDescription>{RANGES[range].label}, UTC</CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              <Latency buckets={data?.buckets ?? []} from={from} to={now} interval={interval} />
            </CardContent>
          </Card>
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead className="pl-4">Name</TableHead>
                  <TableHead className="hidden w-40 @3xl/main:table-cell">Service</TableHead>
                  <TableHead className="w-24">Status</TableHead>
                  <TableHead className="hidden w-20 text-right @3xl/main:table-cell">Spans</TableHead>
                  <TableHead className="w-24">Duration</TableHead>
                  <TableHead className="w-32" aria-sort={search.order ? "ascending" : "descending"}>
                    <Button variant="ghost" size="sm" className="-ml-3" onClick={() => set({ order: search.order ? undefined : "asc" })}>
                      Time (UTC)
                      {search.order ? <ArrowUpIcon aria-label="oldest first" /> : <ArrowDownIcon aria-label="newest first" />}
                    </Button>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {traces.map((t) => (
                  <TableRow key={t.traceId} className="relative">
                    <TableCell className="w-full max-w-0 min-w-48 pl-4">
                      {/* The link covers the whole row. */}
                      <Link
                        to="/traces/$traceId"
                        params={{ traceId: t.traceId }}
                        search={{ stream, at: t.time }}
                        className="block rounded-sm outline-none after:absolute after:inset-0 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        <span className="block truncate font-medium">{t.name ?? "A span without a name"}</span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">
                          {t.error ?? (t.rootMissing ? `${t.traceId.slice(0, 16)}, root span missing` : t.traceId.slice(0, 16))}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground @3xl/main:table-cell">
                      {t.service}
                      {t.services.length > 1 && <span className="ml-1 text-xs" title={t.services.join(", ")}>+{t.services.length - 1}</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={t.status === "error" ? "text-destructive" : "text-muted-foreground"}>
                        {t.status === "error" ? <CircleAlertIcon /> : <CircleCheckIcon />}
                        {t.httpStatus ?? t.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums @3xl/main:table-cell">{num(t.spans)}</TableCell>
                    <TableCell>
                      <span className="tabular-nums">{ms(t.durationMs)}</span>
                      <span aria-hidden className="mt-1 block h-1 w-20 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-chart-1" style={{ width: `${Math.max(2, (100 * t.durationMs) / longest)}%` }} />
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground" title={dateTime(t.time)}>{clock(t.time)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground tabular-nums">
          {data && `${num(data.total)} traces, page ${page + 1}. ${num(data.scannedRows)} rows read in ${num(data.tookMs)} ms.`}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
            <ChevronLeftIcon />Previous
          </Button>
          <Button variant="outline" size="sm" disabled={!data?.more || (page + 2) * SIZE > MOST} onClick={() => setPage(page + 1)}>
            Next<ChevronRightIcon />
          </Button>
        </div>
      </div>
    </>
  )
}
