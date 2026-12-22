import assert from "node:assert/strict"
import test from "node:test"
import { ago, baseName, compare, count, lasted, lineOf, modelName, samePath, withoutLine, connectorName, within } from "../../src/shared/text.ts"

test("lines in cited files", () => {
  assert.deepEqual(["a.ts:42", "a.ts:42:7", "a.ts#L12-L20", "a.ts"].map(lineOf), [42, 42, 12, 0])
  assert.equal(withoutLine("src/a.ts:42:7"), "src/a.ts")
})
test("small diffs keep the lines around a change", () => {
  assert.deepEqual(compare("a\nb\nc\n", "a\nB\nc\n"), [" a", "-b", "+B", " c"])
  assert.deepEqual(compare("", "x\ny\n"), ["+x", "+y"])
})
test("names and numbers", () => {
  assert.equal(modelName("claude-opus-5-5"), "Opus 5.5")
  assert.equal(modelName("claude-haiku-4-5-20251001"), "Haiku 4.5")
  assert.deepEqual([999, 9999, 12345, 2_500_000].map(count), ["999", "9,999", "12.3K", "2.5M"])
  assert.deepEqual([5000, 65000, 3_725_000].map(lasted), ["5s", "1m 5s", "1h 2m 5s"])
  assert.equal(ago(0, 5 * 60000), "5 min ago")
  assert.equal(baseName("C:\\work\\app\\"), "app")
  assert.ok(samePath("C:\\Work", "c:/work/") && !samePath("/Work", "/work"))
})

test("paths inside and outside a folder", () => {
  assert.ok(within("/home/sam/app/src/a.ts", "/home/sam/app"))
  assert.ok(within("/home/sam/app", "/home/sam/app/"))
  assert.ok(within("C:\\Work\\App\\first", "c:/work/app"))
  assert.ok(!within("/home/sam/app-two/a.ts", "/home/sam/app"))
  assert.ok(!within("/home/sam/app/../secret", "/home/sam/app"))
  assert.ok(!within("/etc/hosts", "/home/sam/app"))
})

test("connectors have the name that people know", () => {
  assert.deepEqual(["plugin:parcels:parcels", "plugin:tools:mail", "claude.ai Gmail", "github"].map(connectorName), ["parcels", "tools: mail", "Gmail", "github"])
})
