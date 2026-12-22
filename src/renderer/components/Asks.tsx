import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { destinations, type Destination, parseRule, proposedRule, ruleText } from "../../shared/rules.ts"
import { baseName, compare, connectorName, within } from "../../shared/text.ts"
import type { Json } from "../../shared/types.ts"
import { allow, type Chat, deny, reply, state, stop } from "../app.ts"
import { call } from "../bridge.ts"
import { type Ask, friendly } from "../conversation.ts"
import { highlight } from "../markdown.ts"
import { Button, GrowingText, IconButton } from "./basics.tsx"
import { Diff } from "./Diff.tsx"
import { Icon, stepIcon } from "./Icon.tsx"
import { Markdown } from "./Markdown.tsx"

type Props = { ask: Ask; chat: Chat }

/** Keys work without clicking first, but never while you write somewhere. */
function useKeys(chat: Chat, handle: (e: KeyboardEvent) => boolean | void) {
  const latest = useRef(handle)
  latest.current = handle
  useEffect(() => {
    // A key that was meant for something else must not answer a request that has just appeared.
    const since = performance.now()
    const listen = (e: KeyboardEvent) => {
      if (e.repeat || performance.now() - since < 500) return
      if (state.focused !== chat || state.modal || state.layer || state.dialogs.length || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const el = document.activeElement as HTMLElement | null
      const writing = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
      if (writing && !(el as HTMLTextAreaElement).dataset.keys && (el as HTMLTextAreaElement).value !== "") return
      if (writing && !(el as HTMLTextAreaElement).dataset.keys && e.key.length === 1 && !/^[1-9]$/.test(e.key)) return
      if (!writing && el?.closest(".xterm, webview")) return
      if (latest.current(e)) { e.preventDefault(); e.stopPropagation() }
    }
    addEventListener("keydown", listen, true)
    return () => removeEventListener("keydown", listen, true)
  }, [chat])
}

const More = ({ chat }: { chat: Chat }) => (chat.asks.length > 1 ? <span className="dim">1 of {chat.asks.length}</span> : null)

// ---- Permission ----
function heading(tool: string, input: Json, before: string | null): string {
  const file = baseName(input?.file_path ?? input?.notebook_path ?? "")
  switch (tool) {
    case "Bash": case "PowerShell": return "Run this command?"
    case "Write": return before === null ? `Create ${file}?` : `Replace ${file}?`
    case "Edit": case "MultiEdit": case "NotebookEdit": return `Edit ${file}?`
    case "Read": return `Read ${file}?`
    case "WebFetch": try { return `Read a page on ${new URL(input.url).hostname}?` } catch { return "Read a web page?" }
    case "WebSearch": return "Search the web?"
    case "Skill": return `Use the ${input?.skill ?? ""} skill?`
    case "EnterPlanMode": return "Plan first?"
    default: return tool.startsWith("mcp__") ? `Use ${friendly(tool)}?` : `Use ${tool}?`
  }
}

function RequestBody({ tool, input, before, path }: { tool: string; input: Json; before: string | null; path: string }) {
  const rows = useMemo(() => {
    if (tool === "Write") return compare(before ?? "", String(input.content ?? ""))
    if (tool === "Edit") return compare(String(input.old_string ?? ""), String(input.new_string ?? ""))
    if (tool === "MultiEdit") return (input.edits ?? []).flatMap((e: Json, i: number) => [...(i ? ["@@ -1 +1 @@"] : []), ...compare(String(e.old_string ?? ""), String(e.new_string ?? ""))])
    return null
  }, [tool, input, before])
  if (rows) return <div className="ask-scroll"><Diff rows={rows} path={path} limit={400} /></div>
  if (typeof input?.command === "string") return <pre className="command" tabIndex={0}><code dangerouslySetInnerHTML={{ __html: highlight(input.command, tool === "PowerShell" ? "powershell" : "bash") }} /></pre>
  const plain = input?.url ?? input?.query ?? input?.file_path
  if (typeof plain === "string") return <pre className="command">{plain}{input.prompt ? `\n\n${input.prompt}` : ""}</pre>
  const entries = Object.entries(input ?? {})
  if (!entries.length) return null
  return <dl className="fields">{entries.slice(0, 40).map(([key, value]) => <div key={key}><dt>{key.replace(/_/g, " ")}</dt><dd>{typeof value === "string" ? value : JSON.stringify(value, null, 1)}</dd></div>)}</dl>
}

/** What runs without asking from now on, and where that is remembered. You can change both. */
function AlwaysAllow({ ask, chat, close }: Props & { close: () => void }) {
  const [text, setText] = useState(() => ruleText(proposedRule(ask.body)))
  const [place, setPlace] = useState<Destination>("localSettings")
  const rule = parseRule(text), wide = rule && !rule.ruleContent && ["Bash", "PowerShell"].includes(rule.toolName)
  const save = () => rule && void reply(chat, ask, allow(ask, undefined, [{ type: "addRules", rules: [rule], behavior: "allow", destination: place }]))
  return (
    <div className="always">
      <label><span>Allow without asking</span><input autoFocus spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") { e.stopPropagation(); close() } }} aria-invalid={!rule} /></label>
      <p className={wide ? "warn" : "dim"}>{!rule ? "Write a tool name, with details in brackets if needed: Bash(npm test *)" : wide ? "This allows every command. Add the part you trust in brackets, for example Bash(npm test *)." : "A * at the end stands for anything that follows."}</p>
      <div className="places" role="radiogroup" aria-label="Where to remember it">{destinations.map((d) => <button key={d.id} type="button" role="radio" aria-checked={place === d.id} onClick={() => setPlace(d.id)}><b>{d.name}</b><span>{d.note}</span></button>)}</div>
      {place === "projectSettings" && <p className="dim">This session uses it right away. Later ones do once you have trusted the folder in Claude Code itself: run claude here in a terminal and confirm.</p>}
      <div className="ask-actions"><Button strong disabled={!rule} onClick={save}>Allow and remember</Button><Button onClick={close}>Back</Button></div>
    </div>
  )
}

function Permission({ ask, chat }: Props) {
  const { tool_name: tool, input = {}, description, decision_reason: reason, blocked_path: blocked } = ask.body
  const path: string = input.file_path ?? input.notebook_path ?? ""
  const outside = (x: string) => ![chat.cwd, ...chat.folders].some((folder) => within(x, folder))
  const [before, setBefore] = useState<string | null>(null)
  const [mode, setMode] = useState<"ask" | "always" | "no">("ask")
  const [note, setNote] = useState("")
  useEffect(() => { if (tool === "Write" && path) void call("files:open", path).then((f) => setBefore(f.text ?? (f.size ? "" : null))).catch(() => {}) }, [tool, path])
  const suggestions: Json[] = ask.body.permission_suggestions ?? [], toMode = suggestions.find((s) => s.type === "setMode"), folders = suggestions.find((s) => s.type === "addDirectories" && s.directories?.some((x: string) => outside(x)))
  const once = () => void reply(chat, ask, allow(ask))
  const no = () => void reply(chat, ask, note.trim() ? deny(`The user declined this and said: ${note.trim()}`) : deny("The user declined this. Ask what they would like instead, or continue without it.", false))
  useKeys(chat, (e) => {
    if (mode !== "ask") return
    if (e.key === "Enter") { once(); return true }
    if (e.key === "Escape") { no(); return true }
  })
  const editing = ["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(tool)
  return (
    <section className="ask" aria-label="Approval">
      <header><Icon name={tool.startsWith("mcp__") ? "Plug" : stepIcon(tool)} size={18} /><h2>{heading(tool, input, before)}</h2><More chat={chat} /></header>
      {(input.description || description) && <p>{input.description ?? description}</p>}
      {reason && <p className="dim">{typeof reason === "string" ? reason : reason.reason ?? ""}</p>}
      <RequestBody tool={tool} input={input} before={before} path={path} />
      {path && <p className="dim path">{path}</p>}
      {blocked && outside(blocked) && <p className="warn">This is outside the folders of this session: {blocked}</p>}
      {mode === "always" ? <AlwaysAllow ask={ask} chat={chat} close={() => setMode("ask")} /> : mode === "no" ? (
        <div className="decline"><GrowingText autoFocus value={note} change={setNote} placeholder="What should Claude do instead?" aria-label="What should Claude do instead?" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); no() } if (e.key === "Escape") { e.stopPropagation(); setMode("ask") } }} />
          <div className="ask-actions"><Button strong onClick={no}>Decline</Button><Button onClick={() => { void reply(chat, ask, deny("The user stopped here.", true)); void stop(chat) }}>Decline and stop</Button><Button onClick={() => setMode("ask")}>Back</Button></div></div>
      ) : (
        <div className="ask-actions">
          <Button strong onClick={once}>Allow once <kbd>↵</kbd></Button>
          {toMode && editing && <Button onClick={() => void reply(chat, ask, allow(ask, undefined, [toMode]))}>Allow all edits</Button>}
          {folders && <Button onClick={() => void reply(chat, ask, allow(ask, undefined, [folders]))}>Allow this folder</Button>}
          {!(editing && toMode) && <Button onClick={() => setMode("always")}>Always allow…</Button>}
          {editing && toMode && <Button onClick={() => setMode("always")}>More…</Button>}
          <Button onClick={() => setMode("no")}>Decline with a note…</Button>
          <span className="grow" /><Button onClick={no}>Decline <kbd>Esc</kbd></Button>
        </div>
      )}
    </section>
  )
}

