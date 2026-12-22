import { type ReactNode, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { ago, baseName, lasted, shorten } from "../../shared/text.ts"
import type { Calls, FileChange, FolderEntry, GitState } from "../../shared/types.ts"
import {
  attempt, changed, type Chat, closeTab, confirm, askText, control, editFile, notify, openMenu, openMenuAt, openPath, openTab, openTool, set, sideQuestion, state, type Tab, togglePane, toolClock, toolList, useApp, useChat,
} from "../app.ts"
import { bridge, call, keys } from "../bridge.ts"
import { fileOf, mergeChanges } from "../conversation.ts"
import { highlight } from "../markdown.ts"
import { pictureUrl } from "../pictures.ts"
import { Button, CopyButton, Counts, Empty, Finder, GrowingText, IconButton, Segments } from "./basics.tsx"
import { Diff } from "./Diff.tsx"
import { fileIcon, Icon } from "./Icon.tsx"
import { Markdown } from "./Markdown.tsx"
import { TerminalView } from "./Terminal.tsx"

const Bar = ({ children }: { children: ReactNode }) => <div className="bar-line">{children}</div>

// ---- Changes ----
function FileDiff({ file, root }: { file: FileChange; root: string }) {
  const [open, setOpen] = useState(false)
  const inside = file.path.replace(/\\/g, "/").replace(root.replace(/\\/g, "/").replace(/\/?$/, "/"), ""), folder = inside.includes("/") ? inside.slice(0, inside.lastIndexOf("/")) : ""
  return (
    <li className="file-diff"><button type="button" aria-expanded={open} title={file.path} onClick={() => setOpen(!open)} onContextMenu={(e) => { e.preventDefault(); openMenuAt(e.clientX, e.clientY, [{ icon: "FileText", label: "Open file", act: () => void attempt(() => openPath(file.path)) }, { icon: "FolderOpen", label: "Show in folder", act: () => void attempt(() => call("app:reveal", file.path)) }, { icon: "Copy", label: "Copy path", act: () => void navigator.clipboard.writeText(file.path) }]) }}>
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={15} /><b>{baseName(file.path)}</b><span className="grow clip dim">{folder}</span><span className="counts"><Counts {...file} /></span></button>{open && <Diff rows={file.rows} path={file.path} limit={400} />}</li>
  )
}
function Changes({ chat }: { chat: Chat }) {
  const [git, setGit] = useState<GitState | null | undefined>(undefined), [view, setView] = useState<"git" | "session">("git"), [note, setNote] = useState("")
  const read = useCallback(() => { let current = true; call("git:changes", chat.cwd).then((g) => { if (current) { setGit(g); setNote("") } }).catch((e) => { if (current) { setGit(null); setNote(e.message) } }); return () => { current = false } }, [chat.cwd])
  useEffect(read, [read, toolClock.value])
  const own = useMemo(() => mergeChanges(chat.items.flatMap((x) => (x.kind === "steps" ? x.steps.flatMap((s) => (s.change ? [s.change] : [])) : []))), [chat.items])
  const files = view === "git" && git ? git.files : own
  const commit = async () => {
    const message = await askText({ title: "Commit all changes", action: "Commit", value: "", hint: "What changed?", text: `${git!.files.length === 1 ? "1 file" : `${git!.files.length} files`} on ${git!.branch || "a detached head"}` })
    if (message) await attempt(async () => { notify(`Committed ${await call("git:commit", chat.cwd, message)}`, "info"); read() })
  }
  if (git === undefined) return <Empty>Reading changes…</Empty>
  return <>
    <Bar><span className="grow clip">{files.length === 1 ? "1 file" : `${files.length} files`}{view === "git" && git?.branch && ` on ${git.branch}`} <Counts plus={files.reduce((n, f) => n + f.plus, 0)} minus={files.reduce((n, f) => n + f.minus, 0)} /></span>
      {git && <Segments label="Which changes" value={view} change={setView} options={[["git", "Uncommitted"], ["session", "This session"]]} />}{git && view === "git" && git.files.length > 0 && <Button onClick={() => void commit()}>Commit…</Button>}<IconButton icon="RefreshCw" label="Refresh" size={15} className="small" onClick={read} /></Bar>
    <div className="scroll pad">{!git && <p className="dim">{note || "This folder is not a Git repository"}. These are the edits from this session.</p>}{files.length === 0 ? <Empty>{git && view === "git" ? "Everything is committed." : "No files were changed in this session."}</Empty> : <ul className="plain">{files.slice(0, 300).map((f) => <FileDiff key={f.path} file={f} root={chat.cwd} />)}</ul>}</div>
  </>
}

// ---- Files ----
function Folder({ path, depth, chat }: { path: string; depth: number; chat: Chat }) {
  const [list, setList] = useState<FolderEntry[] | null>(null), [open, setOpen] = useState<Set<string>>(new Set())
  useEffect(() => { let current = true; call("files:list", path).then((l) => { if (current) setList(l) }).catch(() => { if (current) setList([]) }); return () => { current = false } }, [path, toolClock.value])
  return <>{list?.map((x) => <div key={x.path}>
    <button type="button" className="tree" style={{ paddingLeft: 10 + depth * 17 }} aria-expanded={x.folder ? open.has(x.path) : undefined} onClick={() => { if (!x.folder) return void attempt(() => openPath(x.path)); const next = new Set(open); next.delete(x.path) || next.add(x.path); setOpen(next) }} onContextMenu={(e) => { e.preventDefault(); openMenuAt(e.clientX, e.clientY, [
      ...(x.folder ? [] : [{ icon: "Plus", label: "Add to message", act: () => { const rel = x.path.slice(chat.cwd.length + 1).replace(/\\/g, "/"); chat.draft += `${chat.draft && !/\s$/.test(chat.draft) ? " " : ""}@${rel.includes(" ") ? `"${rel}"` : rel} `; changed(chat) } }, { icon: "Pencil", label: "Edit", act: () => editFile(x.name, x.path) }]),
      { icon: "FolderOpen", label: "Show in folder", act: () => void attempt(() => call("app:reveal", x.path)) }, { icon: "Copy", label: "Copy path", act: () => void navigator.clipboard.writeText(x.path) },
    ]) }}>{x.folder ? <Icon name={open.has(x.path) ? "ChevronDown" : "ChevronRight"} size={14} /> : <span className="gap" />}<Icon name={x.folder ? "Folder" : fileIcon(x.path)} size={16} /><span className="clip">{x.name}</span></button>
    {x.folder && open.has(x.path) && <Folder path={x.path} depth={depth + 1} chat={chat} />}
  </div>)}{list?.length === 0 && depth === 0 && <Empty>This folder is empty.</Empty>}</>
}
function Files({ chat }: { chat: Chat }) {
  const [query, setQuery] = useState(""), [found, setFound] = useState<string[]>([])
  useEffect(() => { if (!query.trim()) return; const wait = setTimeout(() => void call("files:find", chat.cwd, query.trim(), 100).then(setFound).catch(() => setFound([])), 120); return () => clearTimeout(wait) }, [query, chat.cwd])
  return <><Bar><Finder hint="Find a file" value={query} change={setQuery} /></Bar><div className="scroll">{query.trim() ? found.length ? found.map((f) => <button key={f} type="button" className="tree" onClick={() => void attempt(() => openPath(`${chat.cwd}/${f}`))}><span className="gap" /><Icon name={fileIcon(f)} size={16} /><span className="clip">{f}</span></button>) : <Empty>No files match.</Empty> : <Folder key={chat.cwd} path={chat.cwd} depth={0} chat={chat} />}</div></>
}

// ---- Memory ----
function Memory({ chat }: { chat: Chat }) {
  const [notes, setNotes] = useState<Awaited<ReturnType<Calls["files:notes"]>> | null>(null)
  useEffect(() => { void call("files:notes", chat.cwd).then(setNotes).catch(() => {}) }, [chat.cwd, toolClock.value, state.tabs])
  if (!notes) return null
  return <><Bar><span className="grow">Memory</span>{notes.files.length > 0 && <IconButton icon="FolderOpen" label="Show in folder" size={15} className="small" onClick={() => void attempt(() => call("app:reveal", notes.folder))} />}</Bar><div className="scroll pad"><p className="dim">{notes.files.length ? `Notes that Claude wrote about ${baseName(chat.cwd)}. Open one to read or change it.` : `Claude saves short notes here when it learns something useful about ${baseName(chat.cwd)}. There are none yet.`}</p>{notes.files.map((f) => <button key={f.path} type="button" className="tree" onClick={() => editFile(f.name, f.path)}><Icon name="BookText" size={16} /><span className="grow clip">{f.name.replace(/\.md$/, "")}</span><span className="dim">{ago(f.at)}</span></button>)}</div></>
}

// ---- Side chat ----
function Side({ chat }: { chat: Chat }) {
  const [text, setText] = useState(""), end = useRef<HTMLDivElement>(null), waiting = chat.aside.at(-1)?.reply === null
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }) }, [chat.aside])
  const send = () => { const ask = text.trim(); if (!ask || waiting) return; if (chat.empty) return notify("Start the session first. A side chat asks about what is already in it."); setText(""); void sideQuestion(chat, ask) }
  return <div className="side-chat"><div className="scroll pad">{chat.aside.length === 0 && <p className="dim">Claude answers from what this session already knows. The answer stays here and does not change the session.</p>}{chat.aside.map((a, i) => <div key={i}><div className="prompt"><div className="bubble">{a.ask}</div></div>{a.reply === null ? <div className="status"><span className="pulse"><i /><i /><i /></span>Thinking…</div> : <Markdown text={a.reply} chat={chat} />}</div>)}<div ref={end} /></div>
    <div className="composer side"><GrowingText autoFocus value={text} change={setText} max={160} placeholder="Ask about this session" aria-label="Side question" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() } }} />{text.trim() && <button type="button" className="icon send" aria-label="Ask" disabled={waiting} onClick={send}><Icon name="ArrowUp" size={18} /></button>}</div></div>
}

