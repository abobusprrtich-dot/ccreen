import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { ago, baseName } from "../../shared/text.ts"
import { closeModal, newChat, openPage, openSession, openSettings, openTool, pickFolder, set, split, state, toolList, useApp } from "../app.ts"
import { call, keys } from "../bridge.ts"
import { Icon } from "./Icon.tsx"
import { everySession } from "./Rail.tsx"

interface Hit { icon: string; title: string; note: string; act: (beside: boolean) => void; excerpt?: string }
const actions = (): Hit[] => [
  { icon: "Plus", title: "New session", note: "Ctrl+N", act: () => newChat(state.focused?.cwd ?? "") }, { icon: "FolderOpen", title: "Open folder", note: "Ctrl+O", act: () => void pickFolder() }, { icon: "Columns2", title: "Split view", note: "Ctrl+\\", act: () => split() },
  ...toolList.map((t) => ({ icon: t.icon, title: t.title, note: t.keys, act: () => void openTool(t.kind) })), { icon: "Brain", title: "Memory", note: "", act: () => void openTool("memory") },
  { icon: "Folder", title: "Projects", note: "", act: () => openPage("projects") }, { icon: "Library", title: "Your library", note: "", act: () => openPage("library") }, { icon: "Blocks", title: "Plugins", note: "", act: () => openPage("plugins") }, { icon: "Activity", title: "Insights", note: "", act: () => openPage("insights") }, { icon: "TextQuote", title: "Saved prompts", note: "", act: () => openPage("prompts") },
  { icon: "Settings", title: "Settings", note: "Ctrl+,", act: () => openSettings() }, { icon: "ShieldCheck", title: "Permission rules", note: "", act: () => openSettings("Permissions") }, { icon: "BarChart3", title: "Usage limits", note: "", act: () => openSettings("Usage") }, { icon: "Palette", title: "Appearance", note: "", act: () => openSettings("Appearance") },
  { icon: "Sun", title: "Light theme", note: "", act: () => set({ theme: "light" }) }, { icon: "Moon", title: "Dark theme", note: "", act: () => set({ theme: "dark" }) },
]

/** Finds sessions by title and folder at once, and by what was said in them a moment later. */
export function Palette() {
  useApp()
  const [query, setQuery] = useState(""), [at, setAt] = useState(0), [deep, setDeep] = useState<{ id: string; excerpt: string }[]>([]), list = useRef<HTMLDivElement>(null)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  useEffect(() => {
    setAt(0); setDeep([])
    if (query.trim().length < 3) return
    let current = true
    const wait = setTimeout(() => void call("sessions:search", query.trim()).then((found) => { if (current) setDeep(found) }).catch(() => {}), 350)
    return () => { current = false; clearTimeout(wait) }
  }, [query])
  const groups = useMemo(() => {
    const match = (text: string) => words.every((w) => text.toLowerCase().includes(w)), all = everySession()
    const sessions = all.filter((s) => match(`${s.title} ${s.cwd}`)).slice(0, words.length ? 30 : 9).map((s): Hit => ({ icon: "MessageCircle", title: s.title, note: `${baseName(s.cwd)}, ${ago(s.modified)}`, act: (beside) => void openSession(s, beside) }))
    const said = deep.flatMap(({ id, excerpt }): Hit[] => { const s = all.find((x) => x.id === id); return s && !match(`${s.title} ${s.cwd}`) ? [{ icon: "TextQuote", title: s.title, note: baseName(s.cwd), excerpt, act: (beside) => void openSession(s, beside) }] : [] })
    const acts = actions().filter((a) => match(a.title)).slice(0, words.length ? 8 : 4)
    return ([["Sessions", sessions], ["Mentioned in", said], ["Actions", acts]] as [string, Hit[]][]).filter(([, hits]) => hits.length)
  }, [query, deep, state.sessions])
  const flat = groups.flatMap(([, hits]) => hits)
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }) }, [at])
  const run = (hit: Hit, beside = false) => { closeModal(); hit.act(beside) }
  const keyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((at + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % Math.max(1, flat.length)) }
    else if (e.key === "Enter" && flat[at]) { e.preventDefault(); run(flat[at], e.ctrlKey || e.metaKey) }
  }
  let n = 0
  return (
    <div className="modal palette" role="dialog" aria-modal="true" aria-label="Search">
      <label><Icon name="Search" size={19} /><input autoFocus value={query} placeholder="Search sessions and actions" aria-label="Search sessions and actions" spellCheck={false} onChange={(e) => setQuery(e.target.value)} onKeyDown={keyDown} /></label>
      <div className="results" role="listbox" ref={list}>{groups.map(([name, hits]) => <section key={name}><h3>{name}</h3>{hits.map((hit) => { const i = n++; return <div key={name + i} role="option" aria-selected={i === at} onPointerMove={() => at !== i && setAt(i)} onClick={(e) => run(hit, e.ctrlKey || e.metaKey)}><Icon name={hit.icon} size={17} /><span className="grow"><span className="clip">{hit.title}</span>{hit.excerpt && <small>{hit.excerpt}</small>}</span><span className="dim">{name === "Actions" ? keys(hit.note) : hit.note}</span></div> })}</section>)}{!flat.length && <p className="empty">Nothing matches.</p>}</div>
      <footer className="dim"><kbd>↵</kbd> open <kbd>{keys("Ctrl+")}↵</kbd> open beside <kbd>Esc</kbd> close</footer>
    </div>
  )
}
