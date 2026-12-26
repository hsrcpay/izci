import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import {
  ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig,
} from "@/components/ui/chart"
import { dateTime } from "@/lib/format"
import { chartData, lineName, withUnit, type MetricAnswer, type Metric } from "@/lib/metrics"
import { cn } from "@/lib/utils"

/** At most as many lines as there are colors. */
export const LINES = 5
export const color = (i: number) => `var(--chart-${(i % LINES) + 1})`

/** The values of a metric over time, one line for each group. */
export function MetricChart({ answer, type, from, to, legend = true, className }: {
  answer: MetricAnswer
  type: Metric["type"]
  from: number
  to: number
  legend?: boolean
  className?: string
}) {
  const long = to - from > 86_400_000
  const at = (ts: number) => new Date(ts).toISOString()
  const format = (v: number) => withUnit(v, answer.unit, answer.agg, type)
  const config: ChartConfig = Object.fromEntries(answer.series.map((s, i) => [`s${i}`, { label: lineName(s.by), color: color(i) }]))
  return (
    <ChartContainer config={config} className={cn("aspect-auto w-full", className)}>
      <LineChart accessibilityLayer data={chartData(answer.series, from, to, answer.intervalSeconds)} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="ts"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={40}
          tickFormatter={(v: number) => (long ? at(v).slice(5, 10) : at(v).slice(11, 16))}
        />
        <YAxis width={68} tickLine={false} axisLine={false} tickCount={4} tickFormatter={format} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(_, p) => `${dateTime(at(p[0]?.payload?.ts ?? 0))} UTC`}
              formatter={(value, key) => (
                <div className="flex w-full items-center gap-2">
                  <span className="h-0.5 w-3 shrink-0" style={{ background: config[String(key)]?.color }} />
                  <span className="max-w-48 truncate text-muted-foreground">{config[String(key)]?.label}</span>
                  <span className="ml-auto pl-3 font-mono font-medium tabular-nums">{format(Number(value))}</span>
                </div>
              )}
            />
          }
        />
        {legend && answer.series.length > 1 && <ChartLegend itemSorter={null} content={<ChartLegendContent className="flex-wrap gap-y-1" />} />}
        {/* An interval between two empty ones has no line to it, only its dot. */}
        {answer.series.map((_, i) => (
          <Line key={i} isAnimationActive={false} dataKey={`s${i}`} stroke={color(i)} strokeWidth={2} dot={{ r: 1.5 }} />
        ))}
      </LineChart>
    </ChartContainer>
  )
}
