import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import {
  ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig,
} from "@/components/ui/chart"
import { dateTime } from "@/lib/format"
import { latency, ms, type Bucket } from "@/lib/traces"

const series = {
  p50: { label: "p50", color: "var(--chart-1)" },
  p95: { label: "p95", color: "var(--chart-2)" },
} satisfies ChartConfig

/** How long the traces of each interval took. */
export function Latency({ buckets, from, to, interval }: { buckets: Bucket[]; from: number; to: number; interval: string }) {
  const long = to - from > 86_400_000
  const at = (ts: number) => new Date(ts).toISOString()
  return (
    <ChartContainer config={series} className="aspect-auto h-36 w-full">
      <LineChart accessibilityLayer data={latency(buckets, from, to, interval)} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="ts"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={40}
          tickFormatter={(v: number) => (long ? at(v).slice(5, 10) : at(v).slice(11, 16))}
        />
        <YAxis width={64} tickLine={false} axisLine={false} tickCount={4} tickFormatter={(v: number) => ms(v)} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(_, p) => `${dateTime(at(p[0]?.payload?.ts ?? 0))} UTC`}
              formatter={(value, name) => (
                <div className="flex w-full items-center gap-2">
                  <span className="h-0.5 w-3 shrink-0" style={{ background: series[name as "p50" | "p95"].color }} />
                  <span className="text-muted-foreground">{name}</span>
                  <span className="ml-auto pl-3 font-mono font-medium tabular-nums">{ms(Number(value))}</span>
                </div>
              )}
            />
          }
        />
        <ChartLegend itemSorter={null} content={<ChartLegendContent />} />
        {/* An interval between two empty ones has no line to it, only its dot. */}
        <Line isAnimationActive={false} dataKey="p50" stroke="var(--color-p50)" strokeWidth={2} dot={{ r: 1.5 }} />
        <Line isAnimationActive={false} dataKey="p95" stroke="var(--color-p95)" strokeWidth={2} dot={{ r: 1.5 }} />
      </LineChart>
    </ChartContainer>
  )
}
