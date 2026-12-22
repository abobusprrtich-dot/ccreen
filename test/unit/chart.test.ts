import assert from "node:assert/strict"
import test from "node:test"
import { amount, chartTable, readChart, ticks } from "../../src/shared/chart.ts"

test("a chart is read with care", () => {
  assert.equal(readChart("not json"), null)
  assert.equal(readChart({ type: "line", series: [] }), null)
  const spec = readChart({ type: "unknown", title: "T", labels: [1, "b", "c"], series: [{ name: "S", values: ["1.5", 2] }] })!
  assert.deepEqual([spec.type, spec.labels, spec.series[0].values], ["column", ["1", "b", "c"], [1.5, 2, null]])
  assert.equal(readChart({ type: "scatter", series: [{ name: "S", points: [{ x: 1, y: 2 }, { x: "?", y: 1 }] }] })!.series[0].points.length, 1)
})
test("axis values are round and cover the data", () => {
  assert.deepEqual(ticks(0, 97), [0, 25, 50, 75, 100])
  assert.deepEqual(ticks(0, 0), [0, 0.25, 0.5, 0.75, 1])
  assert.deepEqual([ticks(0, 1, 5, true), ticks(0, 3, 5, true)], [[0, 1], [0, 1, 2, 3]])
  for (const [low, high] of [[-13, 42], [0.001, 0.0047], [1200, 98000], [5, 5]]) { const t = ticks(low, high); assert.ok(t[0] <= low && t.at(-1)! >= high && t.length <= 8, `${low}..${high}: ${t}`) }
})
test("values carry their unit", () => {
  assert.deepEqual([amount(1200, "$"), amount(-5, "$"), amount(35, "%"), amount(12, "ms"), amount(2_500_000, "", true)], ["$1,200", "−$5", "35%", "12 ms", "2.5M"])
})
test("every chart can be read as a table", () => {
  assert.deepEqual(chartTable(readChart({ type: "line", labels: ["a", "b"], unit: "%", series: [{ name: "S", values: [1, null] }] })!), [["", "S"], ["a", "1%"], ["b", ""]])
})
