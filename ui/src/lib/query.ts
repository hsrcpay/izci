/** What the logs page asks the server, from what is typed and picked there. */
import type { Filter } from "@/lib/api"

export const RANGES = {
  "15m": { label: "Last 15 minutes", ms: 15 * 60_000, interval: "30s" },
  "1h": { label: "Last hour", ms: 3_600_000, interval: "1m" },
  "6h": { label: "Last 6 hours", ms: 6 * 3_600_000, interval: "5m" },
  "24h": { label: "Last 24 hours", ms: 24 * 3_600_000, interval: "30m" },
  "7d": { label: "Last 7 days", ms: 7 * 24 * 3_600_000, interval: "3h" },
  "30d": { label: "Last 30 days", ms: 30 * 24 * 3_600_000, interval: "12h" },
} as const
export type Range = keyof typeof RANGES

export const LEVELS = ["error", "warn", "info", "debug"] as const

/** The length of an interval such as `30s` or `3h` in milliseconds. */
export function intervalMs(interval: string): number {
  const unit = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[interval.slice(-1) as "s" | "m" | "h" | "d"]
  return Number(interval.slice(0, -1)) * unit
}

/** Words match the message, `field:value` matches a field. Quotes keep spaces together. */
export function filtersOf(text: string, levels: readonly string[]): Filter[] {
  const filters: Filter[] = []
  for (const m of text.matchAll(/([\w.@-]+):("[^"]*"?|\S+)|"([^"]*)"?|(\S+)/g)) {
    if (m[1]) {
      const value = m[2].replaceAll('"', "")
      if (value) filters.push({ field: m[1], op: "contains", value })
    } else {
      const value = m[3] ?? m[4]
      if (value) filters.push({ field: "message", op: "contains", value })
    }
  }
  if (levels.length) filters.push({ field: "level", op: "eq", value: [...levels] })
  return filters
}

/** `field:value` as `filtersOf` reads it back. */
export function term(field: string, value: string): string {
  const plain = value.replaceAll('"', "")
  return `${field}:${/\s/.test(plain) ? `"${plain}"` : plain}`
}
