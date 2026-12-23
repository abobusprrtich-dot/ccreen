import fs from "node:fs"
import path from "node:path"

/** A fresh profile: no folder yet, the choice of a model, and your own picture. */
export default async function (launch) {
  // An older version could save an empty path as trusted
  const t = await launch("first", { settings: { folder: "", trusted: [""] } }), { page, app, dirs, check, until, idle, send } = t
  await until(() => window.app.cli?.signedIn && window.app.models.length > 0, null, 30000)
  const picks = (folder) => app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: !folder, filePaths: folder ? [folder] : [] }) }, folder)
  const saved = () => JSON.parse(fs.readFileSync(path.join(dirs.data, "settings.json"), "utf8"))

  // ---- No folder yet ----
  check("an empty path is never trusted", await page.evaluate(() => window.app.settings.trusted.length === 0))
  check("the first screen asks for a folder", await page.getByRole("button", { name: "Choose a folder" }).isVisible())
  await t.shot("no-folder")
  await t.press("Control+,"); await page.locator(".modal").getByRole("button", { name: "Permissions", exact: true }).click(); await page.locator(".rule-kind").first().waitFor()
  check("rules for a folder wait until there is one", (await page.getByRole("radio", { name: "This folder" }).count()) === 0)
  await page.keyboard.press("Escape")
  await picks("")
  await send("say hi"); await until(() => !window.app.current.busy)
  check("closing the folder window sends nothing and keeps the text", (await page.locator(".composer textarea").inputValue()) === "say hi" && (await page.locator(".notice").count()) === 0)
  await picks(dirs.work)
  await page.locator(".composer textarea").press("Enter")
  await page.getByRole("button", { name: "Trust and continue" }).click()
  check("with a folder the same message is sent", await until(() => window.app.current.lastAnswer === "hi"))
  check("the folder is remembered", saved().folder === dirs.work && saved().trusted.join() === dirs.work, JSON.stringify([saved().folder, saved().trusted]))

  // ---- Models ----
  const menu = page.locator(".menu").first(), rows = () => menu.locator("> button").allInnerTexts(), open = async () => { await until(() => !document.querySelector(".menu")); await page.locator(".chip-button.model").click(); await until(() => document.querySelector(".menu")?.contains(document.activeElement)) }
  const model = (value, resolvedModel, displayName, overflow) => ({ value, resolvedModel, displayName, overflow, supportedEffortLevels: ["low", "medium", "high"] })
  const offer = (plan, credits) => page.evaluate(([models, plan, credits]) => { window.app.models = models; window.app.cli.plan = plan; window.app.usage = { rate_limits: { extra_usage: { is_enabled: credits } } } }, [[
    model("default", "claude-opus-5-5", "Default (recommended)"), model("opus", "claude-opus-5-6", "Opus 5.6"), model("claude-opus-5-5", "claude-opus-5-5", "Opus 5.5"), model("sonnet", "claude-sonnet-5-6", "Sonnet 5.6"), model("fable", "claude-fable-5-2", "Fable 5.2"), model("haiku", "claude-haiku-5-5", "Haiku 5.5"), model("claude-opus-5", "claude-opus-5", "Opus 5", true), model("claude-fable-5-1", "claude-fable-5-1", "Fable 5.1", true),
  ], plan, credits])
  await offer("Claude Pro", false); await open()
  const pro = (await rows()).join(" | ").replace(/\s+/g, " ")
  check("Pro sees its models, the newest first", /^Opus 5\.6 1 \| Opus 5\.5 ?Default \| Sonnet 5\.6 3 \| Haiku 5\.5 4 \|/.test(pro) && !pro.includes("Fable"), pro)
  await t.shot("models")
  await menu.getByRole("menuitem", { name: "More models" }).click()
  check("older models are one step away", (await page.locator(".menu").nth(1).innerText()).trim() === "Opus 5")
  await t.shot("more-models")
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await until(() => !document.querySelector(".menu"))
  // The way from Effort to its choices crosses "More models"
  await open()
  const middle = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }, inner = page.locator(".menu").nth(1)
  const effort = await middle(menu.getByRole("menuitem", { name: "Effort" })), older = await middle(menu.getByRole("menuitem", { name: "More models" }))
  await page.mouse.move(...effort); await inner.getByRole("menuitem", { name: "High" }).waitFor()
  const high = await middle(inner.getByRole("menuitem", { name: "High" }))
  await page.mouse.move(...older); await page.mouse.move(...high, { steps: 4 }); await page.waitForTimeout(350)
  check("the choices stay while the pointer is on its way", (await inner.innerText()).includes("High"))
  await page.mouse.move(...older); await page.waitForTimeout(350); await until(() => document.querySelectorAll(".menu").length === 2)
  check("a pointer that stays opens the other list", (await inner.innerText()).trim() === "Opus 5", await inner.innerText())
  await page.mouse.move(...effort); await until(() => document.querySelectorAll(".menu")[1]?.textContent.includes("High")); await inner.getByRole("menuitem", { name: "High" }).click()
  check("an effort is chosen at once", await until(() => window.app.current.effort === "high" && !document.querySelector(".menu")))
  await open(); await page.keyboard.press("3")
  check("a number chooses a model", await until(() => window.app.current.model === "sonnet" && !document.querySelector(".menu")))
  await open(); await menu.getByRole("menuitem", { name: /^Opus 5\.5/ }).click()
  check("the default follows Claude Code", (await until(() => window.app.current.model === "")) && saved().model === "")

  // A saved model that the plan does not include would be billed without a question
  await page.evaluate(() => { window.app.settings.model = window.app.current.model = "claude-fable-5-1" })
  await page.evaluate(() => { window.app.current.running = false })
  await send("say no surprise"); await idle()
  const used = fs.readFileSync(path.join(dirs.work, "../requests.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => JSON.stringify(r.last ?? "").includes("no surprise")).map((r) => r.model)
  check("it is replaced before anything is sent", used.length > 0 && used.every((m) => !m.includes("fable")) && saved().model === "", used.join())
  check("and you are told", (await page.locator(".notice").allInnerTexts()).join().includes("Fable 5.1 is paid with usage credits"))

  await offer("Claude Pro", true); await open()
  const fable = menu.getByRole("menuitem", { name: /^Fable 5\.2/ })
  check("with credits turned on the model is offered with its price", (await fable.innerText()).includes("Uses credits"))
  await fable.click(); await page.getByRole("alertdialog").waitFor(); await t.shot("credits")
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click()
  check("without your yes nothing changes", await page.evaluate(() => window.app.current.model === "" && !window.app.settings.useCredits))
  await open(); await fable.click(); await page.getByRole("button", { name: "Use credits" }).click()
  check("with your yes it is used", await until(() => window.app.current.model === "fable" && window.app.settings.useCredits))
  await offer("Claude Max", false); await open()
  check("Max has it without credits", !(await fable.innerText()).includes("credits"))
  await page.keyboard.press("Escape")

  // ---- Your picture ----
  await until(() => !document.querySelector(".menu")); await page.getByRole("button", { name: "Account", exact: true }).click(); await page.getByRole("menuitem", { name: "Name and picture" }).click()
  await page.getByLabel("Your name").fill("Sam")
  const file = page.getByLabel("Picture file")
  await file.setInputFiles(path.join(import.meta.dirname, "picture.png"))
  check("your picture is in the sidebar", await until(() => document.querySelector(".account img.avatar")?.naturalWidth === 256))
  await t.shot("picture")
  check("it is kept small, on this computer", /^data:image\/webp;base64,/.test(saved().picture) && saved().picture.length < 120000, saved().picture?.length)
  await file.setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("no picture") })
  check("a file that is no picture is explained", (await until(() => [...document.querySelectorAll(".notice")].some((n) => n.textContent.includes("not a picture")))) && saved().picture.startsWith("data:image/webp"))
  await page.locator(".modal").getByRole("button", { name: "Remove", exact: true }).click()
  check("without a picture there is your letter", await until(() => document.querySelector(".account span.avatar")?.textContent === "S"))
}
