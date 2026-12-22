import fs from "node:fs"
import path from "node:path"

/** Conversations with the real CLI: files, commands, undo, a queue, two sessions, rewinding and a restart. */
export default async function (launch) {
  const t = await launch("chat")
  const { page, dirs, check, send, idle, until } = t
  check("the CLI is found and signed in", await until(() => window.app.cli?.signedIn))
  check("models come from the CLI", await until(() => window.app.models.length >= 3))
  await t.shot("home")

  const file = path.join(dirs.work, "hello.txt")
  await send(`use Write ${JSON.stringify({ file_path: file, content: "one\ntwo\n" })}`)
  await page.locator(".ask").waitFor()
  check("a new file is shown before it is written", (await page.locator(".ask").innerText()).includes("Create hello.txt?") && (await page.locator(".ask .diff .add").count()) === 2 && !fs.existsSync(file))
  await t.shot("approval")
  await page.waitForTimeout(550)
  await page.locator(".composer textarea").press("Enter")
  await idle()
  check("Enter allows it once", fs.existsSync(file) && fs.readFileSync(file, "utf8").replace(/\r/g, "") === "one\ntwo\n")
  check("the change card counts", (await page.locator(".card.changes").innerText()).includes("Created hello.txt") && (await page.locator(".card.changes header").innerText()).includes("+2"))
  check("the answer is there", (await page.locator(".answer").last().innerText()).includes("Finished the task."))
  check("the context is read", await until(() => window.app.current.context?.totalTokens > 0))
  check("connectors are read without the app’s own", await until(() => Array.isArray(window.app.current.servers) && !window.app.current.servers.some((s) => s.name === "ccreen")))

  // Undo
  const second = path.join(dirs.work, "second.txt")
  await send(`use Write ${JSON.stringify({ file_path: second, content: "x" })}`)
  await page.getByRole("button", { name: "Allow once" }).click()
  await idle()
  check("only the newest card offers Undo", (await page.locator(".card.changes").count()) === 2 && (await page.getByRole("button", { name: "Undo", exact: true }).count()) === 1)
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await page.getByRole("button", { name: "Put back" }).click()
  check("Undo removes the new file and keeps the earlier one", (await until(() => window.app.current.items.at(-1).text?.startsWith("Put "))) && !fs.existsSync(second) && fs.existsSync(file))

  // Decline with a note
  await send(`use Bash ${JSON.stringify({ command: "echo yes > ran.txt", description: "Create a marker" })}`)
  await page.getByRole("button", { name: "Decline with a note…" }).click()
  await page.getByLabel("What should Claude do instead?").fill("use another name")
  await page.getByRole("button", { name: "Decline", exact: true }).click()
  await idle()
  check("a declined command does not run and the note arrives", !fs.existsSync(path.join(dirs.work, "ran.txt")) && fs.readFileSync(path.join(dirs.work, "../requests.jsonl"), "utf8").includes("use another name"))

  // Queue, steer, stop
  await send(`slowly ${"slow ".repeat(120)}`)
  await until(() => window.app.current.items.at(-1).live)
  await send("say queued answer")
  check("a message waits while Claude works", await until(() => document.querySelectorAll(".queue li").length === 1))
  await t.press("Control+n")
  check("another session starts beside running work", await until(() => window.app.current.empty && window.app.chats.length === 2))
  await send("say second session")
  check("both sessions work at the same time", await until(() => window.app.chats.every((c) => c.busy || c.lastAnswer?.includes("second"))))
  check("the second one answers", await until(() => window.app.current.lastAnswer === "second session"))
  check("the queue runs in the background", await until(() => window.app.chats[0].lastAnswer === "queued answer" && !window.app.chats[0].busy))
  check("finished work in the background is marked", await until(() => window.app.chats[0].unread === true) && (await page.locator(".session .dot.good").count()) === 1)
  await page.locator(".session", { hasText: "use Write" }).first().click()
  await send(`slowly ${"slow ".repeat(200)}`)
  await until(() => window.app.current.items.at(-1).live)
  check("a growing answer stays in view", await page.evaluate(() => { const e = document.querySelector(".transcript"); return e.scrollHeight - e.scrollTop - e.clientHeight < 60 }))
  await page.keyboard.press("Escape")
  await idle()
  check("Escape stops the task", await page.evaluate(() => { const a = window.app.current.items.findLast((x) => x.kind === "answer"); return a.text.length < 900 && !a.live }))

  // Edit an earlier message
  const before = await page.evaluate(() => ({ id: window.app.current.sessionId, items: window.app.current.items.length }))
  const bubble = page.locator(".item.is-prompt").nth(1)
  await bubble.hover()
  await bubble.getByRole("button", { name: "Edit and continue from here" }).click()
  await until(() => window.app.current.fork && document.querySelector(".composer textarea")?.value.includes("second.txt"))
  await page.locator(".composer textarea").fill("say from the past")
  await page.locator(".composer textarea").press("Enter")
  await idle()
  const after = await page.evaluate(() => ({ id: window.app.current.sessionId, prompts: window.app.current.items.filter((x) => x.kind === "prompt").length, answer: window.app.current.lastAnswer }))
  check("rewinding continues in a copy", after.id !== before.id && after.prompts === 2 && after.answer === "from the past", JSON.stringify(after))

  // Commands, model, mode, language
  await t.press("Control+m")
  await page.getByRole("menuitem", { name: /^Sonnet/ }).first().click()
  await until(() => window.app.current.model === "sonnet")
  await page.locator(".composer textarea").press("Shift+Tab")
  check("the mode changes with the keyboard", await until(() => window.app.current.mode === "acceptEdits"))
  await send(`use Write ${JSON.stringify({ file_path: path.join(dirs.work, "third.txt"), content: "x" })}`)
  await idle()
  check("accepted edits do not ask", fs.existsSync(path.join(dirs.work, "third.txt")), JSON.stringify(await page.evaluate(() => [window.app.current.mode, window.app.current.asks.length, window.app.notices, window.app.current.items.slice(-3)])))
  const applied = await page.evaluate(() => window.ccreen.invoke("engine:control", window.app.current.key, { subtype: "get_settings" }))
  check("model reaches the running session", String(applied.applied?.model).includes("sonnet"), JSON.stringify(applied.applied))
  await send("/compact")
  await idle()
  check("a session can be compacted", (await page.locator(".divider").count()) >= 1)

  // Side chat
  await t.press("Control+;")
  await page.getByLabel("Side question").fill("say aside")
  await page.getByLabel("Side question").press("Enter")
  check("the side chat answers without changing the session", (await until(() => window.app.current.aside[0]?.reply)) && !(await page.evaluate(() => window.app.current.items.some((x) => x.text?.includes("aside")))))
  await t.shot("side")
  // ---- Writing ----
  const box = page.locator(".composer textarea").first()
  await t.press("Control+n"); await send("say again"); await idle()
  // The same text once more, with Enter before the screen was drawn again
  await box.focus()
  await page.evaluate(() => { document.execCommand("insertText", false, "say again"); document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true })) })
  check("a message is sent however fast Enter follows", await until(() => window.app.current.items.filter((i) => i.kind === "prompt").length === 2 && !window.app.current.busy))
  const place = () => page.evaluate(() => { const el = document.activeElement; return `${el.value.slice(0, el.selectionStart)}|${el.value.slice(el.selectionStart)}` })
  await box.fill("abcdef"); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("Delete"); await page.waitForTimeout(60)
  check("the cursor stays where you delete", (await place()) === "abc|ef", await place())
  await box.fill("")
  await t.press("Control+,"); await page.locator(".modal").getByRole("button", { name: "Account", exact: true }).click()
  const name = page.getByLabel("Your name")
  await name.fill("Sam"); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); await page.keyboard.type("xy"); await page.waitForTimeout(60)
  check("and where you type in Settings", (await place()) === "Sxy|am", await place())
  await page.keyboard.press("Escape")
  await t.close()
}
