import fs from "node:fs"
import path from "node:path"

/** The first minutes: no CLI, nobody signed in, a folder that is not trusted yet, and a small window. */
export default async function (launch) {
  const none = await launch("setup-none", { cli: "/nowhere/claude" })
  await none.page.getByText("Install Claude Code first").waitFor()
  none.check("a missing CLI is explained with Anthropic’s own command", (await none.page.locator(".command-line code").innerText()).startsWith(process.platform === "win32" ? "irm https://claude.ai/install.ps1" : "curl -fsSL https://claude.ai/install.sh"))
  await none.shot("install")

  const out = await launch("setup-out", { signedIn: false })
  await out.page.getByText("Sign in to Claude Code", { exact: true }).waitFor()
  await out.shot("sign-in")
  await out.page.getByRole("button", { name: "Open the terminal here" }).click()
  out.check("the terminal opens with the command typed, not run", await out.until(() => document.querySelector(".xterm-rows")?.textContent.includes("claude auth login"), null, 20000))
  out.check("no field here asks for a password or a key", (await out.page.locator("input[type=password]").count()) === 0)

  const fresh = await launch("setup-trust", { settings: { trusted: [], theme: "light", bounds: { width: 760, height: 620 } } })
  const { page, check, until, dirs } = fresh
  await until(() => window.app.cli?.signedIn)
  await fresh.send("say hi")
  await page.getByRole("alertdialog").waitFor()
  check("a new folder needs your trust first", (await page.getByRole("alertdialog").innerText()).includes("Do you trust this folder?"))
  await fresh.shot("trust")
  await page.getByRole("button", { name: "Cancel" }).click()
  check("without trust nothing is sent and the text stays", (await until(() => !window.app.current.busy)) && (await page.locator(".composer textarea").inputValue()) === "say hi" && !fs.existsSync(path.join(dirs.work, "../requests.jsonl")))
  await page.locator(".composer textarea").press("Enter")
  await page.getByRole("button", { name: "Trust and continue" }).click()
  check("with trust it works", await until(() => window.app.current.lastAnswer === "hi"))
  await fresh.shot("small")
  check("a narrow window belongs to the session", await page.evaluate(() => !document.querySelector(".rail") && document.elementFromPoint(20, 300).closest(".session-view") !== null))
  await page.getByRole("button", { name: "Show sidebar" }).click(); await page.locator(".rail").waitFor(); await fresh.shot("small-rail"); await page.mouse.click(700, 300)
  check("the sidebar comes over it and goes again", await until(() => !document.querySelector(".rail")))
  check("nothing is wider than a small window", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}
