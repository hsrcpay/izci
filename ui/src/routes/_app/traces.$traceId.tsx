import * as React from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ArrowLeftIcon, ChevronDownIcon, ChevronRightIcon, CircleAlertIcon, ScrollTextIcon, SearchXIcon } from "lucide-react"

import { CopyButton, Failed, LevelBadge } from "@/components/common"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, ApiError, type Row, type RowsAnswer, type Stream } from "@/lib/api"
import { clock, dateTime, num } from "@/lib/format"
import { term } from "@/lib/query"
import { around, cause, ms, pretty, rangeSince, serviceColors, totalMs, traceStreamOf, tree, visible, type Span } from "@/lib/traces"
import { useLoad } from "@/lib/use-load"
import { cn } from "@/lib/utils"

/** `at` is a moment of the trace, which makes the search for it short. */
type Search = { stream?: string; at?: string }

export const Route = createFileRoute("/_app/traces/$traceId")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    stream: typeof s.stream === "string" ? s.stream : undefined,
    at: typeof s.at === "string" && !Number.isNaN(Date.parse(s.at)) ? s.at : undefined,
  }),
  component: TracePage,
})

type Answer = { traceId: string; spans: Span[]; more: boolean; partial: boolean }

async function readTrace(id: string, stream: string, at: string | undefined, signal: AbortSignal): Promise<Answer | null> {
  const get = (range: Record<string, string>) =>
    api<Answer>("GET", `/api/v1/traces/${encodeURIComponent(id)}?${new URLSearchParams({ stream, ...range })}`, undefined, signal)
  const missing = (e: unknown) => e instanceof ApiError && e.status === 404
  try {
    if (at) {
      try {
        return await get(around(at))
      } catch (e) {
        if (!missing(e)) throw e
        // The trace may lie elsewhere, such as when a log line was written long after it.
      }
    }
    return await get({})
  } catch (e) {
    if (missing(e)) return null
    throw e
  }
}

function TracePage() {
  const { traceId } = Route.useParams()
  const { stream: named, at } = Route.useSearch()
  const streams = useLoad(
    async (signal) => (named ? { streams: [] } : api<{ streams: Stream[] }>("GET", "/api/v1/streams", undefined, signal)),
    [named],
  )
  if (named) return <StreamTrace traceId={traceId} stream={named} at={at} />
  if (streams.error && !streams.data) return <Failed title="The streams cannot be read" error={streams.error} retry={streams.reload} />
  if (!streams.data) return <Skeleton className="h-64 w-full" />
  return <StreamTrace traceId={traceId} stream={traceStreamOf(streams.data.streams.map((s) => s.name)) ?? "traces"} at={at} />
}

function StreamTrace({ traceId, stream, at }: { traceId: string; stream: string; at?: string }) {
  const trace = useLoad((signal) => readTrace(traceId, stream, at, signal), [traceId, stream, at])

  const back = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 self-start text-muted-foreground">
      <Link to="/traces" search={{ stream }}><ArrowLeftIcon />All traces</Link>
    </Button>
  )
  // What was loaded for another trace is not shown.
  const data = trace.data && trace.data.traceId === traceId.toLowerCase() ? trace.data : null
  if (trace.loading && !data) return <>{back}<Skeleton className="h-64 w-full" /></>
  if (trace.error && !data) return <>{back}<Failed title="The trace cannot be read" error={trace.error} retry={trace.reload} /></>
  if (!data || data.spans.length === 0) {
    return (
      <>
        {back}
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
            <EmptyTitle>No such trace</EmptyTitle>
            <EmptyDescription>
              No span in the stream {stream} has this trace id. It may not have arrived yet, or it was not sampled.
            </EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" onClick={trace.reload}>Look again</Button>
        </Empty>
      </>
    )
  }
  return <>{back}<Waterfall key={`${data.traceId} ${stream}`} data={data} stream={stream} /></>
}

const TICKS = [0, 0.25, 0.5, 0.75, 1]
const COLUMNS = "grid grid-cols-1 @2xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"

