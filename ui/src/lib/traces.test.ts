import { expect, test } from "bun:test"

import { cause, isTraceId, latency, ms, rangeSince, serviceColors, totalMs, traceSearch, traceStreamOf, tree, visible, type Span } from "./traces"

const span = (id: string, parent: string | undefined, offset = 0, duration = 1, service = "api"): Span => ({
  time: "2026-01-01T10:00:00.000Z", span_id: id, ...(parent ? { parent_span_id: parent } : {}), offset_ms: offset, duration_ms: duration, service,
})
const shape = (spans: Span[]) => tree(spans).map((n) => `${n.depth}:${n.span.span_id}`)

test("the spans are in the stream named like the one of the log line", () => {
  const names = ["api-logs", "shop-logs", "shop-traces"]
  expect(traceStreamOf(names, "shop-logs")).toBe("shop-traces")
  expect(traceStreamOf([...names, "traces"], "shop-logs")).toBe("shop-traces")
  expect(traceStreamOf([...names, "traces"], "api-logs")).toBe("traces")
  expect(traceStreamOf([...names, "traces"])).toBe("traces")
  expect(traceStreamOf(["logs", "traces"], "logs")).toBe("traces")
  expect(traceStreamOf(names)).toBe("shop-traces")
  expect(traceStreamOf(["shop-logs"], "shop-logs")).toBeUndefined()
})

test("words are the name, fields are filters on spans", () => {
  expect(traceSearch('POST /pay service:api')).toEqual({ name: "POST /pay", filters: [{ field: "service", op: "contains", value: "api" }] })
  expect(traceSearch("")).toEqual({ name: undefined, filters: [] })
  expect(isTraceId(" 5B8EFFF798038103D269B633813FC60C ")).toBe(true)
  expect(isTraceId("5b8e")).toBe(false)
})

test("children follow their parent in the order of their start", () => {
  const spans = [span("a", undefined), span("b", "a", 1), span("c", "a", 2), span("d", "b", 3)]
  expect(shape(spans)).toEqual(["0:a", "1:b", "2:d", "1:c"])
  expect(visible(tree(spans), new Set(["b"])).map((n) => n.span.span_id)).toEqual(["a", "b", "c"])
  expect(visible(tree(spans), new Set(["a"])).map((n) => n.span.span_id)).toEqual(["a"])
})

test("no span is lost", () => {
  expect(shape([span("b", "gone"), span("c", "b")])).toEqual(["0:b", "1:c"])
  expect(shape([span("a", "b"), span("b", "a"), span("s", "s")])).toEqual(["0:s", "0:a", "1:b"])
  const chain = Array.from({ length: 20_000 }, (_, i) => span(String(i), i ? String(i - 1) : undefined))
  expect(tree(chain)).toHaveLength(20_000)
})

test("the deepest first failure is the cause", () => {
  const failed = (s: Span): Span => ({ ...s, status: "error" })
  const spans = [failed(span("a", undefined)), failed(span("b", "a", 1)), failed(span("c", "b", 2)), failed(span("d", "a", 3))]
  expect(cause(tree(spans))?.span_id).toBe("c")
  expect(cause(tree([span("a", undefined)]))).toBeUndefined()
})

test("length, colors and times", () => {
  const spans = [span("a", undefined, 0, 40, "web"), span("b", "a", 30, 20, "api")]
  expect(totalMs(spans)).toBe(50)
  expect([...serviceColors(spans)]).toEqual([["api", "var(--chart-1)"], ["web", "var(--chart-2)"]])
  expect([ms(0), ms(0.04), ms(2.25), ms(412.5), ms(1500)]).toEqual(["0 ms", "0.04 ms", "2.3 ms", "413 ms", "1.50 s"])
  const now = Date.parse("2026-01-01T12:00:00Z")
  expect(rangeSince("2026-01-01T11:50:00Z", now)).toBe("15m")
  expect(rangeSince("2026-01-01T10:00:00Z", now)).toBe("6h")
  expect(rangeSince("2025-01-01T00:00:00Z", now)).toBe("30d")
})

test("intervals without traces have no latency", () => {
  const from = Date.parse("2026-01-01T10:00:00Z")
  const points = latency([{ time: "2026-01-01T10:01:00.000Z", count: 2, errors: 0, p50Ms: 5, p95Ms: 9 }], from, from + 180_000, "1m")
  expect(points.map((p) => p.p95)).toEqual([null, 9, null])
})
