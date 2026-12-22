import { baseName, isImage, lines, said, shorten, tag } from "../shared/text.ts"
import type { FileChange, Json, Mode } from "../shared/types.ts"

/** Pictures arrive as base64 text. Those of saved sessions are kept as blobs, which take far less room. */
export interface Picture { name: string; media: string; data?: string; blob?: Blob; path?: string }
export interface Todo { id: string; text: string; active?: string; state: "pending" | "in_progress" | "completed" }
export interface Step { id: string; name: string; input: Json; output: string; result?: Json; done: boolean; failed: boolean; change?: FileChange; pictures: Picture[]; trail: string[] }

export type Item = { key: string } & (
  | { kind: "prompt"; text: string; pictures: Picture[]; uuid?: string; before?: string; time?: string }
  | { kind: "answer"; text: string; live: boolean; time?: string }
  | { kind: "steps"; steps: Step[] }
  | { kind: "visual" | "question" | "plan" | "findings"; step: Step }
  | { kind: "todos"; todos: Todo[] }
  | { kind: "changes"; files: FileChange[]; checkpoint?: string }
  | { kind: "note"; text: string; bad: boolean }
  | { kind: "divider"; text: string }
)
export type ItemOf<K extends Item["kind"]> = Extract<Item, { kind: K }>

export interface Ask { request: string; kind: "tool" | "question" | "plan" | "form"; body: Json }
export interface Background { id: string; name: string; state: string; note: string; began: number }
export interface Queued { id: string; text: string; pictures: Picture[] }

const edits = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"])
const special: Record<string, "question" | "plan" | "findings"> = { AskUserQuestion: "question", ExitPlanMode: "plan", ReportFindings: "findings" }
export const fileOf = (step: Step): string => step.input?.file_path ?? step.input?.notebook_path ?? ""

/** Tool names from connectors look like "mcp__server__do_thing". */
export function friendly(name: string) {
  const m = name.match(/^mcp__(.+?)__(.+)$/)
  if (!m) return name
  const words = m[2].replace(/[_-]+/g, " ")
  // A plugin and its connector often have the same name: plugin_parcels_parcels.
  return `${m[1].replace(/^claude_ai_|^plugin_/, "").replace(/^(.+)_\1$/, "$1").replace(/[_-]+/g, " ")}: ${words}`
}

