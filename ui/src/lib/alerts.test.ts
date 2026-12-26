import { describe, expect, test } from "bun:test"

import { condition, firings, previewRange, type RuleBody, type Sample } from "./alerts"

const rule: RuleBody = {
  name: "n", source: "logs", stream: "logs", filters: [], measure: "count", field: "", metric: "", op: "above", threshold: 5,
  windowSeconds: 60, forSeconds: 0, severity: "warning", channels: [], enabled: true,
}
const samples = (...values: (number | null)[]): Sample[] => values.map((value, i) => ({ time: i * 60_000, value, rows: value !== null }))

describe("alerts", () => {
  test("a condition in words", () => {
    expect(condition(rule)).toBe("Number of records above 5 over 1 min")
    expect(condition({ ...rule, measure: "avg", field: "ms", forSeconds: 300 })).toBe("Average of ms above 5 over 1 min, for 5 min")
    expect(condition({ ...rule, source: "traces", measure: "error_rate", op: "below" })).toBe("Share of failed traces below 5% over 1 min")
    expect(condition({ ...rule, op: "no_data", windowSeconds: 7200 })).toBe("No data in 2 h")
  })

  test("how often a rule would have fired", () => {
    expect(firings(rule, samples(1, 9, 9, 1, 9))).toBe(2)
    expect(firings({ ...rule, forSeconds: 60 }, samples(1, 9, 9, 1, 9))).toBe(1)
    expect(firings({ ...rule, op: "no_data" }, samples(1, null, null, 1))).toBe(1)
    expect(firings({ ...rule, op: "below" }, samples(null, null))).toBe(0)
  })

  test("a preview looks at whole windows", () => {
    const day = 86_400_000
    expect(previewRange(300, day + 1)).toEqual({ from: day - 72 * 300_000, to: day })
    expect(previewRange(60, day).from).toBe(day - 360 * 60_000)
    expect(previewRange(3600, day).from).toBe(0)
  })
})