// ---- Questions ----
interface Given { picked: string[]; other: string; note: string }
const none: Given = { picked: [], other: "", note: "" }

/** One question at a time, answered with the keyboard or the mouse. Choosing the only possible answer moves on by itself. */
function Questions({ ask, chat }: Props) {
  const questions: Json[] = ask.body.input?.questions ?? []
  const [at, setAt] = useState(0), [given, setGiven] = useState<Given[]>(() => questions.map(() => none)), [row, setRow] = useState(0)
  const other = useRef<HTMLTextAreaElement>(null)
  const q = questions[at] ?? { options: [] }, answer = given[at] ?? none, options: Json[] = q.options ?? [], last = at === questions.length - 1
  const previews = options.some((o) => o.preview), shown = options[Math.min(row, options.length - 1)]?.preview

  const finish = (all: Given[]) => {
    const answers: Record<string, string> = {}, annotations: Record<string, Json> = {}
    questions.forEach((x, i) => {
      const a = all[i], value = [...a.picked, a.other.trim()].filter(Boolean).join(", ")
      if (!value) return
      answers[x.question] = value
      const preview = !x.multiSelect && x.options.find((o: Json) => o.label === a.picked[0])?.preview
      if (preview || a.note.trim()) annotations[x.question] = { ...(preview ? { preview } : {}), ...(a.note.trim() ? { notes: a.note.trim() } : {}) }
    })
    if (!Object.keys(answers).length) return void reply(chat, ask, deny("The user skipped the questions. Continue with your best judgment and say what you assumed."))
    void reply(chat, ask, allow(ask, { ...ask.body.input, answers, ...(Object.keys(annotations).length ? { annotations } : {}) }))
  }
  const go = (to: number, all = given) => { if (to >= questions.length) return finish(all); setAt(Math.max(0, to)); setRow(0); (document.activeElement as HTMLElement)?.blur?.() }
  const change = (next: Partial<Given>) => { const all = given.with(at, { ...answer, ...next }); setGiven(all); return all }
  const pick = (i: number) => {
    const { label } = options[i]
    setRow(i)
    if (q.multiSelect) return void change({ picked: answer.picked.includes(label) ? answer.picked.filter((x) => x !== label) : [...answer.picked, label] })
    const all = change({ picked: [label], other: "" })
    setTimeout(() => go(at + 1, all), 140) // long enough to see what was chosen
  }
  const ready = answer.picked.length > 0 || answer.other.trim() !== ""
  useKeys(chat, (e) => {
    const typing = document.activeElement === other.current, n = Number(e.key)
    if (!typing && n >= 1 && n <= options.length) { pick(n - 1); return true }
    if (!typing && n === options.length + 1) { other.current?.focus(); setRow(options.length); return true }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const to = (row + (e.key === "ArrowDown" ? 1 : -1) + options.length + 1) % (options.length + 1)
      setRow(to)
      to === options.length ? other.current?.focus() : typing && other.current!.blur()
      return true
    }
    if (!typing && e.key === "ArrowLeft" && at > 0) { go(at - 1); return true }
    if (!typing && e.key === "ArrowRight" && ready) { go(at + 1); return true }
    if (!typing && e.key === " " && row < options.length) { pick(row); return true }
    if (e.key === "Enter" && !e.shiftKey) { if (typing || q.multiSelect) { if (ready) go(at + 1); else if (!typing && row < options.length) pick(row) } else row < options.length ? pick(row) : other.current?.focus(); return true }
    if (e.key === "Escape") { if (typing) { other.current!.blur(); setRow(0) } else go(at + 1, given); return true }
  })
  return (
    <section className="ask question" aria-label="Question">
      <header>
        <div className="grow">{q.header && <span className="chip">{q.header}</span>}<h2>{q.question}</h2></div>
        {questions.length > 1 && <span className="pager"><IconButton icon="ChevronLeft" label="Previous question" size={16} className="small" disabled={at === 0} onClick={() => go(at - 1)} /><span className="dim">{at + 1} of {questions.length}</span><IconButton icon="ChevronRight" label="Next question" size={16} className="small" disabled={last} onClick={() => go(at + 1)} /></span>}
        <IconButton icon="X" label="Skip all questions" size={16} className="small" onClick={() => finish(questions.map(() => none))} />
      </header>
      <div className={previews ? "with-preview" : ""}>
        <ul role={q.multiSelect ? "group" : "radiogroup"} aria-label={q.question}>
          {options.map((o, i) => {
            const on = answer.picked.includes(o.label)
            return (
              <li key={o.label}><button type="button" role={q.multiSelect ? "checkbox" : "radio"} aria-checked={on} className={i === row ? "current" : ""} onPointerMove={() => row !== i && setRow(i)} onFocus={() => setRow(i)} onClick={() => pick(i)}>
                {q.multiSelect ? <span className={`box ${on ? "done" : ""}`} aria-hidden="true" /> : <span className="number" aria-hidden="true">{i + 1}</span>}
                <span className="grow"><b>{o.label}</b>{o.description && <span>{o.description}</span>}</span>{on && !q.multiSelect && <Icon name="Check" size={16} />}
              </button></li>
            )
          })}
          <li className={`other ${row === options.length ? "current" : ""}`} onPointerMove={() => row !== options.length && setRow(options.length)} onClick={() => other.current?.focus()}>
            <span className="number" aria-hidden="true"><Icon name="Pencil" size={13} /></span>
            <OtherText box={other} value={answer.other} change={(value) => change({ other: value, ...(q.multiSelect || !value ? {} : { picked: [] }) })} focus={() => setRow(options.length)} />
          </li>
        </ul>
        {previews && <aside><div className="preview" aria-live="polite">{shown ? <pre>{shown.replace(/^```\w*\n|\n```$/g, "")}</pre> : <span className="dim">No preview for this one</span>}</div><input value={answer.note} placeholder="Add a note to your choice" aria-label="Note" onChange={(e) => change({ note: e.target.value })} /></aside>}
      </div>
      <footer><span className="dim keys"><kbd>↑</kbd><kbd>↓</kbd> to move, <kbd>{q.multiSelect ? "Space" : "↵"}</kbd> to choose</span><span className="grow" />
        <Button onClick={() => go(at + 1, given.with(at, none))}>Skip</Button>
        {(q.multiSelect || answer.other.trim() || (ready && !last)) && <Button strong disabled={!ready} onClick={() => go(at + 1)}>{last ? "Send" : "Next"}</Button>}
      </footer>
    </section>
  )
}
function OtherText({ box, value, change, focus }: { box: React.RefObject<HTMLTextAreaElement | null>; value: string; change: (v: string) => void; focus: () => void }) {
  useEffect(() => { const el = box.current; if (el) { el.style.height = "0"; el.style.height = `${Math.min(150, el.scrollHeight)}px` } }, [value, box])
  return <textarea ref={box} rows={1} data-keys="1" value={value} placeholder="Something else" aria-label="Something else" onFocus={focus} onChange={(e) => change(e.target.value)} />
}

