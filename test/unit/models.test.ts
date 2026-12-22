import assert from "node:assert/strict"
import test from "node:test"
import { creditsFor, modelMenu } from "../../src/shared/models.ts"

// The answer of Claude Code 2.1.356 on a Pro plan, shortened
const model = (value: string, resolvedModel: string, displayName: string, overflow = false) => ({ value, resolvedModel, displayName, ...(overflow ? { overflow } : {}), supportedEffortLevels: ["low", "high"] })
const list = [
  model("default", "claude-opus-5-5", "Default (recommended)"), model("opus", "claude-opus-5-6", "Opus 5.6"), model("claude-opus-5-5", "claude-opus-5-5", "Opus 5.5"), model("sonnet", "claude-sonnet-5-6", "Sonnet 5.6"), model("claude-sonnet-5-5", "claude-sonnet-5-5", "Sonnet 5.5"),
  model("fable", "claude-fable-5-2", "Fable 5.2"), model("haiku", "claude-haiku-5-5", "Haiku 5.5"), model("claude-fable-5-1", "claude-fable-5-1", "Fable 5.1", true), model("claude-opus-5", "claude-opus-5", "Opus 5", true),
]
const names = (rows: { name: string }[]) => rows.map((r) => r.name)

test("the newest models and the default come first", () => {
  const { main, more } = modelMenu(list, "Claude Max")
  assert.deepEqual(names(main), ["Opus 5.6", "Opus 5.5", "Sonnet 5.6", "Fable 5.2", "Haiku 5.5"])
  assert.deepEqual(names(more), ["Sonnet 5.5", "Fable 5.1", "Opus 5"])
  assert.deepEqual(main.filter((r) => r.standard).map((r) => [r.name, r.value]), [["Opus 5.5", "default"]])
})
test("models that need credits are left out until credits are on", () => {
  for (const plan of ["Claude Pro", "pro"]) assert.ok(!names([...modelMenu(list, plan).main, ...modelMenu(list, plan).more]).some((n) => n.startsWith("Fable")), plan)
  const paid = modelMenu(list, "Claude Pro", true)
  assert.deepEqual(paid.main.filter((r) => r.credits).map((r) => [r.name, r.credits]), [["Fable 5.2", "needed"]])
  assert.deepEqual([creditsFor("claude-fable-5-2", "Claude Max"), creditsFor("claude-fable-5-2", "Claude Team"), creditsFor("claude-fable-5-2"), creditsFor("claude-opus-5-6", "pro")], ["", "maybe", "", ""])
})
test("a default that is not in the list still gets a name, and models of other providers stay", () => {
  const { main, more } = modelMenu([model("default", "claude-sonnet-5-6", "Default (recommended)"), { value: "my-company-model", displayName: "Company model" }])
  assert.deepEqual([names(main), names(more)], [["Company model", "Sonnet 5.6"], []])
  assert.deepEqual(modelMenu([]), { main: [], more: [] })
})
