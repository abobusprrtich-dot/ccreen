import { type ReactNode, useEffect, useMemo, useState } from "react"
import { chartTable, readChart } from "../../shared/chart.ts"
import { ago, baseName, modelName, samePath, shorten } from "../../shared/text.ts"
import type { Insights as Totals, MadeFile, Plugin, SavedPrompt, SessionInfo } from "../../shared/types.ts"
import { attempt, confirm, editFile, failure, newChat, openPath, openSession, pickFolder, set, state, tokens, useApp } from "../app.ts"
import { call } from "../bridge.ts"
import { friendly } from "../conversation.ts"
import { Button, Empty, Finder, IconButton, Segments, Switch } from "./basics.tsx"
import { Chart } from "./Chart.tsx"
import { fileIcon, Icon } from "./Icon.tsx"
import { everySession } from "./Rail.tsx"
import { Servers } from "./Session.tsx"

const Page = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => <div className="page-view"><div className="page-column"><h1>{title}</h1><p className="dim">{note}</p>{children}</div></div>
const Line = ({ icon, title, note, end, act, tip }: { icon: string; title: string; note: ReactNode; end?: ReactNode; act?: () => void; tip?: string }) => <li className="row"><button type="button" title={tip} disabled={!act} onClick={act}><Icon name={icon} size={19} /><span className="grow"><b className="clip">{title}</b><span className="clip dim">{note}</span></span></button>{end && <span className="end">{end}</span>}</li>

export function Projects() {
  useApp()
  const [query, setQuery] = useState("")
  const groups = useMemo(() => { const map: { cwd: string; list: SessionInfo[] }[] = []; for (const s of everySession()) { if (!s.cwd) continue; const g = map.find((x) => samePath(x.cwd, s.cwd)); g ? g.list.push(s) : map.push({ cwd: s.cwd, list: [s] }) } return map }, [state.sessions, state.chats])
  const shown = groups.filter((g) => g.cwd.toLowerCase().includes(query.toLowerCase()))
  return <Page title="Projects" note="Every folder where you have used Claude Code on this computer."><div className="page-tools"><Finder hint="Search projects" value={query} change={setQuery} /><Button strong onClick={() => void pickFolder()}>Open folder</Button></div>
    <ul className="rows">{shown.slice(0, 200).map(({ cwd, list }) => <Line key={cwd} icon="Folder" title={baseName(cwd)} note={`${cwd}   ${list.length === 1 ? "1 session" : `${list.length} sessions`}, ${ago(Math.max(...list.map((x) => x.modified)))}`} act={() => void openSession(list[0])} end={<><IconButton icon="BookText" label="Instructions" size={17} onClick={() => void attempt(async () => editFile("Instructions", (await call("files:notes", cwd)).instructions ?? `${cwd}/CLAUDE.md`, "What should Claude know about this folder?"))} /><IconButton icon="FolderOpen" label="Show in folder" size={17} onClick={() => void attempt(() => call("app:reveal", cwd))} /><Button onClick={() => newChat(cwd)}>New session</Button></>} />)}</ul>{!shown.length && <Empty>{query ? "No folders match." : "Open a folder to start your first project."}</Empty>}</Page>
}

const kindOf = (path: string) => (/\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(path) ? "images" : /\.(md|txt|pdf|docx?|html?|csv|xlsx?|pptx?)$/i.test(path) ? "documents" : "code")
export function Library() {
  const [all, setAll] = useState<MadeFile[] | null>(null), [query, setQuery] = useState(""), [kind, setKind] = useState<"all" | "code" | "documents" | "images">("all")
  useEffect(() => { void call("sessions:library").then(setAll).catch((e) => { failure(e); setAll([]) }) }, [])
  const shown = (all ?? []).filter((x) => (kind === "all" || kindOf(x.path) === kind) && `${x.path} ${x.title}`.toLowerCase().includes(query.toLowerCase()))
  return <Page title="Your library" note="Files that Claude created in your sessions and that still exist."><div className="page-tools"><Finder hint="Search files" value={query} change={setQuery} /><Segments label="Kind" value={kind} change={setKind} options={[["all", "All"], ["code", "Code"], ["documents", "Documents"], ["images", "Images"]]} /></div>
    {all === null ? <Empty>Reading your sessions. The first time can take a while.</Empty> : <ul className="rows">{shown.slice(0, 150).map((x) => <Line key={x.path} icon={fileIcon(x.path)} title={baseName(x.path)} note={`${ago(x.at)}   ${x.path}`} act={() => void attempt(() => openPath(x.path))} end={<Button title={x.title} onClick={() => { const s = state.sessions?.find((y) => y.id === x.session); if (s) void openSession(s) }}>Session</Button>} />)}</ul>}{all && !shown.length && <Empty>{all.length ? "No files match." : "Files appear here when Claude creates them."}</Empty>}{shown.length > 150 && <p className="dim">{shown.length - 150} more. Search to narrow the list.</p>}</Page>
}

