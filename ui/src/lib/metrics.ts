/** What the metrics page asks the server, and how it lays out what comes back. */
import type { Row } from "@/lib/api"
import { intervalMs, type Range } from "@/lib/query"
import { size } from "@/lib/format"
import { ms } from "@/lib/traces"

/** Where OTLP metrics go without a header. */
export const METRIC_STREAM = "metrics"

export type Metric = {
  name: string
  type: "gauge" | "sum" | "histogram" | "exponential_histogram" | "summary"
  unit?: string
  description?: string
  temporality?: "delta" | "cumulative"
  services: string[]
}

export type Agg = "avg" | "min" | "max" | "sum" | "count" | "increase" | "rate" | "p50" | "p95" | "p99"
export type Point = { time: string; value: number }
export type Line = { by: Record<string, string | null>; points: Point[] }
export type MetricAnswer = {
  unit?: string
  agg?: Agg
  intervalSeconds: number
  series: Line[]
  more: boolean
  partial: boolean
  scannedRows: number
  tookMs: number
}

/** Exporters send about once a minute, so that shorter intervals would be empty or give a rate twice as high. */
export const INTERVALS: Record<Range, string> = { "15m": "1m", "1h": "1m", "6h": "5m", "24h": "30m", "7d": "3h", "30d": "12h" }

/**
 * The aggregations that fit a metric, the first one the one to show at first. A sum is a counter when it is a delta or only
 * grows; `monotonic` is not in the list of metrics and comes from one of its points.
 */
export function aggsOf(metric: Metric, monotonic: boolean): Agg[] {
  switch (metric.type) {
    case "histogram":
    case "exponential_histogram": {
      const all: Agg[] = ["p95", "p50", "p99", "avg", "count", "rate", "sum"]
      // The extremes of a cumulative histogram are those since it started, so the server gives them for delta only.
      return metric.temporality === "delta" ? [...all, "min", "max"] : all
    }
    case "summary":
      return ["avg", "p50", "p95", "p99", "count", "rate", "sum"]
    case "sum":
      if (metric.temporality === "delta" || monotonic) return ["rate", "increase"]
      return ["sum", "avg", "min", "max", "count", "p50", "p95", "p99"]
    default:
      return ["avg", "min", "max", "sum", "count", "p50", "p95", "p99"]
  }
}

/** Whether the number of an interval grows with its length, so that an interval that is not over yet would look like a drop. */
export const needsWholeInterval = (agg: Agg | undefined) => agg === undefined || ["rate", "increase", "count", "sum"].includes(agg)

/** The range of a query, begun at the start of an interval; with `whole` it also ends where the last finished one does. */
export function span(now: number, length: number, interval: string, whole: boolean): { from: number; to: number } {
  const width = intervalMs(interval)
  const floor = (ts: number) => Math.floor(ts / width) * width
  return { from: floor(now - length), to: whole ? floor(now) : now }
}

/** One row for each interval of the range and one member for each line. The server leaves the empty intervals out. */
export function chartData(lines: Line[], from: number, to: number, seconds: number): Record<string, number | null>[] {
  const width = seconds * 1000
  const known = lines.map((l) => new Map(l.points.map((p) => [Date.parse(p.time), p.value])))
  const out: Record<string, number | null>[] = []
  for (let ts = Math.floor(from / width) * width; ts < to; ts += width) {
    out.push({ ts, ...Object.fromEntries(known.map((k, i) => [`s${i}`, k.get(ts) ?? null])) })
  }
  return out
}

/** The name of a line: the values it was grouped by. */
export function lineName(by: Line["by"]): string {
  const values = Object.entries(by).map(([field, value]) => value ?? `no ${field}`)
  return values.join(", ") || "all"
}

export function stats(points: Point[]): { min: number; avg: number; max: number; last: number } | undefined {
  if (!points.length) return undefined
  const values = points.map((p) => p.value)
  return {
    min: values.reduce((a, b) => Math.min(a, b)),
    avg: values.reduce((a, b) => a + b, 0) / values.length,
    max: values.reduce((a, b) => Math.max(a, b)),
    last: values[values.length - 1],
  }
}

const SHORT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 })
const short = (v: number) => (v !== 0 && Math.abs(v) < 0.01 ? v.toPrecision(2) : SHORT.format(v))

/** A value with the UCUM unit of its metric, as far as the aggregation keeps that unit. */
export function withUnit(value: number, unit: string | undefined, agg: Agg | undefined, type: Metric["type"]): string {
  const counts = type === "histogram" || type === "exponential_histogram" || type === "summary"
  // How many values there were, or how many a second: the unit is that of the values themselves.
  if (agg === "count") return short(value)
  if (agg === "rate" && counts) return `${short(value)}/s`
  // `{request}` and `1` only say that it is a number.
  const u = !unit || unit === "1" || unit.startsWith("{") ? "" : unit
  let text: string
  if ((u === "ms" || u === "s") && value >= 0) text = ms(u === "s" ? value * 1000 : value)
  else if (u === "By" && Math.abs(value) >= 1) text = size(Math.round(value))
  else if (u === "By") text = `${short(value)} B`
  else text = u ? `${short(value)} ${u}` : short(value)
  return agg === "rate" ? `${text}/s` : text
}

/** The members of a point that the server gave a meaning; all others are attributes. */
const OWN = new Set([
  "time", "metric", "type", "unit", "description", "temporality", "monotonic", "series", "start_ns", "value", "count", "sum",
  "min", "max", "buckets", "quantiles", "exemplars",
])

/** The fields that points of a metric can be grouped by: those that some of them have, `service` first. */
export function groupFields(rows: Row[]): string[] {
  const names = new Set(rows.flatMap((r) => Object.keys(r)).filter((k) => !OWN.has(k)))
  return [...names].sort((a, b) => Number(b === "service") - Number(a === "service") || a.localeCompare(b))
}
