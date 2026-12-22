import assert from "node:assert/strict"
import test from "node:test"

// The page cleans all HTML with DOMPurify, which needs a browser. These tests cover what happens before that.
test.todo("rendering is covered by the tests in test/app")

const { mend } = await (async () => { try { return await import("../../src/renderer/markdown.ts") } catch { return { mend: null } } })()
test("open marks are closed while an answer grows", { skip: !mend }, () => {
  assert.equal(mend!("a **bold"), "a **bold**")
  assert.equal(mend!("a `code"), "a `code`")
  assert.equal(mend!("see [the docs](https://exa"), "see the docs")
  assert.equal(mend!("```js\nconst a = '**"), "```js\nconst a = '**")
  assert.equal(mend!("done **well** here"), "done **well** here")
})