// ---- Plan ----
function PlanAsk({ ask, chat }: Props) {
  const [text, setText] = useState("")
  const step = chat.items.findLast((x) => x.kind === "plan")
  const [plan, setPlan] = useState<string>(ask.body.input?.plan ?? (step?.kind === "plan" ? step.step.input?.plan : "") ?? "")
  // Newer versions keep the plan in a file and send only its name.
  const file: string | undefined = ask.body.input?.planFilePath ?? ask.body.input?.filePath
  useEffect(() => { if (!plan && file) void call("files:open", file).then((f) => f.text && setPlan(f.text)).catch(() => {}) }, [plan, file])
  const start = (mode: string) => void reply(chat, ask, allow(ask, undefined, [{ type: "setMode", mode, destination: "session" }]))
  const keep = () => void reply(chat, ask, deny(text.trim() ? `The user wants to keep planning and said: ${text.trim()}` : "The user wants to keep planning. Ask what to change."))
  return (
    <section className="ask plan-ask" aria-label="Plan">
      <header><Icon name="Map" size={18} /><h2>Start on this plan?</h2></header>
      <div className="ask-scroll tall">{plan ? <Markdown text={plan} chat={chat} /> : <p className="dim">The plan is described in the messages above.</p>}</div>
      <GrowingText value={text} change={setText} max={140} placeholder="To keep planning, say what to change" aria-label="What to change in the plan" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && text.trim()) { e.preventDefault(); keep() } }} />
      <div className="ask-actions">{text.trim() ? <Button strong onClick={keep}>Send and keep planning</Button> : <><Button strong onClick={() => start("acceptEdits")}>Start and accept edits</Button><Button onClick={() => start("default")}>Start and ask before edits</Button><Button onClick={keep}>Keep planning</Button></>}</div>
    </section>
  )
}