function Waterfall({ data, stream }: { data: Answer; stream: string }) {
  const { spans, traceId } = data
  const nodes = React.useMemo(() => tree(spans), [spans])
  const colors = React.useMemo(() => serviceColors(spans), [spans])
  const total = React.useMemo(() => totalMs(spans), [spans])
  const failed = spans.filter((s) => s.status === "error")
  const origin = React.useMemo(() => cause(nodes), [nodes])
  const [selected, setSelected] = React.useState(() => (origin ?? nodes[0].span).span_id)
  const [closed, setClosed] = React.useState<ReadonlySet<string>>(new Set())
  const span = spans.find((s) => s.span_id === selected) ?? nodes[0].span
  const root = nodes[0].span
  const start = spans[0].time
  const rootMissing = !spans.some((s) => !s.parent_span_id)

  const toggle = (id: string) => {
    const next = new Set(closed)
    if (!next.delete(id)) next.add(id)
    setClosed(next)
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight break-all">{root.name ?? "A span without a name"}</h1>
          {failed.length > 0 && (
            <Badge variant="outline" className="text-destructive">
              <CircleAlertIcon />{num(failed.length)} {failed.length === 1 ? "error" : "errors"}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>{ms(total)}</span>
          <span>{num(spans.length)} {spans.length === 1 ? "span" : "spans"}</span>
          <span>{dateTime(start)} UTC</span>
          <span className="inline-flex min-w-0 items-center gap-1">
            <span className="font-mono text-xs break-all">{traceId}</span>
            <CopyButton text={traceId} what="Trace id" />
          </span>
        </div>
      </div>

      {origin?.status_message && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{origin.name}</AlertTitle>
          <AlertDescription>{origin.status_message}</AlertDescription>
        </Alert>
      )}
      {(data.more || data.partial || rootMissing) && (
        <Alert>
          <AlertDescription>
            {data.more && `Only the first ${num(spans.length)} spans are shown. `}
            {data.partial && "Some spans may be missing, because a part of the data could not be read in time. "}
            {rootMissing && "The root span has not arrived."}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-4 @5xl/main:grid-cols-[minmax(0,1fr)_24rem]">
        <Card className="gap-4 pb-3">
          <CardHeader>
            <CardTitle>Spans</CardTitle>
            <CardDescription className="flex flex-wrap gap-x-4 gap-y-1">
              {[...colors].map(([name, color]) => <ServiceName key={name} name={name} color={color} />)}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-3">
            <div className={cn(COLUMNS, "gap-x-3 border-b px-3 pb-2 text-xs text-muted-foreground")}>
              <span className="hidden @2xl/main:inline">Name</span>
              <div className="flex justify-between tabular-nums">
                {TICKS.map((t) => (
                  <span key={t} className={t === 0.25 || t === 0.75 ? "hidden @2xl/main:inline" : ""}>{t === 0 ? "0" : ms(total * t)}</span>
                ))}
              </div>
            </div>
            <ul className="pt-1 [--indent:0.5rem] @2xl/main:[--indent:1rem]">
              {visible(nodes, closed).map(({ span: s, depth, children }, i) => {
                const left = total ? (100 * s.offset_ms) / total : 0
                const width = total ? Math.max(0.4, (100 * (s.duration_ms ?? 0)) / total) : 100
                const on = s.span_id === span.span_id
                const name = s.name ?? s.span_id
                const error = s.status === "error"
                return (
                  <li
                    key={`${s.span_id} ${i}`}
                    className={cn(COLUMNS, "relative items-center gap-x-3 rounded-md px-3 pb-1.5 @2xl/main:pb-0", on ? "bg-muted" : "hover:bg-muted/50")}
                  >
                    {/* A deep tree stops moving to the right, so that the names keep room. */}
                    <div className="flex min-w-0 items-center" style={{ paddingLeft: `calc(${Math.min(depth, 12)} * var(--indent))` }}>
                      {children > 0 ? (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="z-10 shrink-0"
                          aria-label={closed.has(s.span_id) ? `Expand ${name}` : `Collapse ${name}`}
                          aria-expanded={!closed.has(s.span_id)}
                          onClick={() => toggle(s.span_id)}
                        >
                          {closed.has(s.span_id) ? <ChevronRightIcon /> : <ChevronDownIcon />}
                        </Button>
                      ) : (
                        <span className="w-6 shrink-0" />
                      )}
                      <button
                        className="min-w-0 flex-1 truncate rounded-sm py-1.5 text-left text-sm outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50"
                        aria-pressed={on}
                        title={`${s.service ?? ""} ${name}`.trim()}
                        onClick={() => setSelected(s.span_id)}
                      >
                        {name}
                      </button>
                      {error && <CircleAlertIcon className="ml-1 size-3.5 shrink-0 text-destructive" aria-label="error" />}
                      <span className="ml-3 shrink-0 text-xs text-muted-foreground tabular-nums">{ms(s.duration_ms ?? 0)}</span>
                    </div>
                    <div className="relative h-3 @2xl/main:h-7">
                      <span
                        className="absolute top-0 h-3 rounded-[3px] @2xl/main:top-2"
                        style={{
                          left: `${Math.min(left, 99.6)}%`,
                          width: `${Math.min(width, 100 - Math.min(left, 99.6))}%`,
                          background: error ? "var(--destructive)" : colors.get(String(s.service ?? "")),
                        }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>

        <Card className="gap-4 @5xl/main:sticky @5xl/main:top-4">
          <CardHeader>
            <CardTitle className="leading-snug break-words">{span.name ?? "A span without a name"}</CardTitle>
            <CardDescription className="flex flex-wrap gap-x-4 gap-y-1">
              <ServiceName name={String(span.service ?? "")} color={colors.get(String(span.service ?? ""))} />
              <span>{ms(span.duration_ms ?? 0)}, starts at {ms(span.offset_ms)}</span>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="attributes" className="gap-4">
              <TabsList className="w-full">
                <TabsTrigger value="attributes">Attributes</TabsTrigger>
                <TabsTrigger value="logs">Logs of the trace</TabsTrigger>
              </TabsList>
              <TabsContent value="attributes">
                <Attributes span={span} />
              </TabsContent>
              <TabsContent value="logs">
                <TraceLogs traceId={traceId} at={start} traceStream={stream} />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </>
  )
}

function ServiceName({ name, color }: { name: string; color?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="size-2 shrink-0 rounded-[2px]" style={{ background: color }} />
      {name || "no service"}
    </span>
  )
}

/** Shown above the list already. */
const ABOVE = new Set(["offset_ms", "duration_ms", "name", "service", "trace_id"])

function Attributes({ span }: { span: Span }) {
  return (
    <dl className="divide-y rounded-md border text-sm">
      {Object.entries(span).filter(([k]) => !ABOVE.has(k)).map(([k, v]) => (
        <div key={k} className="grid grid-cols-2 gap-3 px-3 py-2">
          <dt className="break-words text-muted-foreground">{k}</dt>
          <dd className="max-h-48 overflow-y-auto font-mono text-xs leading-5 break-all whitespace-pre-wrap">{pretty(k, String(v))}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Streams that are asked for lines of a trace, at most. */
const STREAMS = 20
const LINES = 100

type Line = { stream: string; row: Row }

/** The lines of every other stream that carry this trace id, from an hour around the start of the trace. */
function TraceLogs({ traceId, at, traceStream }: { traceId: string; at: string; traceStream: string }) {
  const logs = useLoad(async (signal) => {
    const { streams } = await api<{ streams: Stream[] }>("GET", "/api/v1/streams", undefined, signal)
    const names = streams.map((s) => s.name).filter((n) => n !== traceStream).sort()
    const answers = await Promise.all(
      names.slice(0, STREAMS).map(async (stream) => {
        const body = { stream, ...around(at), filters: [{ field: "trace_id", op: "eq", value: traceId }], limit: LINES, order: "asc" }
        const answer = await api<RowsAnswer>("POST", "/api/v1/query", body, signal)
        return { stream, answer }
      }),
    )
    const lines: Line[] = answers.flatMap(({ stream, answer }) => answer.rows.map((row) => ({ stream, row })))
    lines.sort((a, b) => a.row.time.localeCompare(b.row.time))
    return { lines, cut: names.length > STREAMS || answers.some(({ answer }) => answer.more || answer.partial) }
  }, [traceId, at, traceStream])

  if (logs.error && !logs.data) return <Failed title="The logs cannot be read" error={logs.error} retry={logs.reload} />
  if (!logs.data) return <Skeleton className="h-32 w-full" />
  const { lines, cut } = logs.data
  if (lines.length === 0) {
    return <p className="text-sm text-muted-foreground">No log line within an hour of the trace has its trace_id.</p>
  }
  return (
    <div className="flex flex-col gap-4">
      {cut && <p className="text-sm text-muted-foreground">These are not all of the lines. Open a stream in Logs for more.</p>}
      <ul className="flex max-h-[60vh] flex-col divide-y overflow-y-auto rounded-md border">
        {lines.map(({ stream, row }, i) => (
          <li key={i} className="flex flex-col gap-1.5 p-3">
            <div className="flex items-center justify-between gap-2">
              <LevelBadge level={String(row.level ?? "")} />
              <span className="truncate font-mono text-xs text-muted-foreground">{stream} {clock(row.time)}</span>
            </div>
            <p className="text-sm break-words">{row.message ?? JSON.stringify(row)}</p>
          </li>
        ))}
      </ul>
      {[...new Set(lines.map((l) => l.stream))].map((stream) => (
        <Button key={stream} asChild variant="outline">
          <Link to="/logs" search={{ stream, q: term("trace_id", traceId), range: rangeSince(at, Date.now()) }}>
            <ScrollTextIcon />Open {stream} in Logs
          </Link>
        </Button>
      ))}
    </div>
  )
}
