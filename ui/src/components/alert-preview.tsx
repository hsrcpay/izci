import * as React from "react"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Skeleton } from "@/components/ui/skeleton"
import { amount, duration, firings, preview, previewRange, type RuleBody } from "@/lib/alerts"
import { dateTime } from "@/lib/format"
import { useLoad } from "@/lib/use-load"

const config: ChartConfig = { value: { label: "Value", color: "var(--chart-1)" } }

/** The last hours as the rule would have seen them, window by window, with its threshold. */
export function AlertPreview({ rule }: { rule: RuleBody }) {
  // Only what changes the numbers asks the server again, and only once typing rests.
  const key = JSON.stringify([rule.source, rule.stream, rule.filters, rule.measure, rule.field, rule.metric, rule.windowSeconds])
  const [asked, setAsked] = React.useState(key)
  React.useEffect(() => {
    const t = setTimeout(() => setAsked(key), 400)
    return () => clearTimeout(t)
  }, [key])
  const data = useLoad((signal) => preview(rule, Date.now(), signal), [asked])

  if (data.error && !data.loading) return <p className="text-sm text-muted-foreground">{data.error}</p>
  if (!data.data) return <Skeleton className="h-40 w-full" />
  const needsLimit = rule.op !== "no_data"
  const times = firings(rule, data.data)
  const { from, to } = previewRange(rule.windowSeconds, Date.now())
  const at = (ts: number) => new Date(ts).toISOString()
  return (
    <div className="flex flex-col gap-2">
      <ChartContainer config={config} className="aspect-auto h-40 w-full">
        <LineChart accessibilityLayer data={data.data} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="time" tickLine={false} axisLine={false} tickMargin={8} minTickGap={40} tickFormatter={(v: number) => at(v).slice(11, 16)} />
          <YAxis
            width={60}
            tickLine={false}
            axisLine={false}
            tickCount={4}
            domain={[0, (max: number) => Math.max(max, needsLimit && Number.isFinite(rule.threshold) ? rule.threshold * 1.1 : 0) || 1]}
            tickFormatter={(v: number) => amount(v, rule)}
          />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => `${dateTime(at(p[0]?.payload?.time ?? 0))} UTC`} />} />
          {needsLimit && Number.isFinite(rule.threshold) && <ReferenceLine y={rule.threshold} stroke="var(--destructive)" strokeDasharray="4 4" />}
          <Line isAnimationActive={false} dataKey="value" stroke="var(--color-value)" strokeWidth={2} dot={false} />
        </LineChart>
      </ChartContainer>
      <p className="text-sm text-muted-foreground">
        {times === 0 ? "It would not have fired" : `It would have fired about ${times === 1 ? "once" : `${times} times`}`} in the last {duration((to - from) / 1000)}.
      </p>
    </div>
  )
}
