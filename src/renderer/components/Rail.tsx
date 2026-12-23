import { type MouseEvent, memo, useMemo, useState } from "react"
import { baseName, samePath } from "../../shared/text.ts"
import type { SessionInfo } from "../../shared/types.ts"
import {
  attempt, canGo, type Chat, forkChat, go, type MenuItem, newChat, notify, openCard, openMenu, openMenuAt, openPage, openPalette, openSession, openSettings, openTerminal, openTool, pickFolder, railVisible, renameChat, set, signOut, split, state, togglePane, toggleRail, trashChat, updateCli, useApp,
} from "../app.ts"
import { bridge, call, keys, mac } from "../bridge.ts"
import { Avatar } from "./Avatar.tsx"
import { byKey, limits, planName, UsageCard } from "./Cards.tsx"
import { IconButton } from "./basics.tsx"
import { Icon } from "./Icon.tsx"

const quote = (text: string) => (/^[\w./:@-]+$/.test(text) ? text : `"${text}"`)
export const web = (url: string) => () => void call("app:external", url)

export function sessionItems(info: SessionInfo): (MenuItem | "line")[] {
  const saved = Boolean(info.file), pinned = state.settings.pinned.includes(info.id), open = state.chats.find((c) => c.sessionId === info.id && !c.fork)
  return [
    { icon: "Columns2", label: "Open beside", act: () => void openSession(info, true) }, { icon: pinned ? "PinOff" : "Pin", label: pinned ? "Unpin" : "Pin", act: () => set({ pinned: pinned ? state.settings.pinned.filter((x) => x !== info.id) : [info.id, ...state.settings.pinned] }) },
    { icon: "Pencil", label: "Rename…", disabled: !saved, act: () => void renameChat(info) }, { icon: "GitFork", label: "Fork into a new session", disabled: !saved, act: () => void (async () => { await openSession(info); const chat = state.chats.find((c) => c.sessionId === info.id && !c.fork); if (chat) forkChat(chat) })() },
    ...info.pulls.slice(-3).map((url) => ({ icon: "GitPullRequest", label: `Open pull request #${url.split("/").pop()}`, out: true, act: web(url) })),
    { icon: "SquareTerminal", label: "Continue in a terminal", disabled: !saved || open?.busy, act: () => { if (open) { open.running = false; void call("engine:close", open.key) } openTerminal(`cd ${quote(info.cwd)}\r${bridge.platform === "win32" ? "& " : ""}claude --resume ${info.id}`) } },
    { icon: "FolderOpen", label: "Show folder", act: () => void attempt(() => call("app:reveal", info.cwd)) }, { icon: "Link", label: "Copy session ID", act: () => void navigator.clipboard.writeText(info.id) }, "line",
    { icon: "Trash2", label: "Delete…", danger: true, disabled: !saved, act: () => void trashChat(info) },
  ]
}

const stateOf = (chat?: Chat): [string, string] | null => (!chat ? null : chat.waiting ? ["warn", "Waiting for you"] : chat.busy ? ["busy", "Working"] : chat.unread ? ["good", "New messages"] : null)

function Row({ info }: { info: SessionInfo }) {
  const chat = state.chats.find((c) => c.sessionId === info.id && !c.fork) ?? state.chats.find((c) => c.key === info.id), mark = stateOf(chat), now = !state.page && chat !== undefined && (chat === state.current || chat === state.second)
  return <Line info={info} now={now} tone={mark?.[0]} word={mark?.[1]} />
}
const Line = memo(function Line({ info, now, tone, word }: { info: SessionInfo; now: boolean; tone?: string; word?: string }) {
  return (
    <div className={`session ${now ? "now" : ""}`} onContextMenu={(e) => { e.preventDefault(); openMenuAt(e.clientX, e.clientY, sessionItems(info)) }}>
      <button type="button" aria-current={now || undefined} title={`${info.title}\n${new Date(info.modified).toLocaleString()}${word ? `\n${word}` : ""}`} onClick={(e) => void openSession(info, e.ctrlKey || e.metaKey)} onAuxClick={(e) => { if (e.button === 1) void openSession(info, true) }}>
        <span className="grow clip">{info.title}</span>
        {info.pulls.length > 0 && <span className="pulls" title={info.pulls.length === 1 ? "1 pull request" : `${info.pulls.length} pull requests`}><Icon name="GitPullRequest" size={15} />{info.pulls.length > 1 && info.pulls.length}</span>}
        {word && <i className={`dot ${tone}`} role="img" aria-label={word} />}
      </button>
      <IconButton icon="Ellipsis" label={`Options for ${info.title}`} size={15} className="small more" onClick={(e) => openMenu(e.currentTarget, sessionItems(info), { width: 262 })} />
    </div>
  )
})

