// Starts the built app with the Claude Code CLI of this computer, a profile of its own and a model that runs locally.
// Nothing here uses an account, costs anything or touches your sessions and settings.
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { _electron } from "playwright-core"

const root = path.resolve(import.meta.dirname, "../..")

export async function launch(name, { settings = {}, sessions = [], signedIn = true, cli } = {}) {
  const run = path.join(root, "test/app/.runs", name)
  fs.rmSync(run, { recursive: true, force: true })
  const dirs = Object.fromEntries(["config", "data", "work", "shots"].map((d) => [d, path.join(run, d)]))
  for (const dir of Object.values(dirs)) fs.mkdirSync(dir, { recursive: true })
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|ELECTRON_)/i.test(k)))
  const mock = spawn(process.execPath, [path.join(root, "test/mock-model.mjs")], { env: { ...env, MOCK_LOG: path.join(run, "requests.jsonl") }, stdio: ["ignore", "pipe", "inherit"] })
  const port = await new Promise((done) => mock.stdout.once("data", (d) => done(String(d).trim())))
  Object.assign(env, {
    CCREEN_TEST: "1", CCREEN_DATA: dirs.data, CLAUDE_CONFIG_DIR: dirs.config, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1",
    ...(signedIn ? { ANTHROPIC_API_KEY: "sk-ant-mock" } : {}), ...(cli === undefined ? {} : { CCREEN_CLI: cli }),
  })
  // Trust and a theme are set beforehand, so a test starts where it matters.
  fs.writeFileSync(path.join(dirs.data, "settings.json"), JSON.stringify({ folder: dirs.work, trusted: [run], theme: "dark", notify: false, suggestions: false, bounds: { width: 1440, height: 900 }, ...settings }))
  for (const { id, cwd = dirs.work, lines } of sessions) {
    const folder = path.join(dirs.config, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, `${id}.jsonl`), lines.map((l) => JSON.stringify({ cwd, ...l })).join("\n") + "\n")
  }
  // CCREEN_APP is the program of a finished package. Without it, the checks run what is in out/.
  const program = process.env.CCREEN_APP
  const app = await _electron.launch({ ...(program ? { executablePath: program } : {}), args: [...(program ? [] : [root]), ...(process.platform === "linux" ? ["--no-sandbox"] : [])], cwd: root, env, timeout: 30000 })
  const problems = []
  app.process().stderr.on("data", (d) => { const text = String(d); if (/Uncaught|UnhandledPromise|\bat .*main\.mjs/.test(text)) problems.push(text.trim()) })
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  page.on("pageerror", (e) => problems.push(e.stack ?? e.message))
  page.on("console", (m) => { if (m.type() === "error" && !/example\.com/.test(m.text())) problems.push(m.text()) })
  await page.waitForSelector(".composer textarea, .setup")
  const checks = []
  /** State changes first and is drawn with the next frame. Checks look at the screen, so they wait for that. */
  const drawn = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))
  return {
    app, page, dirs, problems, checks,
    check(what, ok, more = "") { checks.push({ what, ok: Boolean(ok) }); if (!ok) console.log(`  FAIL ${name}: ${what}${more ? `   [${String(more).slice(0, 600)}]` : ""}`) },
    /** Take a picture without waiting for animations. Pictures are for people, so a busy computer that cannot take one fails no check. */
    async shot(file, options = {}) { const take = () => page.screenshot({ path: path.join(dirs.shots, `${file}.png`), animations: "disabled", ...options }); await take().catch(() => page.waitForTimeout(500).then(take)).catch((e) => console.log(`  no picture of ${name}/${file}: ${e.message.split("\n")[0]}`)) },
    /** What the app was doing when a group had to stop. */
    async explain() { await this.shot("stopped"); console.log("  state:", await page.evaluate(() => { const c = window.app.current; return JSON.stringify({ busy: c.busy, activity: c.activity, asks: c.asks.map((a) => a.kind), queue: c.queue?.length, draft: c.draft, notices: window.app.notices.map((n) => n.text), last: c.items.slice(-3).map((i) => JSON.stringify(i).slice(0, 200)) }) }).catch((e) => e.message)) },
    async send(text) { await drawn(); const box = page.locator(".composer textarea").first(); await box.fill(text); await box.press("Enter") },
    /** Written for Windows and Linux. A Mac uses Command instead of Control. */
    press: (keys) => page.keyboard.press(process.platform === "darwin" ? keys.replace("Control", "Meta") : keys),
    idle: () => page.waitForFunction(() => !window.app.focused.busy, null, { timeout: 25000 }).then(drawn),
    until: (test, arg, timeout = 15000) => page.waitForFunction(test, arg, { timeout }).then(drawn).catch(() => false),
    async close() { await app.close().catch(() => {}); mock.kill(); if (problems.length) { checks.push({ what: "no errors in the console", ok: false }); console.log(`  FAIL ${name}: errors in the console\n${[...new Set(problems)].slice(0, 6).join("\n")}`) } else checks.push({ what: "no errors in the console", ok: true }) },
  }
}