// ---- Forms from connectors ----
function Form({ ask, chat }: Props) {
  const q = ask.body, schema: Json = q.requested_schema ?? q.requestedSchema ?? {}, fields = Object.entries<Json>(schema.properties ?? {}), required: string[] = schema.required ?? [], url: string | undefined = q.url
  const [values, setValues] = useState<Record<string, Json>>(() => Object.fromEntries(fields.map(([name, f]) => [name, f.default ?? (f.type === "boolean" ? false : f.type === "array" ? [] : "")])))
  const [tried, setTried] = useState(false)
  const set = (name: string, value: Json) => setValues({ ...values, [name]: value })
  const missing = required.filter((name) => values[name] === "" || values[name] === undefined || (Array.isArray(values[name]) && !values[name].length))
  const choices = (f: Json): [string, string][] => (f?.oneOf ?? f?.anyOf)?.map((x: Json) => [String(x.const), String(x.title ?? x.const)]) ?? (f?.enum ?? []).map((x: Json, i: number) => [String(x), String(f.enumNames?.[i] ?? x)])
  const send = () => {
    if (url) return void reply(chat, ask, { action: "accept" })
    if (missing.length) return setTried(true)
    const content = Object.fromEntries(fields.flatMap(([name, f]) => (values[name] === "" ? [] : [[name, ["number", "integer"].includes(f.type) ? Number(values[name]) : values[name]]])))
    void reply(chat, ask, { action: "accept", content })
  }
  return (
    <section className="ask form" aria-label="Form">
      <header><Icon name="Plug" size={18} /><h2>{connectorName(q.mcp_server_name ?? q.server_name ?? "A connector")} {url ? "wants you to open a page" : "needs your input"}</h2></header>
      {q.message && <p>{q.message}</p>}
      {url && <><pre className="command">{url}</pre><Button onClick={() => void call("app:external", url)}>Open in browser</Button></>}
      {fields.map(([name, f]) => {
        const label = f.title ?? name, options = choices(f), many = f.type === "array" ? choices(f.items) : []
        if (f.type === "boolean") return <label key={name} className="check"><input type="checkbox" checked={values[name] === true} onChange={(e) => set(name, e.target.checked)} /><span>{label}{f.description && <small>{f.description}</small>}</span></label>
        return (
          <label key={name} className="field"><span>{label}{!required.includes(name) && <em> optional</em>}</span>{f.description && <small>{f.description}</small>}
            {many.length ? <span className="checks">{many.map(([id, text]) => <label key={id} className="check"><input type="checkbox" checked={values[name].includes(id)} onChange={(e) => set(name, e.target.checked ? [...values[name], id] : values[name].filter((x: string) => x !== id))} /><span>{text}</span></label>)}</span>
              : options.length ? <select value={values[name]} onChange={(e) => set(name, e.target.value)}><option value="">Choose…</option>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
              : <input type={["number", "integer"].includes(f.type) ? "number" : f.format === "email" ? "email" : f.format === "date" ? "date" : "text"} value={values[name]} onChange={(e) => set(name, e.target.value)} />}
          </label>
        )
      })}
      {tried && missing.length > 0 && <p className="bad" role="alert">Fill in {missing.map((name) => schema.properties[name].title ?? name).join(", ")}.</p>}
      <div className="ask-actions"><Button strong onClick={send}>{url ? "Done" : "Submit"}</Button><Button onClick={() => void reply(chat, ask, { action: "decline" })}>Decline</Button></div>
    </section>
  )
}

export function Asks({ chat }: { chat: Chat }): ReactNode {
  const ask = chat.asks[0]
  if (!ask) return null
  const props = { ask, chat, key: ask.request }
  return ask.kind === "question" ? <Questions {...props} key={ask.request} /> : ask.kind === "plan" ? <PlanAsk {...props} key={ask.request} /> : ask.kind === "form" ? <Form {...props} key={ask.request} /> : <Permission {...props} key={ask.request} />
}
