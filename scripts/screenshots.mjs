// Takes the pictures for the README. Everything in them is made up, and no path of this computer appears.
//   npm run screenshots
import fs from "node:fs"
import path from "node:path"
import { conversation } from "../test/app/fixtures.mjs"
import { launch } from "../test/app/harness.mjs"

const out = path.join(import.meta.dirname, "../docs/images"), shop = "C:\\Projects\\storefront", arm = "C:\\Projects\\robot-arm"
const pixel = fs.readFileSync(path.join(import.meta.dirname, "../test/app/picture.png")).toString("base64")
const talk = (n, cwd, title, days, pull) => ({ id: `3333333${n}-3333-4333-8333-333333333333`, cwd, lines: [{ type: "user", uuid: "u", parentUuid: null, timestamp: new Date(Date.now() - days * 864e5).toISOString(), message: { role: "user", content: title } }, { type: "assistant", uuid: "a", parentUuid: "u", timestamp: new Date(Date.now() - days * 864e5).toISOString(), message: { id: "m", model: n % 3 ? "claude-opus-5-5" : "claude-sonnet-5-5", usage: { input_tokens: 9000, output_tokens: 700 * n + 900 }, content: [{ type: "text", text: "Done." }, ...Array.from({ length: n + 1 }, (_, i) => ({ type: "tool_use", id: `t${i}`, name: ["Bash", "Read", "Edit", "Grep"][i % 4], input: {} }))] } }, ...(pull ? [{ type: "pr-link", sessionId: "x", prNumber: pull, prUrl: `https://github.com/example/shop/pull/${pull}`, prRepository: "example/shop" }] : [])] })
const id = "11111111-1111-4111-8111-111111111111"
const titles = [[shop, "Checkout fails for guests", 1, 41], [arm, "Calibrate the gripper", 2], [shop, "Dark theme for the cart", 3, 38], [arm, "Plan the wiring", 4], [shop, "Write release notes", 6], [arm, "Translate the manual", 9], [shop, "Speed up image loading", 12, 33], [arm, "Fix the limit switch", 15], [shop, "Add product search", 21]]
const t = await launch("pictures", { sessions: [{ id, cwd: shop, lines: conversation(shop, pixel) }, ...titles.map(([cwd, title, days, pull], i) => talk(i, cwd, title, days, pull))], settings: { folder: shop, trusted: [shop, arm], name: "Sam", pinned: ["33333331-3333-4333-8333-333333333333"] } })
const { page, until } = t
const save = (name) => page.screenshot({ path: path.join(out, `${name}.png`), animations: "disabled" })
const at = (selector, n = 0) => page.evaluate(([s, i]) => { document.querySelectorAll(s)[i].scrollIntoView({ block: "start" }); document.querySelector(".transcript").scrollBy(0, -14) }, [selector, n])
await until(() => document.querySelectorAll(".session").length > 8)
await page.evaluate(() => { window.app.cli = { ...window.app.cli, method: "claude.ai", plan: "pro" }; window.app.usage = { rate_limits: { five_hour: { utilization: 38, resets_at: null } } } })
await page.waitForTimeout(300); await save("home")
await page.locator(".session", { hasText: "Make the API faster" }).click()
await until(() => document.querySelectorAll(".chart-body svg").length >= 7 && document.querySelector(".diagram svg"))
await page.evaluate(() => document.querySelector(".transcript").scrollTo(0, 0)); await page.mouse.move(5, 5); await page.waitForTimeout(200); await save("session")
await at(".chart"); await page.waitForTimeout(200); await save("charts")
await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("menuitem", { name: "Insights" }).click(); await page.locator(".grid .chart-body svg").first().waitFor(); await page.waitForTimeout(200); await save("insights"); await page.keyboard.press("Escape")
// A question, the way it looks while Claude waits for you
await page.evaluate(() => { const c = window.app.current; c.asks = [{ request: "x", kind: "question", body: { tool_name: "AskUserQuestion", input: { questions: [{ question: "How should the cart look on a phone?", header: "Layout", multiSelect: false, options: [{ label: "Bottom sheet", description: "Slides up over the page and keeps your place", preview: "+--------------------+\n|  Shoes        $80  |\n|  ................  |\n+====================+\n|  Your cart      2  |\n|  Shoes        $80  |\n|  Socks         $9  |\n|  [ Pay $89 ]       |\n+--------------------+" }, { label: "Own page", description: "More room, one more step", preview: "+--------------------+\n| <  Your cart       |\n+--------------------+\n|  Shoes        $80  |\n|  Socks         $9  |\n|                    |\n|  [ Pay $89 ]       |\n+--------------------+" }] }, { question: "Second", header: "x", multiSelect: false, options: [{ label: "a", description: "" }, { label: "b", description: "" }] }] } } }]; c.version++ })
await page.evaluate(() => { const c = window.app.current; c.activity = "Waiting for your answer"; c.version++ }); await page.keyboard.press("Control+b"); await page.keyboard.press("Control+b"); await page.locator(".question").waitFor(); await page.waitForTimeout(250); await page.evaluate(() => document.querySelector(".transcript").scrollTo(0, 1e6)); await save("question")
await t.close(); process.exit(0)
