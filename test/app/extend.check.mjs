import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

/** A small plugin with a command and a connector. Its tool asks for details with a form. */
const server = `
const waiting = new Map(); let count = 0
const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\\n")
const ask = (params) => new Promise((done) => { const id = "ask-" + ++count; waiting.set(id, done); write({ id, method: "elicitation/create", params }) })
const schema = { type: "object", required: ["city", "size"], properties: {
  city: { type: "string", title: "City", description: "Where the parcel goes" },
  size: { type: "string", title: "Size", enum: ["s", "l"], enumNames: ["Small", "Large"] },
  count: { type: "integer", title: "How many", default: 1 },
  gift: { type: "boolean", title: "Wrap it as a gift" } } }
require("readline").createInterface({ input: process.stdin }).on("line", async (line) => {
  const { id, method, params, result } = JSON.parse(line)
  if (!method) return waiting.get(id)?.(result)
  if (method === "initialize") return write({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "parcels", version: "1.0.0" } } })
  if (method === "tools/list") return write({ id, result: { tools: [{ name: "send", description: "Send a parcel", inputSchema: { type: "object", properties: {} } }] } })
  if (method === "tools/call") { const answer = await ask({ message: "Where should the parcel go?", requestedSchema: schema }); return write({ id, result: { content: [{ type: "text", text: "ANSWER " + JSON.stringify(answer) }] } }) }
  if (id !== undefined) write({ id, result: {} })
})`

export default async function (launch) {
  const t = await launch("extend"), { page, check, until, dirs } = t
  await until(() => window.app.cli?.path)
  const cli = await page.evaluate(() => window.app.cli.path), shop = path.join(dirs.work, "../shop"), plugin = path.join(shop, "parcels")
  const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === "string" ? text : JSON.stringify(text)) }
  put(path.join(shop, ".claude-plugin/marketplace.json"), { name: "corner-shop", owner: { name: "Sam" }, plugins: [{ name: "parcels", source: "./parcels", description: "Sends parcels from a session" }] })
  put(path.join(plugin, ".claude-plugin/plugin.json"), { name: "parcels", version: "1.0.0", description: "Sends parcels from a session" })
  put(path.join(plugin, "commands/track.md"), "---\ndescription: Find a parcel\n---\nFind the parcel $ARGUMENTS")
  put(path.join(plugin, "server.cjs"), server)
  put(path.join(plugin, ".mcp.json"), { mcpServers: { parcels: { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/server.cjs"] } } })
  const added = spawnSync(cli, ["plugin", "marketplace", "add", shop], { env: { ...process.env, CLAUDE_CONFIG_DIR: dirs.config, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" }, encoding: "utf8", timeout: 40000 })
  check("the CLI knows the marketplace", added.status === 0, added.stdout + added.stderr)

  // ---- Plugins ----
  await page.getByRole("button", { name: "Plugins", exact: true }).click()
  const own = page.locator(".rows .row", { hasText: "Part of Claude Code" }).first()
  await own.waitFor({ timeout: 30000 })
  check("what is part of the CLI can be turned off, but not removed", (await own.getByRole("switch").count()) === 1 && (await own.getByRole("button", { name: /^Remove/ }).count()) === 0)
  await page.getByRole("radio", { name: "Browse" }).or(page.getByRole("button", { name: "Browse", exact: true })).or(page.getByRole("tab", { name: "Browse" })).first().click()
  const row = page.locator(".rows .row", { hasText: "parcels" })
  await row.waitFor()
  check("a plugin says what it does and where it is from", (await row.innerText()).includes("Sends parcels") && (await row.innerText()).includes("corner-shop"), await row.innerText())
  await row.getByRole("button", { name: "Install" }).click()
  check("installing is a decision", (await page.getByRole("alertdialog").innerText()).includes("install only what you trust"))
  await page.getByRole("alertdialog").getByRole("button", { name: "Install" }).click()
  await row.waitFor({ state: "detached", timeout: 40000 })
  await page.getByRole("radio", { name: "Installed" }).or(page.getByRole("button", { name: "Installed", exact: true })).or(page.getByRole("tab", { name: "Installed" })).first().click()
  await row.waitFor()
  const settings = () => JSON.parse(fs.readFileSync(path.join(dirs.config, "settings.json"), "utf8")).enabledPlugins?.["parcels@corner-shop"]
  check("it is installed for the CLI too", settings() === true)
  check("it still says what it does", (await row.innerText()).includes("Sends parcels from a session · corner-shop"), await row.innerText())
  await t.shot("plugins")
  const toggle = row.getByRole("switch")
  check("your own plugins come first", (await page.locator(".rows .row").first().innerText()).includes("parcels"))
  await toggle.click(); await until(() => document.querySelector(".rows .row [role=switch]")?.getAttribute("aria-checked") === "false", null, 30000)
  check("a switch turns it off", settings() === false)
  await toggle.click(); check("and on again", (await until(() => document.querySelector(".rows .row [role=switch]")?.getAttribute("aria-checked") === "true", null, 30000)) && settings() === true)

  // ---- Its command, its connector and the form ----
  await page.getByRole("button", { name: "New", exact: true }).click()
  await t.send("say ready"); await t.idle()
  check("its command is offered", await until(() => window.app.current.commands?.some((c) => c.name.includes("track"))), await page.evaluate(() => JSON.stringify(window.app.current.commands?.map((c) => c.name).slice(0, 40))))
  await t.send("use mcp__plugin_parcels_parcels__send {}")
  await page.locator(".ask").waitFor({ timeout: 25000 })
  check("a tool of a connector asks first", (await page.locator(".ask h2").innerText()) === "Use parcels: send?", await page.locator(".ask h2").innerText())
  await t.shot("connector-tool")
  await page.waitForTimeout(550)
  await page.getByRole("button", { name: /^Allow once/ }).click()
  const form = page.locator(".ask.form"); await form.waitFor({ timeout: 20000 })
  await t.shot("form")
  check("the form names its connector", (await form.locator("h2").innerText()) === "parcels needs your input")
  check("the form has a field for each detail", (await form.locator("input, select").count()) === 4 && (await form.innerText()).includes("Where the parcel goes"))
  await form.getByRole("button", { name: "Submit" }).click()
  check("what is missing is named", (await form.getByRole("alert").innerText()).includes("City, Size"))
  await form.getByLabel(/^City/).fill("Samarkand"); await form.getByLabel(/^Size/).selectOption({ label: "Large" }); await form.getByLabel(/^How many/).fill("3"); await form.getByLabel(/^Wrap it/).check()
  await form.getByRole("button", { name: "Submit" }).click(); await t.idle()
  const last = () => fs.readFileSync(path.join(dirs.work, "../requests.jsonl"), "utf8")
  check("the connector gets exactly these values", /ANSWER \{.{0,40}accept/.test(last().replaceAll("\\", "")) && last().replaceAll("\\", "").includes('"city":"Samarkand","size":"l","count":3,"gift":true'), last().slice(-900))
  await t.send("use mcp__plugin_parcels_parcels__send {}"); await page.locator(".ask").waitFor(); await page.waitForTimeout(550); await page.getByRole("button", { name: /^Allow once/ }).click(); await form.waitFor(); await form.getByRole("button", { name: "Decline" }).click(); await t.idle()
  check("a form can be declined", last().replaceAll("\\", "").includes('"action":"decline"'))

  await page.getByRole("button", { name: "Plugins", exact: true }).click(); await page.getByRole("button", { name: "Remove parcels" }).click(); await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click()
  await row.waitFor({ state: "detached", timeout: 30000 })
  check("a plugin can be removed", settings() === undefined)
}
