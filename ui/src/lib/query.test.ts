import { expect, test } from "bun:test"

import { filtersOf, intervalMs, term } from "./query"

test("words and fields become filters", () => {
  expect(filtersOf('payment code:timeout service:"api server" "not found"', ["error"])).toEqual([
    { field: "message", op: "contains", value: "payment" },
    { field: "code", op: "contains", value: "timeout" },
    { field: "service", op: "contains", value: "api server" },
    { field: "message", op: "contains", value: "not found" },
    { field: "level", op: "eq", value: ["error"] },
  ])
  expect(filtersOf('  code: ""', [])).toEqual([{ field: "message", op: "contains", value: "code:" }])
})

test("a picked value is read back", () => {
  expect(filtersOf(term("path", "/a b"), [])).toEqual([{ field: "path", op: "contains", value: "/a b" }])
})

test("intervals", () => {
  expect([intervalMs("30s"), intervalMs("3h")]).toEqual([30_000, 10_800_000])
})
