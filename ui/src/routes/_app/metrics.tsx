import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { ChartLineIcon, CheckIcon, ChevronsUpDownIcon, RefreshCwIcon, SearchIcon, SearchXIcon, XIcon } from "lucide-react"

import { Failed } from "@/components/common"
import { color, LINES, MetricChart } from "@/components/metric-chart"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, type RowsAnswer, type Stream } from "@/lib/api"
import { num } from "@/lib/format"
import {
  aggsOf, groupFields, INTERVALS, lineName, METRIC_STREAM, needsWholeInterval, span, stats, withUnit, type Agg, type Metric,
  type MetricAnswer,
} from "@/lib/metrics"
import { filtersOf, RANGES, type Range } from "@/lib/query"
import { useLoad } from "@/lib/use-load"
import { cn } from "@/lib/utils"

type Search = { stream?: string; range?: Range; metric?: string; agg?: Agg; by?: string; q?: string }

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined)

export const Route = createFileRoute("/_app/metrics")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    stream: text(s.stream),
    range: typeof s.range === "string" && s.range in RANGES ? (s.range as Range) : undefined,
    metric: text(s.metric),
    agg: text(s.agg) as Agg | undefined,
    // An empty string is "no grouping"; without the member the lines are by service.
    by: typeof s.by === "string" ? s.by : undefined,
    q: text(s.q),
  }),
  component: MetricsPage,
})

/** How many small charts are asked for at a time: each one is a query. */
const CARDS = 6

function NoMetrics({ reload }: { reload: () => void }) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon"><ChartLineIcon /></EmptyMedia>
        <EmptyTitle>No metrics yet</EmptyTitle>
        <EmptyDescription>Send OTLP metrics to /v1/metrics with an API key, then reload this page.</EmptyDescription>
      </EmptyHeader>
      <Button variant="outline" onClick={reload}><RefreshCwIcon />Reload</Button>
    </Empty>
  )
}

function MetricsPage() {
  const streams = useLoad((signal) => api<{ streams: Stream[] }>("GET", "/api/v1/streams", undefined, signal), [])
  const search = Route.useSearch()
  if (streams.error && !streams.data) return <Failed title="The streams cannot be read" error={streams.error} retry={streams.reload} />
  if (!streams.data) return <Skeleton className="h-64 w-full" />
  const names = streams.data.streams.map((s) => s.name).sort()
  const stream = search.stream ?? (names.includes(METRIC_STREAM) ? METRIC_STREAM : names[0])
  if (!stream) return <NoMetrics reload={streams.reload} />
  return <StreamMetrics key={stream} stream={stream} names={names.includes(stream) ? names : [stream, ...names]} />
}

function StreamMetrics({ stream, names }: { stream: string; names: string[] }) {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const range = search.range ?? "1h"
  const query = search.q ?? ""
  const set = (change: Search) => void navigate({ search: (old: Search) => ({ ...old, ...change }), replace: true })

  const [typed, setTyped] = React.useState(query)
  React.useEffect(() => setTyped(query), [query])
  React.useEffect(() => {
    if (typed === query) return
    const t = setTimeout(() => set({ q: typed || undefined }), 300)
    return () => clearTimeout(t)
  }, [typed])
  // A point has no message, so that a word without a field finds nothing and is left out.
  const all = filtersOf(query, [])
  const filters = all.filter((f) => f.field !== "message")

  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => setNow(Date.now()), [range, query])

  const list = useLoad(
    (signal) => {
      const q = new URLSearchParams({ stream, from: new Date(now - RANGES[range].ms).toISOString(), to: new Date(now).toISOString() })
      return api<{ metrics: Metric[]; partial: boolean }>("GET", `/api/v1/metrics?${q}`, undefined, signal)
    },
    [range, now],
  )
  const metrics = list.data?.metrics ?? []
  const metric = metrics.find((m) => m.name === search.metric) ?? metrics[0]

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={stream} onValueChange={(v) => set({ stream: v, metric: undefined, agg: undefined, by: undefined })}>
            <SelectTrigger className="w-48" aria-label="Stream"><SelectValue /></SelectTrigger>
            <SelectContent>{names.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={range} onValueChange={(v) => set({ range: v as Range })}>
            <SelectTrigger className="w-44" aria-label="Time range"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(RANGES).map(([k, r]) => <SelectItem key={k} value={k}>{r.label}</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="outline" size="icon" aria-label="Load again" onClick={() => setNow(Date.now())}>
            <RefreshCwIcon className={list.loading ? "animate-spin" : undefined} />
          </Button>
        </div>
        <InputGroup>
          <InputGroupAddon><SearchIcon /></InputGroupAddon>
          <InputGroupInput
            aria-label="Filter the points"
            placeholder="Filter by fields, such as service:api"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            spellCheck={false}
            autoCapitalize="none"
          />
          {typed && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" aria-label="Clear the filter" onClick={() => setTyped("")}><XIcon /></InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        {filters.length < all.length && (
          <p className="text-sm text-muted-foreground">Words without a field are left out. Write a filter as field:value.</p>
        )}
      </div>

      {list.error && !list.loading && <Failed title="The metrics cannot be read" error={list.error} retry={list.reload} />}
      {list.data?.partial && (
        <Alert><AlertDescription>Not every metric may be listed: the query ran out of time or has too many. Try a shorter range.</AlertDescription></Alert>
      )}

      {!list.data ? (
        list.loading && <Skeleton className="h-96 w-full" />
      ) : !metric ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
            <EmptyTitle>No metrics in this time range</EmptyTitle>
            <EmptyDescription>Try a longer one. Metrics are sent as OTLP to /v1/metrics.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <Chosen key={metric.name} stream={stream} metric={metric} metrics={metrics} range={range} now={now} filters={JSON.stringify(filters)} />
          {metrics.length > 1 && (
            <Cards stream={stream} metrics={metrics.filter((m) => m.name !== metric.name)} range={range} now={now} filters={JSON.stringify(filters)} />
          )}
        </>
      )}
    </>
  )
}

