/** What the trace pages ask the server, and how they lay out what comes back. */
import type { Filter, Row } from "@/lib/api"
import { filtersOf, intervalMs, RANGES, type Range } from "@/lib/query"

/** Where OTLP spans go without a header. */
const TRACE_STREAM = "traces"

/**
 * The stream that most likely has the spans. A sender may name its streams, such as `shop-logs` and `shop-traces`: the one
 * named like the log stream wins, then `traces`, then any name that ends in it. Without such a name the answer is undefined.
 */
export function traceStreamOf(names: string[], logStream?: string): string | undefined {
  const sibling = logStream?.replace(/logs$/, TRACE_STREAM)
  if (sibling !== logStream && sibling && names.includes(sibling)) return sibling
  if (names.includes(TRACE_STREAM)) return TRACE_STREAM
  return [...names].sort().find((n) => n.endsWith(TRACE_STREAM))
}

/** A trace id is 32 hex digits. */
export const isTraceId = (text: string) => /^[0-9a-f]{32}$/i.test(text.trim())

/** Words are a part of the name of the root span; `field:value` must match one span of the trace. */
export function traceSearch(text: string): { name?: string; filters: Filter[] } {
  const words: string[] = []
  const filters: Filter[] = []
  for (const f of filtersOf(text, [])) {
    if (f.field === "message") words.push(String(f.value))
    else filters.push(f)
  }
  return { name: words.join(" ") || undefined, filters }
}

export function ms(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(2)} s`
  if (v >= 10 || v === 0) return `${Math.round(v)} ms`
  return `${v.toFixed(v < 0.1 ? 2 : 1)} ms`
}

export type Bucket = { time: string; count: number; errors: number; p50Ms: number; p95Ms: number }

/** One point for each interval of the range. The server leaves the empty ones out; they have no latency. */
export function latency(buckets: Bucket[], from: number, to: number, interval: string) {
  const width = intervalMs(interval)
  const known = new Map(buckets.map((b) => [Date.parse(b.time), b]))
  const out: { ts: number; p50: number | null; p95: number | null }[] = []
  for (let ts = Math.floor(from / width) * width; ts < to; ts += width) {
    const b = known.get(ts)
    out.push({ ts, p50: b?.p50Ms ?? null, p95: b?.p95Ms ?? null })
  }
  return out
}

/** A span as `GET /api/v1/traces/<id>` gives it: these members and the attributes of the span. */
export type Span = Row & {
  offset_ms: number
  span_id: string
  parent_span_id?: string
  name?: string
  service?: string
  duration_ms?: number
  status?: string
  status_message?: string
}

export type Node = { span: Span; depth: number; children: number }

/**
 * The spans in the order a waterfall shows them: each one in front of its children, and children by their start. A span
 * whose parent is not there stands at the top, and so does one of spans that name each other as parents.
 */
export function tree(spans: Span[]): Node[] {
  const ids = new Set(spans.map((s) => s.span_id))
  const children = new Map<string, Span[]>()
  const roots: Span[] = []
  // The server sends the oldest first, so that every list here is in the order of the start.
  for (const s of spans) {
    const parent = s.parent_span_id
    if (parent && parent !== s.span_id && ids.has(parent)) {
      const list = children.get(parent)
      if (list) list.push(s)
      else children.set(parent, [s])
    } else roots.push(s)
  }
  const out: Node[] = []
  const seen = new Set<Span>()
  const add = (top: Span) => {
    // A stack and no recursion: a chain of thousands of spans must not overflow.
    const stack: [Span, number][] = [[top, 0]]
    while (stack.length) {
      const [span, depth] = stack.pop()!
      if (seen.has(span)) continue
      seen.add(span)
      const mine = children.get(span.span_id) ?? []
      out.push({ span, depth, children: mine.length })
      for (let i = mine.length - 1; i >= 0; i--) stack.push([mine[i], depth + 1])
    }
  }
  roots.forEach(add)
  for (const s of spans) if (!seen.has(s)) add(s)
  return out
}

/** The nodes without those under a closed one. */
export function visible(nodes: Node[], closed: ReadonlySet<string>): Node[] {
  let under = Infinity
  return nodes.filter((n) => {
    if (n.depth > under) return false
    under = closed.has(n.span.span_id) ? n.depth : Infinity
    return true
  })
}

/** The failure that most likely caused the others: the first one that no span below it has failed in. */
export function cause(nodes: Node[]): Span | undefined {
  const failed = (n: Node) => n.span.status === "error"
  return nodes.find((n, i) => {
    if (!failed(n)) return false
    for (let j = i + 1; j < nodes.length && nodes[j].depth > n.depth; j++) if (failed(nodes[j])) return false
    return true
  })?.span
}

/** From the start of the first span to the end of the last one. */
export const totalMs = (spans: Span[]) => spans.reduce((m, s) => Math.max(m, s.offset_ms + (s.duration_ms ?? 0)), 0)

/** One color for each service, the same one as long as the services of the trace are the same. */
export function serviceColors(spans: Span[]): Map<string, string> {
  const names = [...new Set(spans.map((s) => String(s.service ?? "")))].sort()
  return new Map(names.map((n, i) => [n, `var(--chart-${(i % 5) + 1})`]))
}

/** `events` and `links` are JSON text; laid out to be read. */
export function pretty(field: string, value: string): string {
  if (field !== "events" && field !== "links") return value
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

/** An hour around a moment, to make a search for a trace or its logs short. */
export function around(iso: string): { from: string; to: string } {
  const at = Date.parse(iso)
  return { from: new Date(at - 3_600_000).toISOString(), to: new Date(at + 3_600_000).toISOString() }
}

/** The shortest range of the logs page that reaches back to this moment. */
export function rangeSince(iso: string, now: number): Range {
  const age = now - Date.parse(iso)
  const keys = Object.keys(RANGES) as Range[]
  return keys.find((k) => RANGES[k].ms > age) ?? keys[keys.length - 1]
}
