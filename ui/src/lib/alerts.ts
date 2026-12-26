/** Rules, channels and incidents as the server gives them, and what the pages work out from them. docs/api.md describes them. */
import { api, type Filter } from "@/lib/api"

export type Source = "logs" | "traces" | "metrics"
export type Op = "above" | "below" | "no_data"
export type State = "normal" | "pending" | "firing" | "resolved" | "error" | "paused"

export type RuleBody = {
  name: string
  source: Source
  stream: string
  filters: Filter[]
  measure: string
  field: string
  metric: string
  op: Op
  threshold: number
  windowSeconds: number
  forSeconds: number
  severity: "warning" | "critical"
  channels: string[]
  enabled: boolean
}

export type Rule = RuleBody & {
  id: string
  state: State
  since: string
  error: string
  value?: number
  checkedAt: string
}

export type Channel = { id: string; name: string; kind: "webhook" | "slack"; url: string }

export type Incident = {
  id: string
  rule: string
  name: string
  severity: "warning" | "critical"
  startedAt: string
  endedAt: string
  value: number
  peak: number
  notifyError: string
}

export const MEASURES: Record<"logs" | "traces", [string, string][]> = {
  logs: [["count", "Number of records"], ["sum", "Sum of a field"], ["avg", "Average of a field"], ["min", "Smallest of a field"], ["max", "Largest of a field"]],
  traces: [["count", "Number of traces"], ["error_count", "Failed traces"], ["error_rate", "Share of failed traces"], ["p50", "Duration p50"], ["p95", "Duration p95"], ["p99", "Duration p99"]],
}

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 })

/** A number of a rule, with the unit that its measure has. */
export function amount(value: number, rule: Pick<RuleBody, "source" | "measure">): string {
  if (rule.source === "traces" && rule.measure === "error_rate") return `${NUMBER.format(value)}%`
  if (rule.source === "traces" && rule.measure.startsWith("p")) return `${NUMBER.format(value)} ms`
  return NUMBER.format(value)
}

export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`
  if (seconds < 86_400) return `${NUMBER.format(Math.round(seconds / 360) / 10)} h`
  return `${NUMBER.format(Math.round(seconds / 8640) / 10)} d`
}

/** What is measured, in words. */
export function subject(rule: Pick<RuleBody, "source" | "measure" | "field" | "metric">): string {
  if (rule.source === "metrics") return rule.measure ? `${rule.measure} of ${rule.metric}` : rule.metric
  const label = MEASURES[rule.source].find(([m]) => m === rule.measure)?.[1] ?? rule.measure
  return rule.field ? label.replace("a field", rule.field) : label
}

export function condition(rule: RuleBody): string {
  const window = duration(rule.windowSeconds)
  const wait = rule.forSeconds ? `, for ${duration(rule.forSeconds)}` : ""
  if (rule.op === "no_data") return `No data in ${window}${wait}`
  return `${subject(rule)} ${rule.op} ${amount(rule.threshold, rule)} over ${window}${wait}`
}

export type Sample = { time: number; value: number | null; rows: boolean }

/** Whether the condition of a rule holds for one window, as the server decides it. */
export function holds(rule: Pick<RuleBody, "op" | "threshold">, s: Sample): boolean {
  if (rule.op === "no_data") return !s.rows
  if (s.value === null) return false
  return rule.op === "above" ? s.value > rule.threshold : s.value < rule.threshold
}

/** How often a rule would have fired over windows that follow each other. */
export function firings(rule: Pick<RuleBody, "op" | "threshold" | "windowSeconds" | "forSeconds">, samples: Sample[]): number {
  let [count, held, firing] = [0, 0, false]
  for (const s of samples) {
    if (!holds(rule, s)) {
      held = 0
      firing = false
      continue
    }
    if (!firing && held >= rule.forSeconds) {
      count++
      firing = true
    }
    held += rule.windowSeconds
  }
  return count
}

type LogAnswer = { groups: { time: string; count: number; values: (number | null)[] }[] }
type TraceAnswer = { buckets?: { time: string; count: number; errors: number; p50Ms: number; p95Ms: number }[] }
type MetricAnswer = { series: { points: { time: string; value: number }[] }[] }

/** At most this many windows are looked at, to keep the preview quick. */
const MOST = 360

/** The range of a preview: whole windows, six hours of them when the window allows it. */
export function previewRange(windowSeconds: number, now: number): { from: number; to: number } {
  const width = windowSeconds * 1000
  const count = Math.min(MOST, Math.max(24, Math.ceil((6 * 3_600_000) / width)))
  const to = Math.floor(now / width) * width
  return { from: to - count * width, to }
}

/** One sample for each window of the range, from the queries the other pages use. */
export async function preview(rule: RuleBody, now: number, signal?: AbortSignal): Promise<Sample[]> {
  const { from, to } = previewRange(rule.windowSeconds, now)
  const interval = `${rule.windowSeconds}s`
  const body = { stream: rule.stream, from: new Date(from).toISOString(), to: new Date(to).toISOString(), filters: rule.filters, interval }
  const known = new Map<number, Sample>()
  const add = (time: string, value: number | null) => known.set(Date.parse(time), { time: Date.parse(time), value, rows: true })
  let empty: number | null = null
  if (rule.source === "logs") {
    const answer = await api<LogAnswer>("POST", "/api/v1/query", { ...body, aggregates: [{ fn: rule.measure, field: rule.field }] }, signal)
    if (rule.measure === "count") empty = 0
    for (const g of answer.groups) add(g.time, g.values[0])
  } else if (rule.source === "traces") {
    if (rule.measure === "p99") throw new Error("There is no preview for p99.")
    const answer = await api<TraceAnswer>("POST", "/api/v1/traces", { ...body, limit: 1 }, signal)
    if (rule.measure === "count" || rule.measure === "error_count") empty = 0
    for (const b of answer.buckets ?? []) {
      const values: Record<string, number> = { count: b.count, error_count: b.errors, error_rate: (b.errors * 100) / b.count, p50: b.p50Ms, p95: b.p95Ms }
      add(b.time, values[rule.measure])
    }
  } else {
    const answer = await api<MetricAnswer>("POST", "/api/v1/metrics", { ...body, metric: rule.metric, agg: rule.measure || undefined }, signal)
    for (const p of answer.series[0]?.points ?? []) add(p.time, p.value)
  }
  const out: Sample[] = []
  for (let time = from; time < to; time += rule.windowSeconds * 1000) out.push(known.get(time) ?? { time, value: empty, rows: false })
  return out
}
