import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import {
  ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig,
} from "@/components/ui/chart"
import type { Group } from "@/lib/api"
import { dateTime } from "@/lib/format"
import { intervalMs } from "@/lib/query"

const levels = {
  info: { label: "info, debug, other", color: "color-mix(in oklch, var(--muted-foreground) 45%, var(--card))" },
  warn: { label: "warn", color: "var(--chart-4)" },
  error: { label: "error", color: "var(--destructive)" },
} satisfies ChartConfig

type Bucket = { ts: number; info: number; warn: number; error: number }

/** One bar for each interval of the range, also the empty ones. The server leaves those out. */
function buckets(groups: Group[], from: number, to: number, interval: string): Bucket[] {
  const width = intervalMs(interval)
  const all = new Map<number, Bucket>()
  for (let ts = Math.floor(from / width) * width; ts < to; ts += width) all.set(ts, { ts, info: 0, warn: 0, error: 0 })
  for (const g of groups) {
    const bucket = all.get(Date.parse(g.time!))
    if (!bucket) continue
    const level = g.by?.level
    bucket[level === "error" || level === "fatal" ? "error" : level === "warn" ? "warn" : "info"] += g.count
  }
  return [...all.values()]
}

/** Log volume, stacked by level. */
export function LogVolume({ groups, from, to, interval }: { groups: Group[]; from: number; to: number; interval: string }) {
  const long = to - from > 86_400_000
  const at = (ts: number) => new Date(ts).toISOString()
  return (
    <ChartContainer config={levels} className="aspect-auto h-36 w-full">
      <BarChart accessibilityLayer data={buckets(groups, from, to, interval)} margin={{ left: 0, right: 0, top: 4 }} barCategoryGap={1}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="ts"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={40}
          tickFormatter={(v: number) => (long ? at(v).slice(5, 10) : at(v).slice(11, 16))}
        />
        <YAxis width={40} tickLine={false} axisLine={false} allowDecimals={false} tickCount={4} />
        <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => `${dateTime(at(p[0]?.payload?.ts ?? 0))} UTC`} />} />
        <ChartLegend itemSorter={null} content={<ChartLegendContent className="flex-wrap gap-y-1 whitespace-nowrap" />} />
        <Bar isAnimationActive={false} dataKey="info" stackId="a" fill="var(--color-info)" />
        <Bar isAnimationActive={false} dataKey="warn" stackId="a" fill="var(--color-warn)" />
        <Bar isAnimationActive={false} dataKey="error" stackId="a" fill="var(--color-error)" radius={[2, 2, 0, 0]} />
      </BarChart>
    </ChartContainer>
  )
}