function Group({ id, title, list, folder }: { id: string; title: string; list: SessionInfo[]; folder?: string }) {
  const [all, setAll] = useState(false)
  const folded = state.settings.folded.includes(id), current = state.current?.sessionId
  const shown = folded ? list.filter((x) => x.id === current) : all ? list : list.filter((x, i) => i < 12 || x.id === current)
  return (
    <section>
      <header><button type="button" aria-expanded={!folded} title={folder} onClick={() => set({ folded: folded ? state.settings.folded.filter((x) => x !== id) : [...state.settings.folded, id] })}><span className="clip">{title}</span><Icon name={folded ? "ChevronRight" : "ChevronDown"} size={14} /></button>{folder && <IconButton icon="Plus" label={`New session in ${title}`} size={16} className="small" onClick={() => newChat(folder)} />}</header>
      {shown.map((info) => <Row key={info.id} info={info} />)}
      {!folded && list.length > 12 && <button type="button" className="quiet" onClick={() => setAll(!all)}>{all ? "Show less" : `Show ${list.length - 12} more`}</button>}
    </section>
  )
}

/** Sessions that have not been written to disk yet still belong in the list. */
let listed: { saved: unknown; key: string; list: SessionInfo[] } | undefined
export function everySession(): SessionInfo[] {
  const saved = state.sessions ?? [], key = JSON.stringify(state.chats.map((c) => [c.key, c.sessionId, c.empty, c.fork, c.title, c.cwd, c.file]))
  if (listed?.saved !== state.sessions || listed.key !== key) listed = { saved: state.sessions, key, list: collect(saved) }
  return listed.list
}
function collect(saved: SessionInfo[]): SessionInfo[] {
  const fresh = state.chats.filter((c) => !c.empty && (c.fork || !saved.some((s) => s.id === c.sessionId))).map((c) => ({ id: c.fork ? c.key : c.sessionId, file: c.fork ? "" : c.file ?? "", cwd: c.cwd, title: c.title, modified: Date.now(), size: 0, pulls: [] }))
  return [...fresh.reverse(), ...saved]
}

const accountMenu = (): (MenuItem | "line")[] => {
  const on = state.cli?.signedIn
  return [
    { icon: "Settings", label: "Settings", hint: "Ctrl+,", act: () => openSettings() }, { icon: "CircleUser", label: "Name and picture", act: () => openSettings("Account") }, { icon: "Globe", label: "Language", act: () => openSettings("Your Claude") },
    { icon: "CircleHelp", label: "Help", more: () => [{ icon: "BookText", label: "Claude Code documentation", out: true, act: web("https://code.claude.com/docs") }, { icon: "List", label: "Keyboard shortcuts", act: () => openSettings("Shortcuts") }, { icon: "Info", label: "About CCreen Code", act: () => openSettings("About") }] }, "line",
    { icon: "ListChecks", label: "Plans", out: true, act: web("https://claude.com/pricing") }, { icon: "KeyRound", label: "API keys", out: true, act: web("https://platform.claude.com/settings/keys") },
    ...(on ? ["line" as const, { icon: "LogOut", label: "Sign out", act: () => void signOut() }] : []),
  ]
}
const mainMenu = (): (MenuItem | "line")[] => [
  { icon: "Plus", label: "New session", hint: "Ctrl+N", act: () => newChat(state.focused?.cwd ?? "") }, { icon: "FolderOpen", label: "Open folder…", hint: "Ctrl+O", act: () => void pickFolder() }, { icon: "Search", label: "Search", hint: "Ctrl+K", act: openPalette }, "line",
  { icon: "PanelLeft", label: "Sidebar", hint: "Ctrl+B", act: toggleRail }, { icon: "PanelRight", label: "Tools", hint: "Ctrl+J", act: togglePane }, { icon: "Columns2", label: "Split view", hint: "Ctrl+\\", act: () => split() }, "line",
  { icon: "Settings", label: "Settings", hint: "Ctrl+,", act: () => openSettings() }, { icon: "RefreshCw", label: "Update Claude Code", act: () => void updateCli() }, { icon: "Info", label: "About CCreen Code", act: () => openSettings("About") },
]

export const RailButtons = () => <>
  {!mac && <IconButton icon="Menu" label="Menu" onClick={(e) => openMenu(e.currentTarget, mainMenu(), { width: 268 })} />}
  <IconButton icon="PanelLeft" label={railVisible() ? "Hide sidebar" : "Show sidebar"} hint="Ctrl+B" onClick={toggleRail} />
  <IconButton icon="ChevronLeft" label="Back" hint="Alt+Left" disabled={!canGo(-1)} onClick={() => go(-1)} /><IconButton icon="ChevronRight" label="Forward" hint="Alt+Right" disabled={!canGo(1)} onClick={() => go(1)} />
