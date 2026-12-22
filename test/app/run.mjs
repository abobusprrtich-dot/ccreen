// Runs every group of checks at the same time, each with its own profile.
//   node test/app/run.mjs            all groups
//   node test/app/run.mjs chat asks  only these
import { fork } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const here = import.meta.dirname
if (process.env.CCREEN_GROUP) {
  const { launch } = await import("./harness.mjs")
  const { default: group } = await import(`./${process.env.CCREEN_GROUP}.check.mjs`)
  const opened = [], all = []
  try {
    await group(async (name, options) => { const one = await launch(name, options); opened.push(one); return one })
  } catch (error) { all.push({ ok: false }); console.log(`  FAIL ${process.env.CCREEN_GROUP} stopped: ${error.stack}`); await opened.at(-1)?.explain() }
  for (const one of opened) { await one.close(); all.push(...one.checks) }
  process.send({ passed: all.filter((c) => c.ok).length, failed: all.filter((c) => !c.ok).length })
  process.exit(0)
}
const wanted = process.argv.slice(2), groups = fs.readdirSync(here).filter((f) => f.endsWith(".check.mjs")).map((f) => f.replace(".check.mjs", "")).filter((g) => !wanted.length || wanted.includes(g))
const started = Date.now()
// Six windows at once are too much for a small computer.
const atOnce = Math.max(2, Math.min(groups.length, os.availableParallelism() - 1)), queue = [...groups], results = []
const run = (group) => new Promise((done) => {
  const child = fork(path.join(here, "run.mjs"), { env: { ...process.env, CCREEN_GROUP: group } })
  const limit = setTimeout(() => child.kill(), 150_000)
  let result = { passed: 0, failed: 1 }
  child.on("message", (m) => (result = m))
  child.on("exit", () => { clearTimeout(limit); console.log(`${result.failed ? "✖" : "✔"} ${group}: ${result.passed} passed${result.failed ? `, ${result.failed} failed` : ""}`); done(result) })
})
await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) results.push(await run(queue.shift())) }))
const failed = results.reduce((n, r) => n + r.failed, 0)
console.log(`${results.reduce((n, r) => n + r.passed, 0)} checks passed, ${failed} failed, ${((Date.now() - started) / 1000).toFixed(0)} s`)
process.exit(failed ? 1 : 0)