let known: Plugin[] | null = null
export function Plugins() {
  useApp()
  const [list, setList] = useState(known), [query, setQuery] = useState(""), [view, setView] = useState<"installed" | "browse" | "connectors">("installed"), [busy, setBusy] = useState("")
  const read = () => call("plugins:list").then((l) => { known = l; setList(l) }).catch((e) => { failure(e); setList((l) => l ?? []) })
  useEffect(() => { void read() }, [])
  const act = async (verb: "install" | "uninstall" | "enable" | "disable", p: Plugin) => {
    if (verb === "install" && !(await confirm({ title: `Install ${p.name}?`, text: `From ${p.market}. Plugins can run commands and read files on this computer, so install only what you trust.`, action: "Install" }))) return
    if (verb === "uninstall" && !(await confirm({ title: `Remove ${p.name}?`, action: "Remove", danger: true }))) return
    setBusy(p.id)
    await attempt(() => call("plugins:change", verb, p.id))
    await read()
    setBusy("")
  }
  const words = query.toLowerCase(), shown = (list ?? []).filter((p) => p.installed === (view === "installed") && `${p.name} ${p.id} ${p.note}`.toLowerCase().includes(words)).sort((a, b) => Number(a.market === "builtin") - Number(b.market === "builtin") || Number(b.name.toLowerCase().startsWith(words)) - Number(a.name.toLowerCase().startsWith(words)))
  return <Page title="Plugins" note="Skills, commands and connectors that extend Claude Code. Changes apply to the claude command in your terminals too."><div className="page-tools">{view === "connectors" ? <span className="grow" /> : <Finder hint="Search plugins" value={query} change={setQuery} />}<Segments label="View" value={view} change={setView} options={[["installed", "Installed"], ["browse", "Browse"], ["connectors", "Connectors"]]} /></div>
    {view === "connectors" ? <Servers chat={state.current!} /> : list === null ? <Empty>Reading plugins…</Empty> : <ul className="rows">{shown.slice(0, 80).map((p) => <Line key={p.id} icon="Blocks" title={p.name} tip={p.note || p.id} note={<>{p.note && `${shorten(p.note, 130)}   `}{p.market === "builtin" ? "Part of Claude Code" : p.market}</>} end={p.installed ? <>{p.market !== "builtin" && <IconButton icon="Trash2" label={`Remove ${p.name}`} size={16} disabled={busy === p.id} onClick={() => void act("uninstall", p)} />}<Switch on={p.enabled} label={p.name} change={(on) => void act(on ? "enable" : "disable", p)} /></> : <Button disabled={busy === p.id} onClick={() => void act("install", p)}>{busy === p.id ? "Installing…" : "Install"}</Button>} />)}</ul>}
    {list && view !== "connectors" && !shown.length && <Empty>{view === "installed" && !query ? "No plugins are installed. Choose Browse to find some." : "No plugins match."}</Empty>}{shown.length > 80 && view === "browse" && <p className="dim">{(shown.length - 80).toLocaleString("en-US")} more. Search to narrow the list.</p>}</Page>
}

export function Prompts() {
  useApp()
  const { prompts } = state.settings
  const [open, setOpen] = useState<SavedPrompt | null>(null)
  const clean = (name: string) => name.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")
  const save = () => { if (!open) return; const next = { ...open, name: clean(open.name) || "prompt", text: open.text.trim() }; if (next.text) set({ prompts: prompts.some((p) => p.id === next.id) ? prompts.map((p) => (p.id === next.id ? next : p)) : [...prompts, next] }); setOpen(null) }
  return <Page title="Saved prompts" note="Texts you use again and again. Type / and the name in the message box to insert one."><div className="page-tools"><span className="grow" /><Button strong onClick={() => setOpen({ id: crypto.randomUUID(), name: "", text: "" })}>New prompt</Button></div>
    {open && <form className="card prompt-form" onSubmit={(e) => { e.preventDefault(); save() }}><label><span>Name</span><input autoFocus value={open.name} placeholder="review" onChange={(e) => setOpen({ ...open, name: e.target.value })} /></label><label><span>Text</span><textarea rows={6} value={open.text} placeholder="Review the last change. Look for…" onChange={(e) => setOpen({ ...open, text: e.target.value })} /></label><div className="ask-actions"><Button strong type="submit" disabled={!open.text.trim()}>Save</Button><Button onClick={() => setOpen(null)}>Cancel</Button></div></form>}
    <ul className="rows">{prompts.map((p) => <Line key={p.id} icon="TextQuote" title={`/${p.name}`} note={shorten(p.text, 160)} act={() => setOpen(p)} end={<><Button onClick={() => { const chat = newChat(state.current?.cwd ?? ""); chat.draft = p.text }}>Use</Button><IconButton icon="Trash2" label={`Delete ${p.name}`} size={16} onClick={() => set({ prompts: prompts.filter((x) => x !== p) })} /></>} />)}</ul>{!prompts.length && !open && <Empty>You have not saved any prompts yet.</Empty>}</Page>
}

