import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { updatesItself } from "../../src/main/cli.ts"

test("only a native install is updated, and only if nobody turned that off", () => {
  const home = path.resolve("/home/sam"), native = path.join(home, ".local/bin/claude")
  assert.equal(updatesItself(native, {}, {}, home), true)
  assert.equal(updatesItself(null, {}, {}, home), false)
  for (const other of ["/opt/homebrew/bin/claude", "/usr/lib/node_modules/@anthropic-ai/claude-code/claude"]) assert.equal(updatesItself(path.resolve(other), {}, {}, home), false, other)
  assert.equal(updatesItself(native, { DISABLE_AUTOUPDATER: "1" }, {}, home), false)
  assert.equal(updatesItself(native, { DISABLE_UPDATES: "true" }, {}, home), false)
  assert.equal(updatesItself(native, {}, { env: { DISABLE_AUTOUPDATER: "1" } }, home), false)
  assert.equal(updatesItself(native, { DISABLE_AUTOUPDATER: "0" }, {}, home), true)
})