</>

export function Rail() {
  useApp()
  const { settings, sessions, cli, page } = state
  const all = everySession(), pinned = useMemo(() => settings.pinned.map((id) => all.find((s) => s.id === id)).filter((s) => s !== undefined), [all, settings.pinned])
  const groups = useMemo(() => { const map = new Map<string, SessionInfo[]>(); for (const s of all) { if (pinned.includes(s)) continue; const key = [...map.keys()].find((k) => samePath(k, s.cwd)) ?? s.cwd; map.set(key, [...(map.get(key) ?? []), s]) } return [...map] }, [all, pinned])
  const name = settings.name || cli?.email?.split("@")[0] || "", plan = planName(), used = (limits().find((l) => l.name === "5-hour limit") ?? limits()[0])?.used ?? 0
  const nav = (icon: string, label: string, act: (e: MouseEvent<HTMLButtonElement>) => void, on = false, title?: string) => <button type="button" className={`nav ${on ? "on" : ""}`} title={title} onClick={act}><Icon name={icon} size={18} />{label}</button>
  const drag = (e: React.PointerEvent) => { const el = e.currentTarget; el.setPointerCapture(e.pointerId); const move = (m: PointerEvent) => { state.settings.railWidth = Math.min(480, Math.max(230, m.clientX)); document.documentElement.style.setProperty("--rail-width", `${state.settings.railWidth}px`) }; const up = () => { el.removeEventListener("pointermove", move as EventListener); set({ railWidth: state.settings.railWidth }) }; el.addEventListener("pointermove", move as EventListener); el.addEventListener("pointerup", up, { once: true }) }
  return (
    <aside className="rail" aria-label="Sidebar">
      <div className="rail-top drag"><RailButtons /></div>
      <nav>
        {nav("Plus", "New", (e) => (e.ctrlKey || e.metaKey ? split() : newChat(state.focused?.cwd ?? "")), !page && state.current?.empty && !state.current.loading, `New session (${keys("Ctrl+N")})`)}{nav("Search", "Search", openPalette, false, `Search (${keys("Ctrl+K")})`)}{nav("Folder", "Projects", () => openPage("projects"), page === "projects")}{nav("Library", "Your library", () => openPage("library"), page === "library")}{nav("Blocks", "Plugins", () => openPage("plugins"), page === "plugins")}
        {nav("Ellipsis", "More", (e) => openMenu(e.currentTarget, [{ icon: "Activity", label: "Insights", act: () => openPage("insights") }, { icon: "TextQuote", label: "Saved prompts", act: () => openPage("prompts") }, { icon: "Brain", label: "Memory", act: () => void openTool("memory") }, "line", { icon: "SquareTerminal", label: "Terminal", hint: "Ctrl+`", act: () => void openTool("terminal") }, { icon: "ShieldCheck", label: "Permissions", act: () => openSettings("Permissions") }], { side: "right", width: 240 }), page === "insights" || page === "prompts")}
      </nav>
      <div className="sessions">
        {sessions === null ? <div className="status"><span className="pulse"><i /><i /><i /></span></div> : all.length === 0 ? <p className="empty">Sessions you start here or in a terminal appear in this list.</p> : null}
        {pinned.length > 0 && <Group id="*pinned" title="Pinned" list={pinned} />}
        {groups.map(([cwd, list]) => <Group key={cwd} id={cwd} title={cwd ? baseName(cwd) : "Other"} folder={cwd || undefined} list={list} />)}
      </div>
      <footer>
        <button type="button" className="account" aria-label="Account" onClick={(e) => openMenu(e.currentTarget, accountMenu(), { side: "above", width: 262, title: cli?.email })}><Avatar /><span className="grow clip">{cli === null ? "Checking sign-in" : cli.signedIn ? name || "Signed in" : cli.path ? "Not signed in" : "Not installed"}{cli?.signedIn && plan && <em> · {plan}</em>}</span><Icon name="ChevronDown" size={15} /></button>
        {cli?.signedIn && !(byKey() && !used) && <button type="button" className="icon ring" title="Plan usage limits" aria-label={`Plan usage limits, ${used.toFixed(0)}% used`} onClick={(e) => openCard(e.currentTarget, <UsageCard />, "above", 340)}><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7.3" /><circle cx="9" cy="9" r="7.3" className={used >= 90 ? "bad" : used >= 75 ? "warn" : ""} pathLength={100} strokeDasharray={`${used} 100`} /></svg></button>}
      </footer>
      <div className="handle" onPointerDown={drag} />
    </aside>
  )
}
