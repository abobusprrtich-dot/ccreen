// How long the window takes to answer while you use its menus, in a long session on a slow computer.
//   node test/app/perf.mjs [slowdown] [trace]
import fs from "node:fs"
import path from "node:path"
import { conversation } from "./fixtures.mjs"
import { launch } from "./harness.mjs"

const slow = Number(process.argv[2] ?? 4), here = import.meta.dirname
const cwd = path.join(here, ".runs/perf/work"), pixel = fs.readFileSync(path.join(here, "picture.png")).toString("base64"), id = "11111111-1111-4111-8111-111111111111"
const lines = Array.from({ length: 25 }, (_, n) => conversation(cwd, pixel).map((l) => JSON.parse(JSON.stringify(l).replace(/"(uuid|parentUuid|id|tool_use_id)":"([^"]+)"/g, (_, k, v) => `"${k}":"${v}-${n}"`)))).flat()
// One long thread: each copy continues where the one before it ended
for (let i = 1, last; i < lines.length; i++) { last = lines[i - 1].uuid ?? last; if (lines[i].parentUuid === null || lines[i].parentUuid === undefined) lines[i].parentUuid = last }
const small = Array.from({ length: 100 }, (_, n) => ({ id: `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`, cwd: path.join(cwd, `../project-${n % 12}`), lines: [{ type: "user", uuid: "u", parentUuid: null, timestamp: new Date(Date.now() - n * 36e5).toISOString(), message: { role: "user", content: `Task ${n}` } }] }))
const t = await launch("perf", { sessions: [{ id, cwd, lines }, ...small] }), { page, until } = t
await until(() => document.querySelectorAll(".session").length > 50, null, 30000)
await page.locator(".session", { hasText: "Make the API faster" }).click()
await until(() => document.querySelectorAll(".item").length > 100, null, 30000); await page.waitForTimeout(2500)
await until(() => window.app.models.length > 0, null, 30000)
console.log("items", await page.evaluate(() => document.querySelectorAll(".item").length), "elements", await page.evaluate(() => document.querySelectorAll("*").length))
const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow })
await page.evaluate(() => { window.gaps = []; let last = performance.now(); const tick = (now) => { window.gaps.push(now - last); last = now; requestAnimationFrame(tick) }; requestAnimationFrame(tick) })
const worst = {}
// Find the place before the clock starts, because searching a long page takes time too
const spot = (selector, text = "") => page.evaluate(([s, t]) => { const r = [...document.querySelectorAll(s)].findLast((x) => x.textContent.includes(t)).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }, [selector, text])
const press = async ([x, y]) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up() }
const time = async (name, act) => { await page.waitForTimeout(250); await page.evaluate(() => { window.gaps.length = 0 }); await act(); await page.waitForTimeout(350); const gap = await page.evaluate(() => Math.max(...window.gaps)); (worst[name] ??= []).push(Math.round(gap)) }
for (let i = 0; i < (process.argv.includes("trace") ? 0 : 4); i++) {
  const model = await spot(".chip-button.model"); await time("open the model menu", () => press(model))
  const effort = await spot(".menu > button", "Effort"); await time("open Effort", () => page.mouse.move(...effort))
  const level = await spot(".menu > button", ["Low", "Medium", "High", "Low"][i]); await time("choose an effort", () => press(level))
  await time("open and close the sidebar", async () => { await t.press("Control+b"); await page.waitForTimeout(200); await t.press("Control+b") })
}
for (const [name, values] of Object.entries(worst)) console.log(`${name}: longest pause ${values.join(", ")} ms`)
if (!process.argv.includes("trace")) { await t.close(); process.exit(0) }
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 })
// What the browser itself does for one menu
const events = []; cdp.on("Tracing.dataCollected", (e) => events.push(...e.value))
await page.waitForTimeout(300); await cdp.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "blink", "cc", "disabled-by-default-devtools.timeline"] } })
for (let i = 0; i < 3; i++) { await page.evaluate(() => document.querySelector(".chip-button.model").click()); await page.waitForTimeout(200); await page.evaluate(() => [...document.querySelectorAll(".menu > button")].find((b) => b.textContent.includes("Effort")).click()); await page.waitForTimeout(200); await page.evaluate((i) => document.querySelectorAll(".menu")[1].querySelectorAll("button")[1 + i].click(), i); await page.waitForTimeout(300) }
const ended = new Promise((done) => cdp.once("Tracing.tracingComplete", done)); await cdp.send("Tracing.end"); await ended
const spent = new Map(); for (const e of events) if (e.ph === "X" && e.dur) { const s = spent.get(e.name) ?? { ms: 0, n: 0, max: 0 }; s.ms += e.dur / 1000; s.n++; s.max = Math.max(s.max, e.dur / 1000); spent.set(e.name, s) }
console.log("browser work for three rounds:"); for (const [k, s] of [...spent].sort((a, b) => b[1].ms - a[1].ms).slice(0, 26)) console.log("  ", k, s.ms.toFixed(0), "ms in", s.n, "longest", s.max.toFixed(1))
await t.close(); process.exit(0)
