import { expect, test } from "bun:test"

import type { Row } from "@/lib/api"
import { aggsOf, chartData, groupFields, lineName, span, stats, withUnit, type Metric } from "@/lib/metrics"

const metric = (type: Metric["type"], temporality?: Metric["temporality"]): Metric => ({ name: "m", type, temporality, services: [] })

test("the aggregations that fit a metric", () => {
  expect(aggsOf(metric("sum", "cumulative"), true)).toEqual(["rate", "increase"])
  expect(aggsOf(metric("sum", "delta"), false)).toEqual(["rate", "increase"])
  expect(aggsOf(metric("sum", "cumulative"), false)[0]).toBe("sum")
  expect(aggsOf(metric("gauge"), false)).not.toContain("rate")
  expect(aggsOf(metric("histogram", "cumulative"), false)).not.toContain("max")
  expect(aggsOf(metric("histogram", "delta"), false)).toContain("max")
})

test("a range begins with an interval, and ends with one when it must", () => {
  const now = Date.parse("2026-12-26T10:07:30Z")
  const at = (s: { from: number; to: number }) => [new Date(s.from).toISOString(), new Date(s.to).toISOString()]
  expect(at(span(now, 3_600_000, "5m", false))).toEqual(["2026-12-26T09:05:00.000Z", "2026-12-26T10:07:30.000Z"])
  expect(at(span(now, 3_600_000, "5m", true))).toEqual(["2026-12-26T09:05:00.000Z", "2026-12-26T10:05:00.000Z"])
})

test("every interval has a row, and a line without a point there nothing", () => {
  const from = Date.parse("2026-12-26T10:00:00Z")
  const lines = [
    { by: {}, points: [{ time: "2026-12-26T10:00:00.000Z", value: 1 }, { time: "2026-12-26T10:02:00.000Z", value: 3 }] },
    { by: {}, points: [{ time: "2026-12-26T10:01:00.000Z", value: 0 }] },
  ]
  expect(chartData(lines, from, from + 180_000, 60)).toEqual([
    { ts: from, s0: 1, s1: null },
    { ts: from + 60_000, s0: null, s1: 0 },
    { ts: from + 120_000, s0: 3, s1: null },
  ])
})

test("lines and their numbers", () => {
  expect(lineName({})).toBe("all")
  expect(lineName({ service: "api", host: null })).toBe("api, no host")
  expect(stats([])).toBeUndefined()
  expect(stats([{ time: "", value: 2 }, { time: "", value: 6 }, { time: "", value: 4 }])).toEqual({ min: 2, avg: 4, max: 6, last: 4 })
})

test("values with their unit", () => {
  expect(withUnit(1500, "ms", "p95", "histogram")).toBe("1.50 s")
  expect(withUnit(0.25, "s", "avg", "histogram")).toBe("250 ms")
  expect(withUnit(2048, "By", "rate", "sum")).toBe("2.0 KB/s")
  expect(withUnit(12.5, "{request}", "rate", "sum")).toBe("12.5/s")
  expect(withUnit(3, "ms", "rate", "histogram")).toBe("3/s")
  expect(withUnit(40, "ms", "count", "histogram")).toBe("40")
  expect(withUnit(1_200_000, "1", "increase", "sum")).toBe("1.2M")
  expect(withUnit(0.0012, undefined, "avg", "gauge")).toBe("0.0012")
  expect(withUnit(-5, "Cel", "avg", "gauge")).toBe("-5 Cel")
})

test("the fields to group by are the attributes", () => {
  const rows: Row[] = [
    { time: "t", metric: "m", type: "gauge", series: "a", value: 1, route: "/pay" },
    { time: "t", metric: "m", type: "gauge", series: "b", value: 2, service: "api", "resource.host.name": "a" },
  ]
  expect(groupFields(rows)).toEqual(["service", "resource.host.name", "route"])
})
