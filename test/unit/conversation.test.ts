import assert from "node:assert/strict"
import test from "node:test"
import { Conversation, type ItemOf, mergeChanges, type Step, summary } from "../../src/renderer/conversation.ts"

const assistant = (...content: object[]) => ({ type: "assistant", uuid: "a", message: { id: "m", content } })
const text = (value: string) => ({ type: "text", text: value })
const use = (id: string, name: string, input: object) => ({ type: "tool_use", id, name, input })
const result = (id: string, content: unknown, data?: object) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] }, tool_use_result: data })
const kinds = (c: Conversation) => c.items.map((x) => x.kind)

test("a streamed answer keeps its place when the finished text arrives", () => {
  const c = new Conversation("s")
  c.apply({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } }, true)
  for (const part of ["Hel", "lo"]) c.apply({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: part } } }, true)
  const { key } = c.items[0]
  assert.equal((c.items[0] as ItemOf<"answer">).text, "Hello")
  c.apply(assistant(text("Hello!")), true)
  assert.equal(c.items.length, 1)
  assert.deepEqual({ key: c.items[0].key, live: (c.items[0] as ItemOf<"answer">).live, text: c.lastAnswer }, { key, live: false, text: "Hello!" })
})

test("steps form groups that an answer ends", () => {
  const c = new Conversation("s")
  c.apply(assistant(use("1", "Read", { file_path: "/p/a.ts" }), use("2", "Read", { file_path: "/p/b.ts" })), false)
  c.apply(result("1", "x"), false)
  c.apply(assistant(text("Done"), use("3", "Bash", { command: "ls" })), false)
  assert.deepEqual(kinds(c), ["steps", "answer", "steps"])
  assert.equal(summary((c.items[0] as ItemOf<"steps">).steps), "Read 2 files")
  assert.equal((c.items[0] as ItemOf<"steps">).steps[0].done, true)
})

test("edits become one change card at the end of the turn", () => {
  const c = new Conversation("s")
  c.prompt("go", [], { uuid: "u1" })
  c.checkpoint = "u1"
  const patch = { filePath: "/p/a.ts", structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines: ["-a", "+b", "+c"] }] }
  c.apply(assistant(use("1", "Edit", { file_path: "/p/a.ts" })), true)
  c.apply(result("1", "ok", patch), true)
  c.apply(assistant(use("2", "Edit", { file_path: "/p/a.ts" })), true)
  c.apply(result("2", "ok", patch), true)
  c.apply({ type: "result", subtype: "success", result: "" }, true)
  const card = c.items.at(-1) as ItemOf<"changes">
  assert.equal(card.kind, "changes")
  assert.deepEqual([card.files.length, card.files[0].plus, card.files[0].minus, card.checkpoint], [1, 4, 2, "u1"])
  assert.deepEqual(c.outputs, ["/p/a.ts"])
})

test("charts, questions, plans and findings stand on their own", () => {
  const c = new Conversation("s")
  c.apply(assistant(use("1", "mcp__ccreen__show_chart", { title: "t" }), use("2", "AskUserQuestion", { questions: [] }), use("3", "ExitPlanMode", { plan: "x" }), use("4", "ReportFindings", { findings: [] })), true)
  assert.deepEqual(kinds(c), ["visual", "question", "plan", "findings"])
  c.apply(result("2", "ok", { answers: { a: "b" } }), true)
  assert.deepEqual((c.items[1] as { step: Step }).step.result, { answers: { a: "b" } })
})

test("a checklist is updated in place", () => {
  const c = new Conversation("s")
  c.busy = true
  c.apply(assistant(use("1", "TaskCreate", { subject: "One", activeForm: "Doing one" })), true)
  c.apply(assistant(use("2", "TaskCreate", { subject: "Two" })), true)
  c.apply(assistant(use("3", "TaskUpdate", { taskId: "1", status: "in_progress" })), true)
  assert.deepEqual(kinds(c), ["todos"])
  assert.deepEqual((c.items[0] as ItemOf<"todos">).todos.map((t) => t.state), ["in_progress", "pending"])
  assert.equal(c.activity, "Doing one…")
})

test("saved prompts hide reminders and show commands the way they were typed", () => {
  const c = new Conversation("s")
  c.apply({ type: "user", uuid: "1", message: { content: "<system-reminder>secret</system-reminder>Hi" } }, false)
  c.apply({ type: "user", uuid: "2", message: { content: "<command-name>/review</command-name>\n<command-args>main</command-args>" } }, false)
  c.apply({ type: "user", uuid: "3", isMeta: true, message: { content: "hidden" } }, false)
  assert.deepEqual(c.items.map((x) => (x as ItemOf<"prompt">).text), ["Hi", "/review main"])
})

test("requests are waiting until they are answered", () => {
  const c = new Conversation("s")
  c.working()
  c.asked("r1", { subtype: "can_use_tool", tool_name: "Bash" })
  c.asked("r2", { subtype: "can_use_tool", tool_name: "AskUserQuestion" })
  assert.deepEqual(c.asks.map((a) => a.kind), ["tool", "question"])
  c.answered("r1"); c.answered("r2")
  assert.equal(c.waiting, false)
  assert.equal(c.activity, "Working…")
})

test("a request survives late news about the turn before it", () => {
  const c = new Conversation("s"), state = (state: string) => c.apply({ type: "system", subtype: "session_state_changed", state }, true), result = () => c.apply({ type: "result", subtype: "success", result: "" }, true)
  state("running"); c.asked("old", { subtype: "can_use_tool", tool_name: "Bash" }); result()
  c.working(); c.asked("new", { subtype: "can_use_tool", tool_name: "Bash" }); state("idle")
  assert.deepEqual(c.asks.map((a) => a.request), ["new"], "the old one is over, the new one waits")
  c.ended()
  assert.equal(c.waiting, false, "nothing waits once the process is gone")
})
test("changes of one file are merged", () => {
  const one = { path: "a", rows: ["+x"], plus: 1, minus: 0, created: true }
  assert.deepEqual(mergeChanges([one, { ...one, created: false }, { ...one, path: "b" }]).map((f) => [f.path, f.plus, f.created]), [["a", 2, true], ["b", 1, true]])
})