const dayName = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" })
export function InsightsPage() {
  const [all, setAll] = useState<Totals | null>(null), [span, setSpan] = useState<"30" | "90" | "365">("30")
  useEffect(() => { void call("sessions:insights").then(setAll).catch(failure) }, [])
  const view = useMemo(() => {
    if (!all) return null
    const by = new Map(all.days.map((d) => [d.day, d])), days = Array.from({ length: Number(span) }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - Number(span) + 1 + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` })
    // Long periods are easier to read week by week.
    const step = span === "365" ? 7 : span === "90" ? 3 : 1, slots = Array.from({ length: Math.ceil(days.length / step) }, (_, i) => days.slice(i * step, i * step + step))
    const sum = (slot: string[], key: "prompts" | "output") => slot.reduce((n, d) => n + (by.get(d)?.[key] ?? 0), 0), total = (key: "prompts" | "output" | "sessions") => days.reduce((n, d) => n + (by.get(d)?.[key] ?? 0), 0)
    return { labels: slots.map((s) => dayName(s[0])), prompts: slots.map((s) => sum(s, "prompts")), output: slots.map((s) => sum(s, "output")), active: days.filter((d) => by.has(d)).length, total, count: days.length }
  }, [all, span])
  if (!all || !view) return <Page title="Insights" note="What you did with Claude Code on this computer."><Empty>Reading your sessions. The first time can take a while.</Empty></Page>
  const period = span === "365" ? "Last 12 months, by week" : span === "90" ? "Last 90 days, in steps of 3 days" : "Last 30 days"
  const chart = (value: object) => { const spec = readChart(value); return spec && <Chart spec={spec} plain height={220} /> }
  return (
    <Page title="Insights" note="What you did with Claude Code on this computer. The numbers are read from your sessions and stay here.">
      <div className="page-tools"><span className="grow" /><Segments label="Period" value={span} change={setSpan} options={[["30", "30 days"], ["90", "90 days"], ["365", "12 months"]]} /></div>
      <dl className="tiles">{[["Messages you sent", view.total("prompts").toLocaleString("en-US")], ["Tokens Claude wrote", tokens(view.total("output"))], ["Active days", `${view.active} of ${view.count}`], ["All sessions", all.sessions.toLocaleString("en-US")]].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {all.prompts === 0 ? <Empty>Charts appear after your first sessions.</Empty> : <div className="grid">
        <div className="whole">{chart({ title: "Messages you sent", note: period, type: "column", labels: view.labels, series: [{ name: "Messages", values: view.prompts }] })}</div>
        <div className="whole">{chart({ title: "Tokens Claude wrote", note: period, type: "area", labels: view.labels, series: [{ name: "Tokens", values: view.output }] })}</div>
        {all.models.length > 0 && chart({ title: "Tokens by model", note: "All time", type: "bar", labels: all.models.map((m) => modelName(m.name)), series: [{ name: "Tokens", values: all.models.map((m) => m.output) }] })}
        {all.projects.length > 0 && chart({ title: "Messages by project", note: "All time", type: "bar", labels: all.projects.map((p) => baseName(p.name)), series: [{ name: "Messages", values: all.projects.map((p) => p.prompts) }] })}
        {all.tools.length > 0 && chart({ title: "Tools Claude used most", note: "All time", type: "bar", labels: all.tools.map((t) => friendly(t.name)), series: [{ name: "Times", values: all.tools.map((t) => t.count) }] })}
        {chart({ title: "When you work", note: "Messages by hour of the day, all time", type: "column", labels: all.hours.map((_, h) => String(h).padStart(2, "0")), series: [{ name: "Messages", values: all.hours }] })}
      </div>}
    </Page>
  )
}
export { chartTable }