function Tasks({ chat }: { chat: Chat }) {
  const list = [...chat.tasks.values()].sort((a, b) => Number(b.state === "running") - Number(a.state === "running") || b.began - a.began)
  return <><Bar><span className="grow">Background tasks</span></Bar><div className="scroll pad">{list.length === 0 && <p className="dim">Commands and agents that keep running in the background appear here.</p>}<ul className="plain">{list.map((t) => { const live = t.state === "running"; return <li key={t.id} className="task-row"><i className={`dot ${live ? "busy" : t.state === "completed" ? "good" : "bad"}`} /><div className="grow"><b>{t.name}</b><p className="dim">{live ? `Running for ${lasted(Date.now() - t.began)}` : t.state[0].toUpperCase() + t.state.slice(1)}{t.note && `. ${shorten(t.note, 300)}`}</p></div>{live && <Button onClick={() => void attempt(() => control(chat, { subtype: "stop_task", task_id: t.id }))}>Stop</Button>}</li> })}</ul></div></>
}

// ---- Browser ----
export function address(text: string): string | null {
  const value = text.trim()
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return value
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return null
  const host = value.split(/[/?#]/)[0], local = /^(localhost|127\.|\[::1\])/.test(host)
  return !/\s/.test(value) && (local || /\.[a-z]{2,}(:\d+)?$/i.test(host)) ? `${local ? "http" : "https"}://${value}` : `https://duckduckgo.com/?q=${encodeURIComponent(value)}`
}
type WebView = HTMLElement & { loadURL(url: string): Promise<void>; goBack(): void; goForward(): void; reload(): void; canGoBack(): boolean; canGoForward(): boolean; getURL(): string }
function Browser({ tab }: { tab: Tab }) {
  const [text, setText] = useState(tab.url ?? ""), [url, setUrl] = useState(tab.url ?? ""), [move, setMove] = useState([false, false]), [problem, setProblem] = useState("")
  const view = useRef<WebView>(null), first = useRef(url)
  useEffect(() => {
    const el = view.current
    if (!el) return
    const seen = () => { const at = el.getURL(); if (document.activeElement?.id !== "address") setText(at); tab.url = at; setMove([el.canGoBack(), el.canGoForward()]) }
    const failed = (e: Event) => { const d = e as Event & { errorCode: number; errorDescription: string; isMainFrame: boolean }; if (d.isMainFrame && d.errorCode !== -3) setProblem(`This page did not load (${d.errorDescription.replace(/^ERR_/, "").replace(/_/g, " ").toLowerCase()}).`) }
    const start = () => setProblem("")
    el.addEventListener("did-navigate", seen); el.addEventListener("did-navigate-in-page", seen); el.addEventListener("did-fail-load", failed); el.addEventListener("did-start-loading", start)
    return () => { el.removeEventListener("did-navigate", seen); el.removeEventListener("did-navigate-in-page", seen); el.removeEventListener("did-fail-load", failed); el.removeEventListener("did-start-loading", start) }
  }, [url !== ""])
  const go = () => { const next = address(text); if (!next) return setProblem("Use an address that starts with http or https."); setText(next); if (url) void view.current?.loadURL(next).catch(() => {}); else { first.current = next; setUrl(next) } }
  return <><Bar><IconButton icon="ArrowLeft" label="Back" size={16} className="small" disabled={!move[0]} onClick={() => view.current?.goBack()} /><IconButton icon="ArrowRight" label="Forward" size={16} className="small" disabled={!move[1]} onClick={() => view.current?.goForward()} /><IconButton icon="RefreshCw" label="Reload" size={15} className="small" disabled={!url} onClick={() => view.current?.reload()} />
    <input id="address" className="address" autoFocus={!url} value={text} placeholder="Search or enter an address" aria-label="Address" spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") go() }} /><IconButton icon="ExternalLink" label="Open in your browser" size={15} className="small" disabled={!url} onClick={() => void call("app:external", text)} /></Bar>
    {problem && <p className="pad bad">{problem}</p>}{url ? <webview ref={view as never} src={first.current} partition="persist:browser" className="web" /> : !problem && <Empty>Enter an address, a search, or a local server such as localhost:3000.</Empty>}</>
}

// ---- Documents ----
function Document({ tab, chat }: { tab: Tab; chat: Chat }) {
  const [text, setText] = useState<string | null | undefined>(undefined), [source, setSource] = useState(false), body = useRef<HTMLDivElement>(null)
  const markdown = /\.(md|markdown)$/i.test(tab.path!) && !tab.line, language = tab.path!.split(".").pop() ?? ""
  useEffect(() => { let current = true; void attempt(() => call("files:open", tab.path!)).then((f) => { if (current) setText(f?.text ?? null) }); return () => { current = false } }, [tab.path, toolClock.value])
  const rows = useMemo(() => (text ? highlight(text, language).split("\n") : []), [text, language])
  useEffect(() => { if (tab.line && text) body.current?.querySelector(`[data-line="${tab.line}"]`)?.scrollIntoView({ block: "center" }) }, [text, tab.line, tab])
  return <><Bar><span className="grow clip dim" title={tab.path}>{tab.path}</span>{markdown && <Segments label="View" value={source ? "source" : "page"} change={(v) => setSource(v === "source")} options={[["page", "Page"], ["source", "Source"]]} />}{typeof text === "string" && <><CopyButton text={() => text} label="Copy contents" size={15} className="small" /><IconButton icon="Pencil" label="Edit" size={15} className="small" onClick={() => editFile(tab.title, tab.path!)} /></>}<IconButton icon="FolderOpen" label="Show in folder" size={15} className="small" onClick={() => void attempt(() => call("app:reveal", tab.path!))} /></Bar>
    {text === undefined ? null : text === null ? <Empty>This file is not text, is too large, or no longer exists.</Empty> : markdown && !source ? <div className="scroll pad page"><Markdown text={text} chat={chat} /></div> : <div className="scroll source" ref={body}><pre>{rows.slice(0, 20000).map((r, i) => <div key={i} data-line={i + 1} className={i + 1 === tab.line ? "here" : ""}><span className="n">{i + 1}</span><code dangerouslySetInnerHTML={{ __html: r || " " }} /></div>)}</pre></div>}</>
}
function Editor({ tab }: { tab: Tab }) {
  const [text, setText] = useState<string | null | undefined>(undefined), [, redraw] = useReducer((n: number) => n + 1, 0)
  const typed = useRef(""), saved = useRef({ text: "", stamp: 0 }), saving = useRef(Promise.resolve())
  const type = (value: string) => { typed.current = value; setText(value) }
  // Text is null for a file that is no text or too large. A new file has no size and starts empty.
  useEffect(() => { void attempt(() => call("files:open", tab.path!)).then((f) => { if (!f) return; if (f.text === null && f.size) return setText(null); saved.current = { text: f.text ?? "", stamp: f.stamp }; type(f.text ?? "") }) }, [tab.path])
  const dirty = typeof text === "string" && text !== saved.current.text
  useEffect(() => { if (tab.dirty !== dirty) { tab.dirty = dirty; changed() } })
  // One save after the other, each with what is in the field by then. You can go on typing meanwhile.
  const save = () => { saving.current = saving.current.then(async () => {
    const now = typed.current
    if (now === saved.current.text) return
    if (/\.json$/i.test(tab.path!) && now.trim()) try { JSON.parse(now) } catch (e) { return notify(`Not saved, because this is not valid JSON: ${(e as Error).message}`) }
    await attempt(async () => { const stamp = await call("files:write", tab.path!, now, saved.current.stamp); saved.current = { text: now, stamp }; toolClock.value++; redraw(); changed() })
  }) }
  return <><Bar><span className="grow clip dim" title={tab.path}>{tab.path}</span><Button strong disabled={!dirty} onClick={save}>Save</Button></Bar>{text === null ? <Empty>This file is not text or is too large to edit here.</Empty> : text !== undefined && <textarea className="editor" autoFocus spellCheck={false} value={text} placeholder={tab.hint} aria-label={tab.title} onChange={(e) => type(e.target.value)} onKeyDown={(e) => { if ((e.key.toLowerCase() === "s" || e.code === "KeyS") && (e.ctrlKey || e.metaKey) && !e.altKey) { e.preventDefault(); save() } }} />}</>
}
function Picture({ tab }: { tab: Tab }) {
  const [full, setFull] = useState(false), p = tab.picture!, url = pictureUrl(p)
  return <><Bar><span className="grow clip dim">{tab.path ?? p.name}</span><IconButton icon="Download" label="Save a copy" size={15} className="small" onClick={() => { const a = document.createElement("a"); a.href = url; a.download = p.name; a.click() }} />{tab.path && <IconButton icon="FolderOpen" label="Show in folder" size={15} className="small" onClick={() => void attempt(() => call("app:reveal", tab.path!))} />}</Bar><div className={`scroll picture-view ${full ? "full" : ""}`}><img src={url} alt={p.name} title={full ? "Fit" : "Full size"} onClick={() => setFull(!full)} /></div></>
}

const Launcher = () => <div className="launcher">{toolList.map((t) => <button key={t.kind} type="button" onClick={() => openTool(t.kind)}><Icon name={t.icon} size={18} /><span className="grow">{t.title}</span>{t.keys && <kbd>{keys(t.keys)}</kbd>}</button>)}</div>
const iconOf = (t: Tab) => toolList.find((x) => x.kind === t.kind)?.icon ?? (t.kind === "memory" ? "Brain" : t.kind === "editor" ? "Pencil" : t.kind === "diff" ? "FileDiff" : fileIcon(t.path ?? t.title))

function View({ tab, chat }: { tab: Tab; chat: Chat }) {
  useChat(chat)
  switch (tab.kind) {
    case "changes": return <Changes key={chat.key} chat={chat} />
    case "browser": return <Browser tab={tab} />
    case "files": return <Files chat={chat} />
    case "terminal": return <TerminalView tab={tab} cwd={chat.cwd} />
    case "side": return <Side key={chat.key} chat={chat} />
    case "tasks": return <Tasks chat={chat} />
    case "memory": return <Memory chat={chat} />
    case "document": return <Document tab={tab} chat={chat} />
    case "editor": return <Editor tab={tab} />
    case "image": return <Picture tab={tab} />
    case "diff": return <><Bar><span className="grow clip dim" title={tab.path}>{tab.path}</span><IconButton icon="FileText" label="Open file" size={15} className="small" onClick={() => void attempt(() => openPath(tab.path!))} /></Bar><div className="scroll"><Diff rows={tab.rows!} path={tab.path!} limit={3000} /></div></>
  }
}

export function Pane({ chat }: { chat: Chat }) {
  useApp()
  const { tabs, tab: active } = state
  const add = (e: React.MouseEvent) => openMenu(e.currentTarget, [...toolList.map((t) => ({ icon: t.icon, label: t.title, hint: t.keys || undefined, act: () => void openTool(t.kind) })), "line", { icon: "FileText", label: "Open file…", act: () => void attempt(async () => { for (const path of await call("dialog:files", chat.cwd)) await openPath(path) }) }], { width: 262 })
  const drag = (e: React.PointerEvent) => { const el = e.currentTarget; el.setPointerCapture(e.pointerId); document.body.classList.add("dragging"); const move = (m: PointerEvent) => { state.settings.paneWidth = Math.max(320, Math.min(innerWidth - 420, innerWidth - m.clientX)); document.documentElement.style.setProperty("--pane-width", `${state.settings.paneWidth}px`) }; el.addEventListener("pointermove", move as EventListener); el.addEventListener("pointerup", () => { el.removeEventListener("pointermove", move as EventListener); document.body.classList.remove("dragging"); set({ paneWidth: state.settings.paneWidth }) }, { once: true }) }
  return (
    <aside className="pane" aria-label="Tools">
      <div className="handle" onPointerDown={drag} />
      <header className="drag"><div className="tabs" role="tablist">{tabs.map((t) => <div key={t.id} className={`tab ${t.id === active ? "on" : ""}`} onAuxClick={(e) => { if (e.button === 1) void closeTab(t) }}><button type="button" role="tab" aria-selected={t.id === active} title={t.path ?? t.title} onClick={() => { state.tab = t.id; changed() }}><Icon name={iconOf(t)} size={15} /><span className="clip">{t.title}</span>{t.dirty && <i className="dot" aria-label="Not saved" />}</button><IconButton icon="X" label={`Close ${t.title}`} size={12} className="small" onClick={() => void closeTab(t)} /></div>)}</div><IconButton icon="Plus" label="Open a tool" size={17} onClick={add} /><span className="grow" /><IconButton icon="PanelRight" label="Close tools" hint="Ctrl+J" className="on" onClick={togglePane} /></header>
      {tabs.length === 0 && <Launcher />}
      {/* Terminals and web pages keep running while another tab is in front. */}
      {tabs.map((t) => (t.id === active || ["terminal", "browser", "editor"].includes(t.kind) ? <div key={t.id} className="view" role="tabpanel" hidden={t.id !== active}><View tab={t} chat={chat} /></div> : null))}
    </aside>
  )
}
export { bridge, confirm, fileOf, openTab }