type Ask = { stream: string; metric: Metric; range: Range; now: number; filters: string }

/** The values of one metric over the range, `undefined` while `ready` is not. */
function useValues({ stream, metric, range, now, filters }: Ask, agg: Agg | undefined, by: string, ready: boolean) {
  const interval = INTERVALS[range]
  const { from, to } = span(now, RANGES[range].ms, interval, needsWholeInterval(agg))
  const found = useLoad(
    async (signal) => {
      if (!ready) return undefined
      const body = {
        stream, metric: metric.name, from: new Date(from).toISOString(), to: new Date(to).toISOString(), interval, agg,
        filters: JSON.parse(filters) as unknown, groupBy: by ? [by] : [], limit: LINES,
      }
      return { answer: await api<MetricAnswer>("POST", "/api/v1/metrics", body, signal), from, to }
    },
    [stream, metric.name, range, now, filters, agg, by, ready],
  )
  return { ...found, loading: found.loading || !ready }
}

/** The metric that is picked: its chart, and the numbers of each line. */
function Chosen({ metrics, ...ask }: Ask & { metrics: Metric[] }) {
  const { stream, metric, range, now, filters } = ask
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const set = (change: Search) => void navigate({ search: (old: Search) => ({ ...old, ...change }), replace: true })
  const [open, setOpen] = React.useState(false)

  // Some points of the metric say which attributes it has, and whether a sum only grows.
  const sample = useLoad(
    (signal) => {
      const body = {
        stream, from: new Date(now - RANGES[range].ms).toISOString(), to: new Date(now).toISOString(),
        filters: [{ field: "metric", op: "eq", value: metric.name }], limit: 200,
      }
      return api<RowsAnswer>("POST", "/api/v1/query", body, signal)
    },
    [range, now],
  )
  const rows = sample.data?.rows ?? []
  const aggs = aggsOf(metric, String(rows[0]?.monotonic) === "true")
  const agg = search.agg && aggs.includes(search.agg) ? search.agg : aggs[0]
  const fields = groupFields(rows)
  const by = search.by ?? (metric.services.length ? "service" : "")
  const values = useValues(ask, agg, by, !!sample.data || !!sample.error)
  const answer = values.data?.answer
  const value = (v: number) => withUnit(v, answer?.unit, answer?.agg, metric.type)

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" role="combobox" aria-expanded={open} aria-label="Metric" className="w-80 max-w-full justify-between font-mono text-xs">
                <span className="truncate">{metric.name}</span>
                <ChevronsUpDownIcon className="opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-96 max-w-[calc(100vw-2rem)] p-0" align="start">
              <Command>
                <CommandInput placeholder="Find a metric" />
                <CommandList>
                  <CommandEmpty>No metric matches.</CommandEmpty>
                  <CommandGroup>
                    {metrics.map((m) => (
                      <CommandItem key={m.name} value={m.name} onSelect={() => { setOpen(false); set({ metric: m.name, agg: undefined, by: undefined }) }}>
                        <CheckIcon className={cn(m.name !== metric.name && "opacity-0")} />
                        <span className="truncate font-mono text-xs">{m.name}</span>
                        <Badge variant="secondary" className="ml-auto">{m.type.replace("_", " ")}</Badge>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
          <Select value={agg} onValueChange={(v) => set({ agg: v as Agg })}>
            <SelectTrigger className="w-32" aria-label="Aggregation"><SelectValue /></SelectTrigger>
            <SelectContent>{aggs.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
          </Select>
          {/* A value of a select cannot be empty, so no grouping is a dash. */}
          <Select value={by || "-"} onValueChange={(v) => set({ by: v === "-" ? "" : v })}>
            <SelectTrigger className="w-56" aria-label="Group by"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="-">No grouping</SelectItem>
              {[...new Set([...(by ? [by] : []), ...fields])].map((f) => <SelectItem key={f} value={f}>Group by {f}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <CardDescription>
          {metric.description ? `${metric.description.replace(/\.$/, "")}. ` : ""}
          {RANGES[range].label}, UTC, one value each {INTERVALS[range]}.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {values.error && !values.loading && <Failed title="The query failed" error={values.error} retry={values.reload} />}
        {answer?.partial && (
          <Alert><AlertDescription>Not everything is here: the query ran out of time or met too many points. Try a shorter range.</AlertDescription></Alert>
        )}
        {!answer ? (
          values.loading && <Skeleton className="h-72 w-full" />
        ) : answer.series.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            No values. {filters !== "[]" ? "Try without the filter." : "Try a longer time range."}
          </p>
        ) : (
          <>
            <MetricChart className="h-72" answer={answer} type={metric.type} from={values.data!.from} to={values.data!.to} />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Series</TableHead>
                  <TableHead className="text-right">Min</TableHead>
                  <TableHead className="text-right">Average</TableHead>
                  <TableHead className="text-right">Max</TableHead>
                  <TableHead className="text-right">Last</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {answer.series.map((s, i) => {
                  const n = stats(s.points)
                  return (
                    <TableRow key={JSON.stringify(s.by)}>
                      <TableCell className="w-full max-w-0 min-w-32">
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="size-2 shrink-0 rounded-[2px]" style={{ background: color(i) }} />
                          <span className="truncate" title={lineName(s.by)}>{lineName(s.by)}</span>
                        </span>
                      </TableCell>
                      {[n?.min, n?.avg, n?.max, n?.last].map((c, j) => (
                        <TableCell key={j} className="text-right tabular-nums">{c === undefined ? "-" : value(c)}</TableCell>
                      ))}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground tabular-nums">
              {answer.more && `Only the ${LINES} lines with the most points are shown. `}
              {num(answer.scannedRows)} rows read in {num(answer.tookMs)} ms.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}

/** The other metrics, each with a small chart, to pick from. */
function Cards({ metrics, ...ask }: Omit<Ask, "metric"> & { metrics: Metric[] }) {
  const [shown, setShown] = React.useState(CARDS)
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-semibold">Other metrics</h2>
      <div className="grid grid-cols-1 gap-4 @2xl/main:grid-cols-2 @5xl/main:grid-cols-3">
        {metrics.slice(0, shown).map((m) => <Small key={m.name} {...ask} metric={m} />)}
      </div>
      {metrics.length > shown && (
        <Button variant="outline" className="self-center" onClick={() => setShown(shown + CARDS)}>Show more</Button>
      )}
    </div>
  )
}

function Small(ask: Ask) {
  const { metric } = ask
  const navigate = Route.useNavigate()
  // Without one the server takes what fits the metric; for a histogram that is the average, and p95 says more.
  const agg = metric.type === "histogram" || metric.type === "exponential_histogram" ? "p95" : undefined
  const values = useValues(ask, agg, "", true)
  const answer = values.data?.answer
  const last = answer?.series[0]?.points.at(-1)
  return (
    <Card className="relative gap-3 py-4 transition-colors hover:bg-accent/50">
      <CardHeader className="px-4">
        <CardTitle className="min-w-0 font-mono text-xs font-medium">
          <button
            className="block max-w-full truncate rounded-sm text-left outline-none after:absolute after:inset-0 after:z-10 after:rounded-xl focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50"
            onClick={() => {
              void navigate({ search: (old: Search) => ({ ...old, metric: metric.name, agg: undefined, by: undefined }), replace: true })
              scrollTo({ top: 0 })
            }}
          >
            {metric.name}
          </button>
        </CardTitle>
        <CardDescription>
          {last ? `${answer!.agg} ${withUnit(last.value, answer!.unit, answer!.agg, metric.type)}` : values.loading ? "Loading" : values.error ?? "No values"}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4">
        {answer?.series.length ? (
          <MetricChart className="h-28" answer={answer} type={metric.type} from={values.data!.from} to={values.data!.to} legend={false} />
        ) : (
          <div className="h-28" />
        )}
      </CardContent>
    </Card>
  )
}
