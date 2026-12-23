import { memo, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import { baseName, lasted, shorten } from "../../shared/text.ts"
import type { FileChange, Json } from "../../shared/types.ts"
import { attempt, type Chat, loadEarlier, openTab, openTarget, rewind, state, undo, useApp, useChat } from "../app.ts"
import { describe, fileOf, type Item, type ItemOf, type Picture, type Step, summary, type Todo } from "../conversation.ts"
import { pictureUrl } from "../pictures.ts"
import { Chart, readChart } from "./Chart.tsx"
import { CopyButton, Counts, IconButton } from "./basics.tsx"
import { Diff } from "./Diff.tsx"
import { Drawing } from "./Drawing.tsx"
import { fileIcon, Icon, stepIcon } from "./Icon.tsx"
import { Markdown } from "./Markdown.tsx"

const source = pictureUrl
const showPicture = (p: Picture) => openTab({ kind: "image", title: p.name, path: p.path, picture: p })
export const Thumb = ({ picture, size = "small" }: { picture: Picture; size?: string }) => <button type="button" className={`thumb ${size}`} aria-label={`Open ${picture.name}`} onClick={() => showPicture(picture)} style={{ backgroundImage: `url("${source(picture)}")` }} />

/** A small picture that grows while the pointer rests on it. The large one never covers the small one. */
function PeekThumb({ picture, at, of }: { picture: Picture; at: number; of: number }) {
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const enter = (el: HTMLElement) => { const r = el.getBoundingClientRect(), left = Math.max(12, Math.min(innerWidth - 372, r.left + r.width / 2 - 180)); setPlace(r.top > 330 ? { left, bottom: innerHeight - r.top + 8 } : { left, top: r.bottom + 8 }) }
  return <span onPointerEnter={(e) => enter(e.currentTarget)} onPointerLeave={() => setPlace(null)}><Thumb picture={picture} />{place && <span className="peek" style={place}><img src={source(picture)} alt="" /><span><b>{picture.name}</b>{of > 1 && <em>{at} of {of}</em>}</span></span>}</span>
}

function StepRow({ step, chat }: { step: Step; chat: Chat }) {
  const [open, setOpen] = useState(false)
  const input = step.name === "Thought" ? "" : typeof step.input?.command === "string" ? step.input.command : step.input && Object.keys(step.input).length ? JSON.stringify(step.input, null, 2) : ""
  return (
    <li className="step">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={stepIcon(step.name)} size={16} /><span className="grow">{describe(step)}</span>
        {step.change && <span className="counts"><Counts {...step.change} /></span>}{step.failed && <span className="failed">Failed</span>}{!step.done && chat.busy && <span className="dim">Running</span>}
      </button>
      {open && (
        <div className="step-body">
          {step.name === "Thought" ? <div className="thought"><Markdown text={step.input.text} chat={chat} /></div> : <>
            {step.change ? <Diff rows={step.change.rows} path={step.change.path} limit={120} /> : <>
              {step.name === "Read" ? <button type="button" className="quiet" onClick={() => void attempt(() => openTarget(chat, fileOf(step)))}>Open {baseName(fileOf(step))}</button> : input && <pre className="output input">{input}</pre>}
              {step.trail.length > 0 && <ol className="trail">{step.trail.map((t, i) => <li key={i}>{t}</li>)}</ol>}
              {step.output && step.name !== "Read" && <pre className={`output ${step.failed ? "bad" : ""}`}>{step.output.length > 20000 ? `${step.output.slice(0, 20000)}\n… ${(step.output.length - 20000).toLocaleString("en-US")} more characters` : step.output}</pre>}
            </>}
            {step.pictures.length > 0 && <div className="pictures">{step.pictures.map((p, i) => <Thumb key={i} picture={p} size="large" />)}</div>}
          </>}
        </div>
      )}
    </li>
  )
}

function Steps({ item, chat }: { item: ItemOf<"steps">; chat: Chat }) {
  const { view } = state.settings
  const [open, setOpen] = useState(view === "verbose")
  useEffect(() => setOpen(view === "verbose"), [view])
  const { steps } = item
  if (view === "focus") return null
  const thoughts = view === "thinking" ? steps.filter((s) => s.name === "Thought") : [], rest = view === "thinking" ? steps.filter((s) => s.name !== "Thought") : steps
  const plus = steps.reduce((n, s) => n + (s.change?.plus ?? 0), 0), minus = steps.reduce((n, s) => n + (s.change?.minus ?? 0), 0), pictures = steps.flatMap((s) => s.pictures)
  return <>
    {thoughts.map((s) => <div key={s.id} className="thought open"><Markdown text={s.input.text} chat={chat} /></div>)}
    {rest.length > 0 && (
      <div className="steps">
        <div className="steps-head">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><span className="grow">{summary(rest)}</span><Counts plus={plus} minus={minus} />{rest.findLast((s) => s.name !== "Thought")?.failed && <span className="failed">Failed</span>}<Icon name={open ? "ChevronDown" : "ChevronRight"} size={15} /></button>
          {pictures.length > 0 && <span className="peeks">{pictures.length > 3 && <em>+{pictures.length - 3}</em>}{pictures.slice(-3).map((p, i) => <PeekThumb key={i} picture={p} at={pictures.length - Math.min(3, pictures.length) + i + 1} of={pictures.length} />)}</span>}
        </div>
        {open && <ul>{rest.map((s) => <StepRow key={s.id} step={s} chat={chat} />)}</ul>}
      </div>
    )}
  </>
}

function Changes({ item, chat, newest }: { item: ItemOf<"changes">; chat: Chat; newest: boolean }) {
  const [all, setAll] = useState(false)
  const { files } = item, plus = files.reduce((n, f) => n + f.plus, 0), minus = files.reduce((n, f) => n + f.minus, 0), most = Math.max(1, ...files.map((f) => f.plus + f.minus))
  const verb = files.every((f) => f.created) ? "Created" : files.every((f) => !f.created) ? "Edited" : "Changed"
  const bar = (f: FileChange) => { const full = 70 * Math.max(0.08, (f.plus + f.minus) / most), share = f.plus + f.minus ? f.plus / (f.plus + f.minus) : 1; return <span className="bar" title={`+${f.plus} −${f.minus}`}><i className="good" style={{ width: full * share }} /><i className="bad" style={{ width: full * (1 - share) }} /></span> }
  return (
    <section className="card changes" aria-label="Changed files">
      <header><span className="grow">{verb} {files.length === 1 ? baseName(files[0].path) : `${files.length} files`} <Counts plus={plus} minus={minus} /></span>
        {/* Undo goes back to a message, so only the newest card offers it. */}
        {newest && item.checkpoint && <button type="button" className="quiet" title="Put these files back to how they were before your message" onClick={() => void undo(chat, item.checkpoint!)}>Undo</button>}
      </header>
      <ul>{files.slice(0, all ? 500 : 3).map((f) => <li key={f.path}><button type="button" title={f.path} aria-label={`${baseName(f.path)}, ${f.plus} added, ${f.minus} removed`} onClick={() => openTab({ kind: "diff", title: baseName(f.path), path: f.path, rows: f.rows })}><Icon name={fileIcon(f.path)} size={15} /><span className="grow">{baseName(f.path)}</span>{bar(f)}</button></li>)}</ul>
      {files.length > 3 && <button type="button" className="quiet more" onClick={() => setAll(!all)}>{all ? "Show less" : `Show ${files.length - 3} more`}</button>}
    </section>
  )
}

function Prompt({ item, chat, busy }: { item: ItemOf<"prompt">; chat: Chat; busy: boolean }) {
  const [all, setAll] = useState(false)
  const long = item.text.length > 1800 || item.text.split("\n").length > 24
  return (
    <div className="prompt">
      {item.pictures.length > 0 && <div className="pictures">{item.pictures.map((p, i) => <Thumb key={i} picture={p} size="large" />)}</div>}
      {item.text && <div className={`bubble ${long && !all ? "cut" : ""}`}>{item.text}</div>}
      {long && <button type="button" className="quiet" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}
      <div className="under">
        {item.time && <time dateTime={item.time} title={new Date(item.time).toLocaleString()}>{new Date(item.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>}
        <CopyButton text={() => item.text} label="Copy message" size={15} className="small" />
        {chat.started && <IconButton icon="Pencil" label="Edit and continue from here" size={15} className="small" disabled={busy} onClick={() => rewind(chat, item)} />}
        {item.uuid && <IconButton icon="Undo2" label="Put files back to how they were here" size={15} className="small" disabled={busy} onClick={() => void undo(chat, item.uuid!)} />}
      </div>
    </div>
  )
}

function Answered({ step }: { step: Step }) {
  const answers: Record<string, string> = step.result?.answers ?? {}, questions: Json[] = step.input?.questions ?? []
  if (!step.done) return null
  return (
    <section className="card answered" aria-label="Your answers">
      {questions.map((q, i) => { const value = answers[q.question]; return <div key={i}><span className="dim">{q.question}</span><b>{value ? value : step.failed || !step.result ? "Not answered" : "Skipped"}</b></div> })}
    </section>
  )
}

function Checklist({ todos }: { todos: Todo[] }) {
  const [open, setOpen] = useState(true), done = todos.filter((t) => t.state === "completed").length
  return (
    <section className="card todos" aria-label="Task list">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><span className="grow">{done === todos.length ? "All tasks done" : todos.find((t) => t.state === "in_progress")?.text ?? "Tasks"}</span><span className="dim">{done} of {todos.length}</span><Icon name={open ? "ChevronDown" : "ChevronRight"} size={15} /></button>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={todos.length} aria-valuenow={done}><i style={{ width: `${(done / Math.max(1, todos.length)) * 100}%` }} /></div>
      {open && <ul>{todos.map((t) => <li key={t.id} className={t.state}><span className="mark" aria-hidden="true">{t.state === "completed" && <Icon name="Check" size={12} strokeWidth={3} />}</span><span>{t.text}</span></li>)}</ul>}
    </section>
  )
}

const severity: Record<string, [string, string]> = { important: ["bad", "Important"], pre_existing: ["warn", "Was there before"], nit: ["dim", "Minor"] }
function Findings({ step, chat }: { step: Step; chat: Chat }) {
  const list: Json[] = step.input?.findings ?? []
  return (
    <section className="card findings" aria-label="Review findings">
      <header><span className="grow">{list.length === 0 ? "The review found no problems" : list.length === 1 ? "1 finding" : `${list.length} findings`}</span>{step.input?.level && <span className="dim">{step.input.level} effort</span>}</header>
      <ul>{list.map((f, i) => (
        <li key={i}><details><summary><Icon name="ChevronRight" size={14} /><span className="grow">{f.short_summary ?? shorten(f.summary ?? "", 90)}</span>{f.outcome && <span className="dim">{String(f.outcome).replace(/_/g, " ")}</span>}{severity[f.severity] && <span className={severity[f.severity][0]}>{severity[f.severity][1]}</span>}</summary>
          <p>{f.summary}</p>{f.failure_scenario && <p className="dim">{f.failure_scenario}</p>}<button type="button" className="quiet" onClick={() => void attempt(() => openTarget(chat, f.line ? `${f.file}:${f.line}` : f.file))}>{f.file}{f.line ? `:${f.line}` : ""}</button></details></li>
      ))}</ul>
    </section>
  )
}

function Visual({ step }: { step: Step }) {
  if (step.failed) return null
  if (step.name.endsWith("show_visual")) return typeof step.input?.html === "string" ? <Drawing title={step.input.title ?? ""} html={step.input.html} source={step.input.html} /> : null
  const spec = readChart(step.input)
  return spec ? <Chart spec={spec} /> : null
}

const Entry = memo(function Entry({ item, chat, newest, busy }: { item: Item; chat: Chat; newest: boolean; busy: boolean; view: string }): ReactNode {
  switch (item.kind) {
    case "prompt": return <Prompt item={item} chat={chat} busy={busy} />
    case "answer": return <div className="answer"><Markdown text={item.text} live={item.live} chat={chat} />{!item.live && <div className="under"><CopyButton text={() => item.text} label="Copy answer" size={15} className="small" /></div>}</div>
    case "steps": return <Steps item={item} chat={chat} />
    case "visual": return <Visual step={item.step} />
    case "question": return <Answered step={item.step} />
    case "plan": return item.step.input?.plan ? <section className="card plan" aria-label="Plan"><header><Icon name="Map" size={16} /><span className="grow">Plan</span>{item.step.done && <span className="dim">{item.step.failed ? "Not started" : "Approved"}</span>}<CopyButton text={() => item.step.input.plan} label="Copy the plan" className="small" size={15} /></header><Markdown text={item.step.input.plan} chat={chat} /></section> : null
    case "findings": return <Findings step={item.step} chat={chat} />
    case "todos": return <Checklist todos={item.todos} />
    case "changes": return <Changes item={item} chat={chat} newest={newest} />
    case "note": return <p className={`note ${item.bad ? "bad" : ""}`}>{item.text}</p>
    case "divider": return <div className="divider"><span>{item.text}</span></div>
  }
})

export function Status({ chat }: { chat: Chat }) {
  useApp()
  if (!chat.activity) return null
  const time = chat.busy && chat.began ? Date.now() - chat.began : 0
  return <div className="status" role="status">{chat.busy && !chat.waiting && <span className="pulse" aria-hidden="true"><i /><i /><i /></span>}<span>{chat.activity}</span>{time >= 3000 && <em>{lasted(time)}</em>}</div>
}

/** Finds text in the conversation and marks it, with the highlight API of the browser. */
function Find({ root, close }: { root: RefObject<HTMLElement | null>; close: () => void }) {
  const [text, setText] = useState(""), [at, setAt] = useState(0), [ranges, setRanges] = useState<Range[]>([])
  useEffect(() => {
    const found: Range[] = [], query = text.trim().toLowerCase(), el = root.current
    if (query && el) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node && found.length < 2000; node = walker.nextNode()) {
        const value = node.textContent!.toLowerCase()
        for (let i = value.indexOf(query); i >= 0; i = value.indexOf(query, i + query.length)) { const r = new Range(); r.setStart(node, i); r.setEnd(node, i + query.length); found.push(r) }
      }
    }
    setRanges(found)
    setAt(found.length - 1)
  }, [text, root])
  useEffect(() => {
    CSS.highlights.set("found", new Highlight(...ranges))
    const now = ranges[at]
    if (now) { CSS.highlights.set("found-now", new Highlight(now)); now.startContainer.parentElement?.scrollIntoView({ block: "center" }) } else CSS.highlights.delete("found-now")
    return () => { CSS.highlights.delete("found"); CSS.highlights.delete("found-now") }
  }, [ranges, at])
  const step = (by: number) => ranges.length && setAt((at + by + ranges.length) % ranges.length)
  return (
    <div className="find" role="search">
      <input autoFocus value={text} placeholder="Find in session" aria-label="Find in session" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") step(e.shiftKey ? -1 : 1); else if (e.key === "Escape") { e.stopPropagation(); close() } }} />
      <span className="dim">{text.trim() ? (ranges.length ? `${at + 1} of ${ranges.length}` : "Nothing found") : ""}</span>
      <IconButton icon="ChevronUp" label="Previous" size={16} className="small" onClick={() => step(-1)} /><IconButton icon="ChevronDown" label="Next" size={16} className="small" onClick={() => step(1)} /><IconButton icon="X" label="Close" size={15} className="small" onClick={close} />
    </div>
  )
}

/** A long conversation is drawn again only when the conversation changes, not with every change in the window. */
const Entries = memo(function Entries({ items, chat, busy, view }: { items: Item[]; chat: Chat; busy: boolean; view: string }) {
  const newest = items.findLast((x) => x.kind === "changes")?.key
  return items.map((item) => <div key={item.key} className={`item is-${item.kind}`}><Entry item={item} chat={chat} newest={item.key === newest} busy={item.kind === "prompt" && busy} view={view} /></div>)
})

export function Transcript({ chat, finding, setFinding }: { chat: Chat; finding: boolean; setFinding: (on: boolean) => void }) {
  useChat(chat)
  useApp()
  const scroll = useRef<HTMLDivElement>(null), column = useRef<HTMLDivElement>(null), stick = useRef(true)
  const [far, setFar] = useState(false)
  const toEnd = (smooth = false) => { const el = scroll.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "instant" }) }
  useLayoutEffect(() => { stick.current = true; toEnd() }, [chat])
  // Pictures, charts and fonts change heights after they are drawn, so follow the size of the column and not only new messages.
  useEffect(() => {
    const watch = new ResizeObserver(() => { if (stick.current && state.settings.followOutput) toEnd() })
    watch.observe(column.current!)
    watch.observe(scroll.current!)
    return () => watch.disconnect()
  }, [chat])
  const prompts = chat.items.filter((x) => x.kind === "prompt").length, last = useRef(prompts)
  useLayoutEffect(() => { if (prompts > last.current && !chat.loading) { stick.current = true; toEnd() } last.current = prompts }, [prompts, chat])
  const lastTop = useRef(0)
  const onScroll = () => {
    const el = scroll.current!, left = el.scrollHeight - el.scrollTop - el.clientHeight
    // Growing content moves the end away, but only a person moves up.
    if (left < 40) stick.current = true
    else if (el.scrollTop < lastTop.current - 1) stick.current = false
    lastTop.current = el.scrollTop
    setFar(left > 160)
    if (el.scrollTop < 60 && chat.more && !chat.loading && !chat.busy) { const below = el.scrollHeight - el.scrollTop; stick.current = false; void loadEarlier(chat).then(() => requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - below })) }
  }
  return (
    <div className="transcript-area">
      <div className="transcript" ref={scroll} onScroll={onScroll} tabIndex={-1}>
        <div className="column" ref={column}>
          {chat.more && !chat.loading && chat.items.length > 0 && <button type="button" className="quiet center" onClick={() => void loadEarlier(chat)}>Show earlier messages</button>}
          {chat.loading && <div className="status"><span className="pulse"><i /><i /><i /></span>{chat.items.length ? "Reading earlier messages…" : "Opening…"}</div>}
          <Entries items={chat.items} chat={chat} busy={chat.busy} view={state.settings.view} />
          <Status chat={chat} />
        </div>
      </div>
      {finding && <Find root={column} close={() => setFinding(false)} />}
      {far && <IconButton icon="ArrowDown" label="Go to the latest message" className="jump" onClick={() => { stick.current = true; toEnd(true) }} />}
    </div>
  )
}
