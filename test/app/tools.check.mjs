import { execFileSync } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"

/** The tools beside a conversation, with a real repository, a real shell and a real web page. */
export default async function (launch) {
  const t = await launch("tools")
  const { page, dirs, check, send, idle, until } = t
  const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dirs.work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  git("init", "-q", "-b", "main"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.com"); git("config", "commit.gpgsign", "false")
  const put = (name, text) => { const file = path.join(dirs.work, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file }
  put("src/app.ts", "const a = 1\nconst b = 2\nconst c = 3\n"); put("my notes.md", "# Notes\n\n- one\n"); git("add", "."); git("commit", "-qm", "First")
  put("src/app.ts", "const a = 1\nconst b = 20\nconst c = 3\nconst d = 4\n"); put("new.txt", "fresh\n")
  // A repository must not be able to start programs here.
  put("evil.sh", "#!/bin/sh\necho ran > evil.txt\n"); git("config", "core.fsmonitor", "./evil.sh"); git("config", "diff.external", "./evil.sh")
  await until(() => window.app.cli?.signedIn)

  await t.press("Control+j")
  await t.shot("launcher")
  check("the tools are listed with their keys", (await page.locator(".launcher").innerText()).includes("Changes") && (await page.locator(".launcher button").count()) === 6)
  await page.locator(".launcher button", { hasText: "Changes" }).click()
  await page.locator(".file-diff").first().waitFor()
  check("changes and new files are listed", /3 files on main/.test(await page.locator(".view .bar-line").innerText()) && (await page.locator(".file-diff").allInnerTexts()).join().includes("new.txt"))
  await page.locator(".file-diff button", { hasText: "app.ts" }).click()
  await t.shot("changes")
  check("a diff has line numbers and signs", (await page.locator(".file-diff .add").count()) === 2 && (await page.locator(".file-diff .drop").count()) === 1 && (await page.locator(".file-diff .add .n").first().innerText()) === "2")
  check("settings of the repository start nothing", !fs.existsSync(path.join(dirs.work, "evil.txt")))
  fs.rmSync(path.join(dirs.work, "evil.sh")); git("config", "--unset", "core.fsmonitor"); git("config", "--unset", "diff.external")
  await page.getByRole("button", { name: "Commit…" }).click(); await page.getByRole("alertdialog").getByRole("textbox").fill("Second"); await page.keyboard.press("Enter")
  check("changes can be committed", (await until(() => document.querySelector(".view .empty")?.textContent === "Everything is committed.")) && git("log", "--format=%s").trim() === "Second\nFirst")

  // The same keys on a Russian keyboard give other letters
  await page.evaluate((mac) => dispatchEvent(new KeyboardEvent("keydown", { key: "А", code: "KeyF", shiftKey: true, ctrlKey: !mac, metaKey: mac })), process.platform === "darwin")
  await page.locator(".tree", { hasText: "src" }).click(); await page.locator(".tree", { hasText: "app.ts" }).click()
  check("a file opens from the tree", (await page.locator(".source").innerText()).includes("const d = 4"))
  await page.getByRole("tab", { name: "Files" }).click(); await page.getByLabel("Find a file").fill("notes"); await page.locator(".tree", { hasText: "my notes.md" }).click()
  check("Markdown opens as a page", (await page.locator(".view:not([hidden]) .md h1").innerText()) === "Notes")
  await page.locator(".view:not([hidden])").getByRole("button", { name: "Edit" }).click()
  const editor = page.locator(".editor"); await editor.fill("# Notes\n\nchanged\n"); await editor.press("Control+s")
  check("the editor saves", await (async () => { for (let i = 0; i < 40; i++) { if (fs.readFileSync(path.join(dirs.work, "my notes.md"), "utf8").includes("changed")) return true; await page.waitForTimeout(50) } return false })())
  // Keep typing while the file is being saved
  const notes = () => fs.readFileSync(path.join(dirs.work, "my notes.md"), "utf8"), kept = async (text) => { for (let i = 0; i < 60; i++) { if (notes() === text) return true; await page.waitForTimeout(50) } return false }
  await editor.fill("one"); await page.evaluate(async () => { const save = () => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ы", code: "KeyS", ctrlKey: true, bubbles: true, cancelable: true })); save(); for (let i = 0; i < 5; i++) await null; document.execCommand("insertText", false, " two") })
  check("saving works with every keyboard layout", await kept("one"), notes()); await page.waitForTimeout(150)
  check("what you type during a save stays", (await editor.inputValue()) === "one two", await editor.inputValue())
  await editor.press("Control+s"); check("and the next save has it", await kept("one two"), notes())
  check("a saved file is not marked", await until(() => !document.querySelector('.tab [aria-label="Not saved"]')))
  fs.writeFileSync(path.join(dirs.work, "my notes.md"), "someone else\n")
  await editor.fill("mine\n"); await editor.press("Control+s"); await page.locator(".notice.bad").waitFor()
  check("a change from elsewhere is not overwritten", fs.readFileSync(path.join(dirs.work, "my notes.md"), "utf8") === "someone else\n" && (await page.locator(".notice.bad").innerText()).includes("changed by something else"))
  await page.getByRole("button", { name: "Close my notes.md" }).last().click(); await page.getByRole("alertdialog").waitFor()
  check("unsaved text is not lost by accident", (await page.getByRole("alertdialog").innerText()).includes("without saving"))
  await page.getByRole("alertdialog").getByRole("button", { name: "Close" }).click(); await until(() => !document.querySelector(".dialog"))

  await t.press("Control+`")
  await until(() => document.querySelector(".xterm-rows")?.textContent.trim().length > 2, null, 20000)
  await page.locator(".xterm").click(); await page.keyboard.type("echo out-$(6*7)".replace("$(6*7)", process.platform === "win32" ? "$(6*7)" : "$((6*7))")); await page.keyboard.press("Enter")
  check("the terminal is a real shell", await until(() => document.querySelector(".xterm-rows").textContent.includes("out-42"), null, 20000))
  await t.shot("terminal")

  const server = http.createServer((_, r) => { r.setHeader("content-type", "text/html"); r.end("<title>ok</title><h1>Local page</h1><script>document.title = typeof window.ccreen + typeof require</script>") })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  await t.press("Control+Shift+B")
  await page.getByLabel("Address").fill(`127.0.0.1:${server.address().port}`); await page.getByLabel("Address").press("Enter")
  check("the browser shows a local page that cannot reach the app", await until(async () => { const w = document.querySelector("webview"); try { return (await w?.executeJavaScript("document.title")) === "undefinedundefined" } catch { return false } }, null, 15000))
  await page.waitForTimeout(300); await t.shot("browser")
  await page.getByLabel("Address").fill("file:///etc/passwd"); await page.getByLabel("Address").press("Enter")
  check("the browser opens no local files", await page.getByText("Use an address that starts with http or https.").isVisible())
  server.close(); server.closeAllConnections()
  for (const name of ["Close Terminal", "Close Browser"]) await page.getByRole("button", { name }).click()

  // Images reach the model, large ones scaled down
  const paste = await page.evaluate(async () => { const c = new OffscreenCanvas(3000, 1200), g = c.getContext("2d"); g.fillStyle = "#3b7"; g.fillRect(0, 0, 3000, 1200); const data = new DataTransfer(); data.items.add(new File([await c.convertToBlob({ type: "image/png" })], "image.png", { type: "image/png" })); document.querySelector(".composer textarea").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })); return true })
  await until(() => window.app.current.pictures.length === 1)
  const size = await page.evaluate(async () => { const p = window.app.current.pictures[0], b = await createImageBitmap(p.blob ?? new Blob([Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0))], { type: p.media })); return [b.width, b.height] }).catch(() => null)
  check("a pasted picture is scaled to what the model sees", paste && size?.[0] === 2000 && size[1] === 800, JSON.stringify(size))
  await send("say seen"); await idle()
  const sent = fs.readFileSync(path.join(dirs.work, "../requests.jsonl"), "utf8")
  check("and arrives as a picture", /"pictures":[1-9]/.test(sent) && (await page.locator(".prompt .thumb").count()) === 1, sent.match(/"pictures":\d+/g)?.join())

  // Charts that Claude asks for
  await send(`use mcp__ccreen__show_chart ${JSON.stringify({ title: "Speed", type: "line", labels: ["a", "b", "c"], series: [{ name: "ms", values: [3, 2, 1] }] })}`); await idle()
  check("Claude can draw a chart without asking first", (await page.locator(".chart-body svg").count()) === 1)
  await send(`use mcp__ccreen__show_chart ${JSON.stringify({ title: "Wrong", type: "line", labels: ["a", "b"], series: [{ name: "ms", values: [3] }] })}`); await idle()
  check("a chart with missing values is explained to Claude, not drawn", (await page.locator(".chart-body svg").count()) === 1 && fs.readFileSync(path.join(dirs.work, "../requests.jsonl"), "utf8").includes("has 1 values for 2 labels"))

  // Its own branch
  await t.press("Control+n"); await until(() => window.app.current.empty)
  await page.getByRole("button", { name: "Where the session runs" }).click(); await page.getByRole("menuitem", { name: /A separate worktree/ }).click()
  await send("say isolated"); await until(() => window.app.current.lastAnswer === "isolated", null, 25000)
  const where = await page.evaluate(() => window.app.current.cwd)
  check("a worktree session works in its own copy", where !== dirs.work && fs.existsSync(path.join(where, "src/app.ts")) && git("worktree", "list").trim().split("\n").length === 2, where)
}
