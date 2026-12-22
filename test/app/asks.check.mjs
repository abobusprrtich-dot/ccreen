import { execSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

/** Requests for permission, questions, plans, and the rules that remember what you decided. */
export default async function (launch) {
  const t = await launch("asks")
  const { page, dirs, check, send, idle, until } = t
  await until(() => window.app.cli?.signedIn)
  // The session is in a folder of a repository, not at its root. Outside Windows the CLI keeps personal rules at the root.
  const root = path.dirname(dirs.work); execSync("git init -q", { cwd: root })
  const requests = () => fs.readFileSync(path.join(dirs.work, "../requests.jsonl"), "utf8")
  const settle = () => page.waitForTimeout(560)

  // A rule of your own, remembered where you want it
  const bash = (command, description) => send(`use Bash ${JSON.stringify({ command, description })}`)
  await bash("mkdir first", "Make a folder")
  await page.locator(".ask").waitFor()
  check("nothing here is called outside", !(await page.locator(".ask").innerText()).includes("outside"))
  check("a command is shown in full with its reason", /Run this command\?[\s\S]*Make a folder[\s\S]*mkdir first/.test(await page.locator(".ask").innerText()))
  await page.getByRole("button", { name: "Always allow…" }).click()
  const rule = page.getByLabel("Allow without asking")
  await rule.fill("Bash")
  check("a very wide rule is pointed out", (await page.locator(".always .warn").innerText()).includes("allows every command"))
  await rule.fill("not a rule!")
  check("a rule that makes no sense cannot be saved", await page.getByRole("button", { name: "Allow and remember" }).isDisabled())
  await rule.fill("Bash(mkdir *)")
  await t.shot("always")
  await page.getByRole("radio", { name: /This folder, only for me/ }).click()
  await page.getByRole("button", { name: "Allow and remember" }).click()
  await idle()
  const local = path.join(process.platform === "win32" ? dirs.work : root, ".claude/settings.local.json")
  const written = async (kind, rule) => { for (let i = 0; i < 80; i++) { try { if (JSON.parse(fs.readFileSync(local, "utf8")).permissions[kind].includes(rule)) return true } catch {} await page.waitForTimeout(100) } return false }
  check("the rule is written where Claude Code looks", await written("allow", "Bash(mkdir *)"), fs.existsSync(local) ? fs.readFileSync(local, "utf8") : "no file")
  await bash("mkdir second", "Make another")
  await idle()
  check("what the rule covers runs without asking", fs.existsSync(path.join(dirs.work, "second")))

  // The same rules in Settings
  await t.press("Control+,")
  await page.getByRole("button", { name: "Permissions", exact: true }).click()
  await page.getByRole("radio", { name: "This folder" }).click()
  check("settings show the rule", await until(() => document.querySelector(".rule-kind code")?.textContent === "Bash(mkdir *)"))
  await page.getByLabel("New rule: Never").fill("Bash(mkdir third*)")
  await page.getByLabel("New rule: Never").press("Enter")
  await until(() => document.querySelectorAll(".rule-kind code").length === 2)
  await t.shot("rules")
  check("a refusal rule is saved next to it", (await written("deny", "Bash(mkdir third*)")) && (await written("allow", "Bash(mkdir *)")))
  await page.keyboard.press("Escape")
  await page.waitForTimeout(2500) // the CLI notices a changed settings file after a moment
  await bash("mkdir third", "Not allowed")
  await idle()
  check("a refusal rule wins", !fs.existsSync(path.join(dirs.work, "third")))

  // The CLI skips shared rules until it was told to trust the folder, and the app says so
  fs.mkdirSync(path.join(dirs.work, ".claude"), { recursive: true }); fs.writeFileSync(path.join(dirs.work, ".claude/settings.json"), JSON.stringify({ permissions: { allow: ["Bash(touch *)"] } }))
  await t.press("Control+n"); await send("say hello"); await idle()
  check("skipped shared rules are explained", await until(() => document.querySelector(".notice")?.textContent.includes("skips the shared")))
  await t.shot("shared-rules")
  await page.locator(".notice").getByRole("button", { name: "Open terminal" }).click()
  check("the way to trust the folder is one click", await until(() => document.querySelector(".xterm-rows")?.textContent.includes("claude"), null, 20000))
  await t.press("Control+j")

  // One question, answered with a key
  const ask = (questions) => send(`use AskUserQuestion ${JSON.stringify({ questions })}`)
  const option = (label, description, preview) => ({ label, description, ...(preview ? { preview } : {}) })
  await ask([{ question: "Which color?", header: "Color", multiSelect: false, options: [option("Red", "Warm"), option("Blue", "Cool")] }])
  await page.locator(".question").waitFor()
  await t.shot("question")
  check("the question takes the place of the message box", (await page.locator(".dock .composer").count()) === 0 && (await page.getByRole("radio").count()) === 2)
  await settle()
  await page.keyboard.press("2")
  await idle()
  check("a number answers it", requests().includes('\\"Which color?\\"=\\"Blue\\"') || /Which color\?[^}]{0,40}Blue/.test(requests()))
  check("the answer stays in the conversation", /Which color\?\s*Blue/.test(await page.locator(".answered").innerText()))

  // Several questions: many choices, a text of your own, previews and a note
  await ask([
    { question: "Which parts?", header: "Parts", multiSelect: true, options: [option("API", "Server"), option("UI", "Screens"), option("Docs", "Texts")] },
    { question: "Which name?", header: "Name", multiSelect: false, options: [option("Alpha", "First"), option("Beta", "Second")] },
    { question: "Which layout?", header: "Layout", multiSelect: false, options: [option("Grid", "Cards in rows", "+----+----+\n| A  | B  |\n+----+----+"), option("List", "One below the other", "- A\n- B")] },
  ])
  await page.locator(".question").waitFor()
  await settle()
  await page.keyboard.press("1")
  await page.keyboard.press("3")
  await t.shot("question-many")
  check("several answers can be chosen", (await page.locator('.question [aria-checked="true"]').count()) === 2 && (await page.locator(".pager").innerText()).includes("1 of 3"))
  await page.keyboard.press("Enter")
  await until(() => document.querySelector(".question h2").textContent === "Which name?")
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown")
  await page.keyboard.type("Gamma, of course")
  check("your own text is an answer too", (await page.getByLabel("Something else").inputValue()) === "Gamma, of course")
  await page.keyboard.press("Enter")
  await until(() => document.querySelector(".question h2").textContent === "Which layout?")
  check("a preview follows the choice", (await page.locator(".preview").innerText()).includes("| A  | B  |"))
  await page.getByRole("radio", { name: /List/ }).hover()
  check("and changes with it", (await page.locator(".preview").innerText()).includes("- A"))
  await page.getByLabel("Note").fill("keep it dense")
  await t.shot("question-preview")
  await page.getByRole("radio", { name: /List/ }).click()
  await idle()
  const all = requests()
  check("every answer arrives", ["API, Docs", "Gamma, of course", "List", "keep it dense"].every((x) => all.includes(x)), all.slice(-900))

  // Skipping
  await ask([{ question: "Skip me?", header: "Skip", multiSelect: false, options: [option("A", "a"), option("B", "b")] }])
  await page.locator(".question").waitFor()
  await page.getByRole("button", { name: "Skip", exact: true }).click()
  await idle()
  check("a question can be skipped", requests().includes("skipped the questions"))

  // Plans
  await page.locator(".composer textarea").press("Shift+Tab"); await page.locator(".composer textarea").press("Shift+Tab")
  await until(() => window.app.current.mode === "plan")
  // Claude writes the plan to a file that the CLI names, and then asks. Newer versions refuse a plan that is not in the file.
  await send("say planning"); await idle()
  const planFile = requests().match(/[^\s"`']*plans[\\/]+[\w-]+\.md/)[0].replace(/\\+/g, process.platform === "win32" ? "\\" : "/")
  const plan = async (text) => { fs.mkdirSync(path.dirname(planFile), { recursive: true }); fs.writeFileSync(planFile, text); await send("use ExitPlanMode {}") }
  await plan("# Plan\n\n1. Read the parser\n2. Change **one** thing\n\n| Step | Time |\n|---|---:|\n| Read | 5 |")
  await page.locator(".plan-ask").waitFor()
  await t.shot("plan")
  check("a plan is formatted", (await page.locator(".plan-ask li").count()) === 2 && (await page.locator(".plan-ask td").count()) === 2)
  await page.getByLabel("What to change in the plan").fill("add a test")
  await page.getByRole("button", { name: "Send and keep planning" }).click()
  await idle()
  check("changes to a plan arrive", requests().includes("wants to keep planning and said: add a test"))
  await plan("Do it")
  await page.getByRole("button", { name: "Start and accept edits" }).click()
  await idle()
  check("starting a plan changes the mode", await until(() => window.app.current.mode === "acceptEdits"))

  // A key that was meant for something else must not approve
  await page.locator(".composer textarea").press("Shift+Tab"); await page.locator(".composer textarea").press("Shift+Tab"); await page.locator(".composer textarea").press("Shift+Tab")
  await until(() => window.app.current.mode === "default")
  await bash("rmdir first", "Remove a folder")
  await page.locator(".ask").waitFor()
  await page.keyboard.press("Enter")
  await page.waitForTimeout(250)
  check("a key pressed too early does not approve", (await page.locator(".ask").count()) === 1 && fs.existsSync(path.join(dirs.work, "first")))
  await settle()
  await page.keyboard.press("Escape")
  await idle()
  check("Escape declines", fs.existsSync(path.join(dirs.work, "first")))
}
