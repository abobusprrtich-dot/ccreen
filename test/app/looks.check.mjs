import fs from "node:fs"
import path from "node:path"
import { conversation } from "./fixtures.mjs"

/** Everything an answer can contain, in both themes, and every page and menu. The pictures are for people to look at. */
export default async function (launch) {
  const pixel = fs.readFileSync(path.join(import.meta.dirname, "picture.png")).toString("base64")
  const cwd = path.join(import.meta.dirname, ".runs/looks/work"), id = "11111111-1111-4111-8111-111111111111"
  const simple = (n, title, folder, days) => ({ id: `2222222${n}-2222-4222-8222-222222222222`, cwd: folder, lines: [{ type: "user", uuid: "u", parentUuid: null, timestamp: new Date(Date.now() - days * 864e5).toISOString(), message: { role: "user", content: title } }, { type: "assistant", uuid: "a", parentUuid: "u", timestamp: new Date(Date.now() - days * 864e5).toISOString(), message: { id: "m", model: n % 2 ? "claude-sonnet-5-5" : "claude-opus-5-5", usage: { input_tokens: 5000, output_tokens: 800 * n }, content: [{ type: "text", text: `About ${title}` }, { type: "tool_use", id: "t", name: "Bash", input: {} }] } }] })
  const other = path.join(cwd, "../robot-arm")
  const t = await launch("looks", { sessions: [{ id, lines: conversation(cwd, pixel) }, simple(1, "Calibrate the gripper", other, 1), simple(2, "Plan the wiring", other, 3), simple(3, "Translate the manual", other, 8), simple(4, "Release notes", cwd, 2)], settings: { pinned: ["22222222-2222-4222-8222-222222222222"], prompts: [{ id: "p", name: "review", text: "Review the last change and look for missing tests." }], name: "Sam" } })
  const { page, check, until, dirs } = t
  fs.mkdirSync(path.join(dirs.work, "src")); fs.writeFileSync(path.join(dirs.work, "src/cache.ts"), Array.from({ length: 40 }, (_, i) => `export const line${i + 1} = ${i + 1}`).join("\n")); fs.writeFileSync(path.join(dirs.work, "README.md"), "# Hello\n\nA *small* project.\n"); fs.writeFileSync(path.join(dirs.work, "before.png"), Buffer.from(pixel, "base64"))
  await until(() => document.querySelectorAll(".session").length === 5)
  const groups = (await page.locator(".sessions header [aria-expanded]").allInnerTexts()).map((x) => x.trim()).join("|")
  check("sessions are grouped by folder, pinned ones first", groups === "Pinned|work|robot-arm" || groups === "Pinned|robot-arm|work", groups || "none")
  await page.locator(".session", { hasText: "Make the API faster" }).click()
  await page.locator(".chart-body svg").first().waitFor()
  await until(() => document.querySelectorAll(".chart-body svg").length >= 7 && document.querySelector(".diagram svg"))
  const top = () => page.evaluate(() => document.querySelector(".transcript").scrollTo(0, 0)), at = (selector, n = 0) => page.evaluate(([s, i]) => { const el = document.querySelectorAll(s)[i]; el.scrollIntoView({ block: "start" }); document.querySelector(".transcript").scrollBy(0, -14) }, [selector, n])

  // What an answer contains
  const md = page.locator(".reading").nth(1)
  check("lists, tasks, tables and code are real elements", (await page.locator(".md ol > li").count()) === 3 && (await page.locator(".md li.task .box.done").count()) === 1 && (await page.locator(".md table tbody tr").count()) >= 3 && (await page.locator(".md .code .hljs-keyword").count()) > 3)
  check("table columns are aligned", (await page.locator(".md td.right").count()) === 6)
  check("formulas are set, and prices are not", (await until(() => document.querySelectorAll(".formula .katex-html").length === 2, null, 5000)) && (await page.locator(".md ol").first().textContent()).includes("from $5 to $3"), await page.evaluate(() => [...document.querySelectorAll(".formula")].map((x) => x.outerHTML.slice(0, 160)).join(" ") + document.querySelector(".md ol").innerText))
  check("notes of an answer stand out", await page.locator(".alert.warning").isVisible())
  check("nothing in an answer can run", await page.evaluate(() => window.hacked === undefined && !document.querySelector(".md script, .md img[onerror]")))
  check("every chart is drawn", (await page.locator(".chart-body svg").count()) === 7 && (await page.evaluate(() => [...document.querySelectorAll(".chart-body svg")].every((s) => !s.outerHTML.includes("NaN") && s.querySelectorAll("path, circle").length > 1))))
  check("labels of a chart stay inside it", await page.evaluate(() => [...document.querySelectorAll(".chart")].every((c) => { const box = c.getBoundingClientRect(); return [...c.querySelectorAll("text")].every((x) => { const r = x.getBoundingClientRect(); return r.left >= box.left - 1 && r.right <= box.right + 1 }) })))
  const chart = page.locator(".chart").first()
  await chart.scrollIntoViewIfNeeded(); await chart.locator(".chart-body svg").hover({ position: { x: 200, y: 120 } })
  check("a chart tells its values", /Before[\s\S]*ms[\s\S]*After/.test(await chart.locator(".tip").innerText()))
  await chart.getByRole("button", { name: "Show as a table" }).click()
  check("a chart is also a table", (await chart.locator("tbody tr").count()) === 4)
  await chart.getByRole("button", { name: "Show as a chart" }).click()
  const frame = page.frameLocator(".drawing iframe")
  await frame.locator("#b").click(); await frame.locator("#b").click()
  check("a drawing reacts", (await frame.locator("#n").innerText()) === "2")
  check("a drawing has no network and no way into the app", (await frame.locator("body[data-net=blocked]").count()) === 1 && (await frame.locator("body").evaluate(() => { try { return typeof parent.ccreen === "undefined" } catch { return true } })))
  check("a drawing is as tall as its content", await page.evaluate(() => { const h = document.querySelector(".drawing iframe").offsetHeight; return h > 80 && h < 260 }))
  await page.locator(".steps-head button").first().click()
  check("steps unfold", (await page.locator(".step").count()) >= 2)
  await page.locator(".peeks span").first().hover(); await page.locator(".peek").waitFor()
  check("a picture grows without covering the small one", await page.evaluate(() => { const a = document.querySelector(".peek").getBoundingClientRect(), b = document.querySelector(".peeks .thumb").getBoundingClientRect(); return a.bottom <= b.top || a.top >= b.bottom }))
  await page.mouse.move(700, 60)

  // Hovering never changes the background of an answer
  const shade = () => page.evaluate(() => getComputedStyle(document.querySelector(".is-answer .reading")).backgroundColor + getComputedStyle(document.querySelector(".is-answer")).backgroundColor)
  const calm = await shade(); await page.locator(".is-answer p").first().hover()
  check("an answer keeps its background under the pointer", calm === (await shade()))

  // Someone who reads further up is not pulled back down, even while heights are still being worked out
  await page.keyboard.press("Escape"); await page.evaluate(() => document.querySelector(".transcript").scrollTo(0, 1e6)); await page.waitForTimeout(80)
  await page.mouse.move(700, 400); for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -700); await page.waitForTimeout(25) }
  await page.waitForTimeout(300); const place = await page.evaluate(() => { const e = document.querySelector(".transcript"); return [e.scrollTop, e.scrollHeight - e.clientHeight] })
  check("scrolling up stays where you scrolled", place[0] < place[1] - 2000, place.join(" of "))
  await top(); await t.shot("answer-dark-1"); await at(".md table"); await t.shot("answer-dark-2"); await at(".chart"); await t.shot("charts-dark-1"); await at(".chart", 3); await t.shot("charts-dark-2"); await at(".chart", 6); await t.shot("charts-dark-3")
  // Find
  await t.press("Control+f"); await page.getByLabel("Find in session").fill("cache")
  check("find counts and marks", /\d+ of \d+/.test(await page.locator(".find .dim").innerText()) && (await page.evaluate(() => CSS.highlights.get("found")?.size > 3)))
  await page.keyboard.press("Escape")
  // Links into files
  await page.locator(".md a", { hasText: "src/cache.ts:12" }).click()
  check("a cited line opens in the pane", (await page.locator(".source .here .n").innerText()) === "12")
  await t.shot("file")
  await page.getByRole("button", { name: "Close tools" }).click()

  // Menus and cards
  const pop = async (name, open) => { await open(); await page.locator(".menu").first().waitFor(); await page.waitForTimeout(60); await t.shot(name); const inside = await page.evaluate(() => [...document.querySelectorAll(".menu")].every((m) => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight })); check(`menu ${name} stays inside the window`, inside); await page.keyboard.press("Escape"); await until(() => !document.querySelector(".menu")) }
  await pop("menu-account", () => page.getByRole("button", { name: "Account" }).click()); if (process.platform !== "darwin") await pop("menu-main", () => page.getByRole("button", { name: "Menu", exact: true }).click()); // a Mac has it in the menu bar
  await pop("menu-model", () => page.locator(".chip-button.model").click()); await pop("menu-mode", () => page.locator(".chip-button.mode").click()); await pop("menu-session", () => page.locator(".head").getByRole("button", { name: "Session options" }).click()); await pop("menu-plus", () => page.getByRole("button", { name: "Add", exact: true }).click())
  await page.evaluate(() => { window.app.current.context = { totalTokens: 872900, maxTokens: 1e6, autoWindow: 1e6, autoCompactThreshold: 967000, categories: [["Messages", 790300, "used"], ["MCP tools", 27100, "used"], ["System tools", 19900, "used"], ["System prompt", 18700, "used"], ["Skills", 9900, "used"], ["Autocompact buffer", 33000, "buffer"], ["Free space", 93200, "free"], ["MCP tools (deferred)", 573500, "deferred"]].map(([name, tokens, kind]) => ({ name, tokens, kind })), skills: { skillFrontmatter: [{ name: "pdf", tokens: 80 }] }, mcpTools: [{ name: "look", tokens: 900, isLoaded: true }] }; window.app.usage = { rate_limits: { five_hour: { utilization: 61, resets_at: new Date(Date.now() + 78e5).toISOString() }, seven_day: { utilization: 24, resets_at: null } } }; window.app.cli = { ...window.app.cli, method: "claude.ai", plan: "pro", email: "sam@example.com" } })
  await page.locator(".composer textarea").fill("x"); await page.locator(".composer textarea").fill("")
  await pop("menu-context", () => page.locator(".meter").click()); await pop("menu-usage", () => page.locator(".icon.ring").click())
  // Suggestions while typing
  await page.locator(".composer textarea").pressSequentially("/re"); await page.locator(".hints").waitFor(); await t.shot("hints")
  check("saved prompts and commands are offered", (await page.locator(".hints li b").allInnerTexts()).includes("/review"))
  await page.locator(".composer textarea").press("Escape"); await page.locator(".composer textarea").fill("")
  await page.locator(".composer textarea").pressSequentially("see @cach"); await until(() => document.querySelector(".hints li")?.textContent.includes("cache")); await page.keyboard.press("Tab")
  check("a file is mentioned by name", (await page.locator(".composer textarea").inputValue()) === "see @src/cache.ts ")
  await page.locator(".composer textarea").fill("")

  // Pages and dialogs
  for (const [name, wait] of [["Projects", ".rows .row"], ["Your library", ".page-view"]]) { await page.getByRole("button", { name, exact: true }).click(); await page.locator(wait).first().waitFor(); await page.waitForTimeout(150); await t.shot(name.toLowerCase().replace(" ", "-")) }
  await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("menuitem", { name: "Insights" }).click(); await page.locator(".grid .chart-body svg").first().waitFor(); await t.shot("insights")
  check("insights add up", (await page.locator(".tiles dd").first().innerText()) === "4" && (await page.evaluate(() => [...document.querySelectorAll(".grid .chart-body svg")].every((s) => !s.outerHTML.includes("NaN")))), await page.locator(".tiles").innerText())
  await page.keyboard.press("Escape")
  await t.press("Control+k"); await page.getByLabel("Search sessions and actions").fill("about calibrate"); await until(() => document.querySelector(".results small")); await t.shot("palette")
  check("search finds what was said", (await page.locator(".results small").first().innerText()).toLowerCase().includes("about calibrate"))
  await page.keyboard.press("Escape")
  await t.press("Control+,")
  for (const name of ["General", "Appearance", "Your Claude", "Usage", "About"]) { await page.locator(".settings nav").getByRole("button", { name, exact: true }).click(); await page.waitForTimeout(60); await t.shot(`settings-${name.toLowerCase().replace(" ", "-")}`) }
  await page.locator(".settings nav input").fill("sound"); check("settings can be searched", (await page.locator(".modal-body .set-row").count()) === 1)
  await page.locator(".settings nav input").fill(""); await page.locator(".settings nav").getByRole("button", { name: "Appearance", exact: true }).click(); await page.getByRole("radio", { name: "Light" }).click(); await page.getByRole("radio", { name: "Violet" }).click(); await page.keyboard.press("Escape")
  check("the theme changes at once", await page.evaluate(() => document.documentElement.dataset.theme === "light" && document.documentElement.dataset.accent === "violet"))
  await top(); await t.shot("answer-light-1"); await at(".md table"); await t.shot("answer-light-2"); await at(".chart"); await t.shot("charts-light")
  // Two sessions side by side
  await page.locator(".session", { hasText: "Release notes" }).click({ button: "right" }); await page.getByRole("menuitem", { name: "Open beside" }).click(); await until(() => document.querySelectorAll(".session-view").length === 2); await page.waitForTimeout(150); await t.shot("split")
  check("two sessions fit side by side", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelectorAll(".composer").length === 2))
  await t.press("Control+Backslash")

  // On a small screen the session keeps enough room next to the tools
  await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 720)); await until(() => innerWidth <= 1024); await t.press("Control+j"); await page.locator(".pane").waitFor(); await page.waitForTimeout(150); await t.shot("laptop")
  check("a session keeps its room on a small screen", await page.evaluate(() => document.querySelector(".session-view").offsetWidth >= 395 && document.querySelector(".pane").offsetWidth >= 320 && document.documentElement.scrollWidth <= innerWidth), await page.evaluate(() => [innerWidth, document.querySelector(".session-view").offsetWidth, document.querySelector(".pane").offsetWidth].join()))
  await t.press("Control+j")

  // Every button has a name, and text is readable
  const nameless = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => !(b.ariaLabel || b.textContent.trim() || b.title)).map((b) => b.outerHTML.slice(0, 200)).join())
  check("every button has a name", nameless === "", nameless)
  const weak = await page.evaluate(() => { const read = (c) => c.match(/[\d.]+/g).map(Number), light = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }; const bad = []; for (const theme of ["dark", "light"]) for (const accent of ["blue", "teal", "violet", "rose", "amber", "graphite"]) { document.documentElement.dataset.theme = theme; document.documentElement.dataset.accent = accent; const el = document.body.appendChild(document.createElement("i")); const get = (v) => { el.style.color = `var(${v})`; return read(getComputedStyle(el).color) }; for (const [a, b] of [["--ink", "--page"], ["--soft", "--page"], ["--muted", "--page"], ["--muted", "--rail"], ["--muted", "--raised"], ["--muted", "--sunken"], ["--link", "--page"], ["--good", "--page"], ["--bad", "--page"], ["--warn", "--page"], ["--on-strong", "--strong"], ["--ink", "--button"], ["--ink", "--add"], ["--ink", "--drop"], ["--code-comment", "--sunken"], ["--code-key", "--sunken"], ["--code-text", "--sunken"], ["--code-number", "--sunken"], ["--on-accent", "--accent"]]) { const x = light(get(a)), y = light(get(b)), r = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); if (r < (a === "--on-accent" ? 3 : 4.5)) bad.push(`${theme} ${accent} ${a}/${b} ${r.toFixed(1)}`) } el.remove() } return [...new Set(bad)] })
  check("text has enough contrast in every theme", weak.length === 0, weak.join(", "))
}