export function describe(step: Step): string {
  const { name, input } = step, file = baseName(fileOf(step))
  switch (name) {
    case "Bash": case "PowerShell": return shorten(input?.description ?? input?.command ?? "Command", 140)
    case "Read": return `Read ${file}`
    case "Write": return `${step.change?.created || !step.done ? "Created" : "Wrote"} ${file}`
    case "Edit": case "MultiEdit": case "NotebookEdit": return `Edited ${file}`
    case "Grep": case "Glob": return `Searched for ${shorten(input?.pattern ?? "files", 90)}`
    case "WebSearch": return `Searched the web for ${shorten(input?.query ?? "", 90)}`
    case "WebFetch": try { return `Read ${new URL(input.url).hostname}` } catch { return "Read a web page" }
    case "Task": case "Agent": return `Agent: ${shorten(input?.description ?? "", 100)}`
    case "Skill": return `Used the ${input?.skill ?? input?.command ?? ""} skill`
    case "Thought": return shorten(String(input?.text ?? "").replace(/^[*#\s]+/, ""), 140)
    case "ToolSearch": return "Looked for tools"
    default: return friendly(name)
  }
}

/** What Claude is doing right now, for the line under the conversation. */
export function doing(name: string, input: Json): string {
  const file = baseName(input?.file_path ?? input?.notebook_path ?? "")
  switch (name) {
    case "Bash": case "PowerShell": return input?.description ? `${input.description}…` : "Running a command…"
    case "Read": return `Reading ${file}…`
    case "Write": return `Writing ${file}…`
    case "Edit": case "MultiEdit": case "NotebookEdit": return `Editing ${file}…`
    case "Grep": case "Glob": return "Searching files…"
    case "WebSearch": case "WebFetch": return "Looking on the web…"
    case "Task": case "Agent": return "Working with an agent…"
    case "mcp__ccreen__show_chart": return "Drawing a chart…"
    case "mcp__ccreen__show_visual": return "Drawing…"
    default: return `Using ${friendly(name)}…`
  }
}

/** One line for a run of steps, such as "Created app.ts, ran 2 commands". */
export function summary(steps: Step[]): string {
  if (steps.length === 1 && ["Bash", "PowerShell"].includes(steps[0].name) && steps[0].input?.description) return describe(steps[0])
  const of = (...names: string[]) => steps.filter((s) => names.includes(s.name))
  const files = (verb: string, list: Step[]) => { const names = new Set(list.map(fileOf)); return names.size === 0 ? "" : `${verb} ${names.size === 1 ? baseName([...names][0]) : `${names.size} files`}` }
  const times = (n: number, one: string, many: (n: number) => string) => (n === 0 ? "" : n === 1 ? one : many(n))
  const made = steps.filter((s) => s.name === "Write" && (s.change?.created || !s.done))
  const known = new Set(["Bash", "PowerShell", "Read", "Grep", "Glob", "WebSearch", "WebFetch", "Task", "Agent", "Thought", "Skill", "ToolSearch", "EnterPlanMode", ...edits])
  const parts = [
    files("created", made), files("edited", steps.filter((s) => edits.has(s.name) && !made.includes(s))),
    times(of("Bash", "PowerShell").length, "ran a command", (n) => `ran ${n} commands`), files("read", of("Read")),
    times(of("Grep", "Glob").length, "searched files", (n) => `searched files ${n} times`), times(of("WebSearch", "WebFetch").length, "used the web", (n) => `used the web ${n} times`),
    times(of("Task", "Agent").length, "used an agent", (n) => `used ${n} agents`), times(of("Skill").length, "used a skill", (n) => `used ${n} skills`),
    times(steps.filter((s) => !known.has(s.name)).length, "used a tool", (n) => `used ${n} tools`),
  ].filter(Boolean)
  const text = parts.join(", ") || (of("Thought").length ? "thought it through" : "looked around")
  return text[0].toUpperCase() + text.slice(1)
}

export function readChange(data: Json): FileChange | undefined {
  const path = data?.filePath
  if (!path || !Array.isArray(data.structuredPatch)) return
  if (!data.structuredPatch.length) {
    if (data.type !== "create" || typeof data.content !== "string") return
    const rows = lines(data.content).map((x) => "+" + x)
    return { path, rows, plus: rows.length, minus: 0, created: true }
  }
  const rows: string[] = []
  for (const h of data.structuredPatch) rows.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...(h.lines ?? []))
  return { path, rows, plus: rows.filter((x) => x[0] === "+").length, minus: rows.filter((x) => x[0] === "-").length, created: false }
}

/** Edits of the same file in one turn read as one change. */
export function mergeChanges(changes: FileChange[]): FileChange[] {
  const files = new Map<string, FileChange>()
  for (const c of changes) {
    const old = files.get(c.path)
    files.set(c.path, old ? { ...old, rows: [...old.rows, ...c.rows], plus: old.plus + c.plus, minus: old.minus + c.minus } : c)
  }
  return [...files.values()]
}

let keys = 0
const nextKey = () => `i${++keys}`
const picture = ({ source }: Json, name = "Image"): Picture => { const media = source.media_type ?? "image/png"; return { name, media, ...(source.bytes ? { blob: new Blob([source.bytes], { type: media }) } : { data: source.data }) } }
const isPicture = (block: Json) => block?.type === "image" && Boolean(block.source?.data || block.source?.bytes)

/**
 * One conversation. Live messages and saved transcripts go through the same code, so both look the same.
 * Items are replaced, never changed in place, which lets the view redraw only what is new.
 */
export class Conversation {
  items: Item[] = []
  activity = ""
  busy = false
  private over: Ask[] = []
  stopping = false
  began: number | null = null
  mode: Mode = "default"
  sessionId: string
  started = false
  asks: Ask[] = []
  tasks = new Map<string, Background>()
  outputs: string[] = []
  suggestion: string | null = null
  checkpoint?: string
  lastAnswer: string | null = null
  cost = 0
  reportsState = false
  problem: string | null = null
  /** Set when the CLI says that nobody is signed in. */
  signedOut = false

  private group: string | null = null
  private live: string | null = null
  private todo: string | null = null
  private places = new Map<string, string>()
  private changes: FileChange[] = []
  private lastReply?: string
  private spoke = false
  private thought = ""

  constructor(sessionId: string) { this.sessionId = sessionId }

  get waiting() { return this.asks.length > 0 }
  get empty() { return this.items.length === 0 }

  private add(item: { kind: Item["kind"] } & Record<string, unknown>): string {
    const key = nextKey()
    this.items = [...this.items, { key, ...item } as Item]
    return key
  }
  private replace(key: string, next: (item: Item) => Item) {
    const at = this.items.findLastIndex((x) => x.key === key)
    if (at >= 0) this.items = this.items.with(at, next(this.items[at]))
  }

  say(text: string) { this.activity = text }
  note(text: string, bad = false) { this.group = null; this.add({ kind: "note", text, bad }) }

  prompt(text: string, pictures: Picture[], extra: { uuid?: string; time?: string } = {}) {
    this.group = null
    this.suggestion = null
    return this.add({ kind: "prompt", text, pictures, before: this.lastReply, ...extra })
  }
  /** A message that could not be sent disappears again. */
  withdraw(key: string) { this.items = this.items.filter((x) => x.key !== key) }
  identify(key: string, uuid: string) { this.replace(key, (item) => ({ ...item, uuid }) as Item); this.checkpoint = uuid }

  private answer(text: string, time?: string) {
    this.group = null
    this.lastAnswer = text
    this.add({ kind: "answer", text, live: false, time })
  }

  // ---- Messages ----
  apply(m: Json, live: boolean) {
    switch (m?.type) {
      case "stream_event": if (!m.parent_tool_use_id) this.partial(m.event); break
      case "assistant": this.assistant(m, live); break
      case "user": this.user(m, live); break
      case "system": this.system(m); break
      case "result": this.finished(m); break
      case "prompt_suggestion": if (m.suggestion && !this.busy) this.suggestion = String(m.suggestion); break
      case "auth_status": if (m.error) this.problem = String(m.error); break
    }
  }

  private partial(e: Json) {
    if (e?.type === "message_start") this.live = null
    else if (e?.type === "content_block_start") {
      this.thought = ""
      this.live = null
      if (this.waiting) return
      if (e.content_block?.type === "thinking") this.say("Thinking…")
      else if (e.content_block?.type === "tool_use") this.say(doing(e.content_block.name ?? "", {}))
    } else if (e?.type === "content_block_delta") {
      if (e.delta?.type === "text_delta") {
        const text: string = e.delta.text ?? ""
        if (!this.live) {
          if (!text.trim()) return
          this.group = null
          this.live = this.add({ kind: "answer", text, live: true })
        } else this.replace(this.live, (item) => ({ ...(item as ItemOf<"answer">), text: (item as ItemOf<"answer">).text + text }))
        if (!this.waiting) this.say("Writing…")
      } else if (e.delta?.type === "thinking_delta") {
        this.thought += e.delta.thinking ?? ""
        const line = this.thought.split("\n").findLast((x) => x.trim())
        if (line && !this.waiting) this.say(shorten(line.replace(/^[*#\s]+|[*\s]+$/g, ""), 100))
      }
    }
  }

  private settle(text?: string) {
    if (!this.live) return
    this.replace(this.live, (item) => { const next = { ...(item as ItemOf<"answer">), live: false }; if (text !== undefined) next.text = text; this.lastAnswer = next.text; return next })
    this.live = null
  }

  private assistant(m: Json, live: boolean) {
    if (m.parent_tool_use_id) {
      // Work inside an agent is told on the step that started it.
      const call = m.message?.content?.find?.((b: Json) => b?.type === "tool_use")
      if (call) this.changeStep(m.parent_tool_use_id, (s) => ({ ...s, trail: [...s.trail, describe({ id: "", name: call.name, input: call.input, output: "", done: true, failed: false, pictures: [], trail: [] })].slice(-200) }))
      return
    }
    if (m.error === "authentication_failed" || (live && m.isApiErrorMessage)) {
      this.spoke = true
      this.problem = said(m.message?.content) ?? "The request failed."
      if (m.error === "authentication_failed") this.signedOut = true
      return
    }
    for (const block of m.message?.content ?? []) {
      if (block?.type === "text") {
        if (!block.text?.trim()) continue
        if (live && this.live) this.settle(block.text)
        else this.answer(block.text, m.timestamp)
        this.spoke = true
      } else if (block?.type === "thinking") {
        const text = String(block.thinking ?? "").trim()
        if (text) this.addStep({ id: `thought-${nextKey()}`, name: "Thought", input: { text }, output: "", done: true, failed: false, pictures: [], trail: [] })
      } else if (["tool_use", "server_tool_use", "mcp_tool_use"].includes(block?.type)) this.useTool(block, live)
    }
    if (m.uuid) this.lastReply = m.uuid
  }

  private useTool(block: Json, live: boolean) {
    const step: Step = { id: block.id ?? nextKey(), name: block.name ?? "Tool", input: block.input ?? {}, output: "", done: false, failed: false, pictures: [], trail: [] }
    if (live && !this.waiting) this.say(doing(step.name, step.input))
    if (step.name === "TodoWrite") return this.checklist((step.input.todos ?? []).map((t: Json, i: number) => ({ id: String(i), text: t.content ?? "", active: t.activeForm, state: t.status ?? "pending" })), true)
    if (step.name === "TaskCreate") return this.checklist([...this.todos(), { id: String(this.todos().length + 1), text: step.input.subject ?? "", active: step.input.activeForm, state: "pending" }], true)
    if (step.name === "TaskUpdate") {
      const { taskId, status } = step.input
      return this.checklist(this.todos().flatMap((t) => (t.id !== String(taskId) ? [t] : status === "deleted" ? [] : [{ ...t, state: status ?? t.state }])), false)
    }
    if (step.name === "TaskList" || step.name === "TaskGet") return
    const kind = step.name.startsWith("mcp__ccreen__") ? "visual" : special[step.name]
    if (!kind) return this.addStep(step)
    this.group = null
    this.places.set(step.id, this.add({ kind, step }))
  }

  private addStep(step: Step) {
    if (this.group) this.replace(this.group, (item) => ({ ...item, steps: [...(item as ItemOf<"steps">).steps, step] }) as Item)
    else this.group = this.add({ kind: "steps", steps: [step] })
    this.places.set(step.id, this.group)
  }
  private changeStep(id: string, next: (step: Step) => Step) {
    const place = this.places.get(id)
    if (place) this.replace(place, (item) => (item.kind === "steps" ? { ...item, steps: item.steps.map((s) => (s.id === id ? next(s) : s)) } : "step" in item ? { ...item, step: next(item.step) } : item))
  }

  private todos(): Todo[] { const item = this.items.findLast((x) => x.kind === "todos") as ItemOf<"todos"> | undefined; return item && this.todo === item.key ? item.todos : [] }
  private checklist(todos: Todo[], fresh: boolean) {
    if (this.todo && this.items.some((x) => x.key === this.todo)) this.replace(this.todo, (item) => ({ ...item, todos }) as Item)
    else if (fresh && todos.length) { this.group = null; this.todo = this.add({ kind: "todos", todos }) }
    const now = todos.find((t) => t.state === "in_progress")
    if (now && this.busy && !this.waiting) this.say(`${now.active ?? now.text}…`)
  }

  private result(result: Json, data: Json) {
    const content = result.content
    this.changeStep(result.tool_use_id, (step) => {
      const next: Step = { ...step, done: true, failed: result.is_error === true, result: step.name === "AskUserQuestion" ? data : undefined }
      next.output = typeof content === "string" ? content : (content ?? []).map((x: Json) => x?.text ?? (x?.type === "image" ? "" : `[${x?.type}]`)).filter(Boolean).join("\n")
      if (Array.isArray(content)) next.pictures = content.filter(isPicture).map((x: Json) => ({ ...picture(x, baseName(fileOf(step)) || "Image"), path: isImage(fileOf(step)) ? fileOf(step) : undefined }))
      const change = next.failed ? undefined : readChange(data)
      if (change) {
        next.change = change
        this.changes.push(change)
        this.outputs = [change.path, ...this.outputs.filter((x) => x !== change.path)]
      }
      return next
    })
  }

  private user(m: Json, live: boolean) {
    if (m.parent_tool_use_id) return
    const content = m.message?.content, parts: Json[] = Array.isArray(content) ? content : []
    for (const block of parts) if (block?.type === "tool_result") this.result(block, m.tool_use_result ?? m.toolUseResult)
    if (m.isMeta || m.isSynthetic || m.isCompactSummary) return
    const raw: string = typeof content === "string" ? content : (parts.find((p) => p?.type === "text")?.text ?? "")
    if (raw.startsWith("[Request interrupted")) return this.note("Stopped")
    if (raw.startsWith("<task-notification>")) return this.note(tag(raw, "summary") ?? "A background task finished")
    const printed = tag(raw, "local-command-stdout")
    // What you type is already on the screen. Live echoes only confirm commands such as /model.
    if (live) { if (!m.isReplay && printed) this.answer(printed); return }
    if (printed && !raw.startsWith("<command")) return this.note(shorten(printed, 300))
    const text = said(content), pictures = parts.filter(isPicture).map((p) => picture(p))
    if (text === null && !pictures.length) return
    this.endTurn()
    this.checkpoint = m.uuid
    this.prompt(text ?? "", pictures, { uuid: m.uuid, time: m.timestamp })
  }

  private system(m: Json) {
    switch (m.subtype) {
      case "init": this.sessionId = m.session_id ?? this.sessionId; this.started = true; break
      case "session_state_changed": this.reportsState = true; if (m.state === "idle") this.idle(); else this.working(); break
      case "status":
        if (m.permissionMode) this.mode = m.permissionMode
        if (m.status === "compacting") this.say("Summarizing earlier messages…")
        break
      case "api_retry": this.say(`Connection problem. Trying again (${m.attempt} of ${m.max_retries})…`); break
      case "compact_boundary": this.endTurn(); this.add({ kind: "divider", text: "Earlier messages were summarized" }); break
      case "permission_denied": this.note(m.message ?? `${m.tool_name} was not allowed`); break
      case "informational": case "notification": case "model_refusal_fallback": case "model_refusal_no_fallback": { const text = m.content ?? m.message ?? m.text; if (text) this.note(String(text)); break }
      case "local_command_output": case "local_command": if (m.content) this.answer(tag(m.content, "local-command-stdout") ?? m.content); break
      case "task_started": case "task_progress": this.background(m.task_id, { name: m.description, note: m.summary ?? m.last_tool_name }); break
      case "background_tasks_changed": {
        const alive = new Map<string, string>((m.tasks ?? []).map((t: Json) => [t.task_id, t.description]))
        for (const [id, name] of alive) this.background(id, { name })
        for (const task of this.tasks.values()) if (task.state === "running" && !alive.has(task.id)) this.background(task.id, { state: "completed" })
        break
      }
      case "task_notification": this.background(m.task_id, { state: m.status ?? "completed", note: m.summary }); if (m.summary) this.note(m.summary); break
    }
  }
  private background(id = "task", change: Partial<Background>) {
    const old = this.tasks.get(id) ?? { id, name: "Background task", state: "running", note: "", began: Date.now() }
    const clean = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined && v !== null))
    this.tasks = new Map(this.tasks).set(id, { ...old, ...clean })
  }

  // ---- Turns ----
  working() { if (this.busy) return; this.busy = true; this.began ??= Date.now(); this.suggestion = null; if (!this.activity) this.say("Working…") }

  private finished(m: Json) {
    this.settle()
    if (typeof m.total_cost_usd === "number") this.cost = m.total_cost_usd
    const bad = m.is_error === true || m.subtype !== "success", text = String(m.result ?? (m.errors ?? []).join("\n")).trim()
    // Some slash commands answer only in the result.
    if (!bad && !this.spoke && text) this.answer(text)
    else if (bad && !this.stopping && !this.spoke) this.problem = text ? shorten(text, 500) : "Claude Code stopped with an error."
    this.spoke = false
    this.over = this.asks
    this.endTurn()
    if (!this.reportsState) this.idle()
  }
  idle() {
    this.settle()
    this.endTurn()
    this.busy = this.stopping = false
    this.began = null
    // A request of the next turn can arrive before the news that this one has ended.
    this.asks = this.asks.filter((ask) => !this.over.includes(ask))
    this.over = []
    this.say("")
  }
  /** The process has ended, so nothing waits for an answer any more. */
  ended() { this.over = this.asks; this.idle() }
  endTurn() {
    this.settle()
    this.group = this.todo = null
    if (!this.busy || this.reportsState) this.items = this.items.map((item) => (item.kind === "steps" && item.steps.some((s) => !s.done) && !this.busy ? { ...item, steps: item.steps.map((s) => (s.done ? s : { ...s, done: true })) } : item))
    if (!this.changes.length) return
    this.add({ kind: "changes", files: mergeChanges(this.changes), checkpoint: this.checkpoint })
    this.changes = []
  }

  asked(request: string, body: Json) {
    const kind = body.subtype === "elicitation" ? "form" : body.tool_name === "AskUserQuestion" ? "question" : body.tool_name === "ExitPlanMode" ? "plan" : "tool"
    this.asks = [...this.asks.filter((a) => a.request !== request), { request, kind, body }]
    this.say(kind === "question" ? "Waiting for your answer" : "Waiting for your approval")
  }
  answered(request: string) {
    this.asks = this.asks.filter((a) => a.request !== request)
    if (!this.waiting && this.busy) this.say("Working…")
  }

  /** Take over what another conversation contains, for a copy or after reading a transcript again. */
  adopt(other: Conversation) {
    for (const name of ["items", "outputs", "checkpoint", "lastAnswer", "lastReply"] as const) (this as Json)[name] = (other as Json)[name]
    this.places = new Map(other.places)
    this.tasks = new Map(other.tasks)
  }

  toMarkdown() {
    return this.items.flatMap((item) => {
      if (item.kind === "prompt") return [`## You\n\n${item.text || "[image]"}`]
      if (item.kind === "answer") return [`## Claude\n\n${item.text}`]
      if (item.kind === "changes") return [`*Changed ${item.files.map((f) => baseName(f.path)).join(", ")}*`]
      return []
    }).join("\n\n") + "\n"
  }
}
