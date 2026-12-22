import { type ReactNode, useEffect, useState } from "react"
import { baseName, folderOf, shorten } from "../../shared/text.ts"
import type { Calls, Json, View } from "../../shared/types.ts"
import {
  attempt, changed, type Chat, checkCli, closeSplit, control, editFile, ensure, failure, forkChat, notify, openMenu, openPath, openTerminal, openTool, railVisible, readServers, set, setRemote, setView, show, split, state, togglePane, toolClock, useApp, useChat,
} from "../app.ts"
import { bridge, call } from "../bridge.ts"
import { Asks } from "./Asks.tsx"
import { Button, CopyButton, IconButton, Switch } from "./basics.tsx"
import { Composer, folderMenu } from "./Composer.tsx"
import { fileIcon, Icon } from "./Icon.tsx"
import { Logo } from "./Logo.tsx"
import { everySession, RailButtons, sessionItems, web } from "./Rail.tsx"
import { Transcript } from "./Transcript.tsx"

const views: [View, string, string][] = [["normal", "Normal", "Steps are folded into one line"], ["focus", "Focus", "Only messages and changed files"], ["thinking", "Thinking", "Also shows what Claude was thinking"], ["verbose", "Verbose", "Every step is open"]]
export const viewItems = () => views.map(([id, label, note]) => ({ label, note, on: state.settings.view === id, act: () => void setView(id) }))

const page = (chat: Chat, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${chat.title.replace(/[<&]/g, "")}</title><style>body{max-width:760px;margin:40px auto;padding:0 20px;font:16px/1.6 system-ui,sans-serif;color:#1c1c1c}pre{white-space:pre-wrap;background:#f5f5f5;padding:16px;border-radius:10px}h2{font-size:14px;color:#777;margin-top:32px}</style><h1>${chat.title.replace(/[<&]/g, "")}</h1>${body}</html>`

export function Header({ chat, finding }: { chat: Chat; finding: () => void }) {
  useApp()
  const { settings } = state, home = chat.empty && !chat.loading, second = chat === state.second, info = everySession().find((s) => s.id === chat.sessionId)
  const name = shorten(chat.title.replace(/[\\/:*?"<>|]+/g, " "), 60)
  const asHtml = () => { const items = chat.items.filter((x) => x.kind === "prompt" || x.kind === "answer") as { kind: string; text: string }[], safe = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;"); return page(chat, items.map((x) => `<h2>${x.kind === "prompt" ? "You" : "Claude"}</h2><div style="white-space:pre-wrap">${safe(x.text)}</div>`).join("")) }
  const save = (ext: string, content: string) => void attempt(async () => { const path = await call("dialog:save", `${name}.${ext}`, content); if (path) notify(`Saved ${baseName(path)}`, "info") })
  return (
    <header className={`head drag ${home ? "bare" : ""}`}>
      {!railVisible() && !second && <RailButtons />}
      <h1 className="clip" title={chat.title}>{home ? "New session" : chat.title}</h1>
      {!home && <IconButton icon="Ellipsis" label="Session options" size={17} onClick={(e) => openMenu(e.currentTarget, [
        { icon: "Search", label: "Find in session", hint: "Ctrl+F", act: finding }, { icon: "List", label: "Transcript view", more: viewItems }, "line",
        ...(info ? sessionItems(info).filter((x) => x === "line" || x.label !== "Open beside") : [{ icon: "GitFork", label: "Fork into a new session", act: () => forkChat(chat) }]),
      ], { width: 268 })} />}
      <span className="grow" />
      {!home && <IconButton icon="Share" label="Export" size={17} onClick={(e) => openMenu(e.currentTarget, [
        { icon: "Copy", label: "Copy as Markdown", act: () => void navigator.clipboard.writeText(chat.toMarkdown()) }, ...(chat.lastAnswer ? [{ icon: "Clipboard", label: "Copy the last answer", act: () => void navigator.clipboard.writeText(chat.lastAnswer!) }] : []), "line" as const,
        { icon: "FileText", label: "Save as Markdown…", act: () => save("md", chat.toMarkdown()) }, { icon: "FileCode", label: "Save as a web page…", act: () => save("html", asHtml()) },
        ...(info?.pulls.length ? ["line" as const, { icon: "GitPullRequest", label: "Open pull request", out: true, act: web(info.pulls.at(-1)!) }] : []),
      ], { width: 240 })} />}
      {!home && !state.second && <IconButton icon="List" label="Environment" hint="Ctrl+Shift+E" className={settings.environment && !state.pane ? "on" : ""} onClick={() => { if (state.pane) state.pane = false; set({ environment: state.pane ? true : !settings.environment }) }} />}
      {state.second ? <IconButton icon="X" label="Close this side" onClick={() => closeSplit(chat)} /> : <IconButton icon="Columns2" label="Split view" hint="Ctrl+\" size={17} onClick={() => split()} />}
      {!state.pane && (!state.second || second) && <IconButton icon="PanelRight" label="Tools" hint="Ctrl+J" onClick={togglePane} />}
    </header>
  )
}

// ---- Environment ----
function Line({ icon, label, note, end, act, title }: { icon: string; label: string; note?: string; end?: ReactNode; act?: (e: React.MouseEvent) => void; title?: string }) {
  return <div className="env-line"><button type="button" title={title} onClick={act}><Icon name={icon} size={18} /><span className="grow clip">{label}{note && <em> · {note}</em>}</span></button>{end && <span className="end">{end}</span>}</div>
}

export function Servers({ chat }: { chat: Chat }) {
  useChat(chat)
  const [busy, setBusy] = useState("")
  useEffect(() => { if (!chat.servers) void ensure(chat).then(() => readServers(chat)).catch(() => {}) }, [chat])
  if (!chat.servers) return <p className="dim">Reading connectors…</p>
  if (!chat.servers.length) return <p className="dim">No connectors are set up. Add one in a terminal with claude mcp add, or install a plugin that brings one.</p>
  const act = async (s: Json) => {
    if (s.status === "needs-auth") { openTerminal(`claude mcp login ${/^[\w-]+$/.test(s.name) ? s.name : `"${s.name}"`}`); return notify("Finish signing in in the terminal, then choose Reconnect.", "info") }
    setBusy(s.name)
    try { await control(chat, s.status === "failed" ? { subtype: "mcp_reconnect", serverName: s.name } : { subtype: "mcp_toggle", serverName: s.name, enabled: s.status !== "connected" }, 45) } catch (error) { failure(error) }
    await readServers(chat)
    setBusy("")
  }
  const words: Record<string, [string, string]> = { connected: ["good", "Turn off"], "needs-auth": ["warn", "Sign in"], failed: ["bad", "Reconnect"], pending: ["busy", "Connecting…"], disabled: ["", "Turn on"] }
  return <ul className="servers">{[...chat.servers].sort((a, b) => Number(a.status === "connected") - Number(b.status === "connected")).map((s) => { const [dot, label] = words[s.status] ?? ["", s.status]; return <li key={s.name} title={s.error ?? undefined}><i className={`dot ${dot}`} role="img" aria-label={s.status} /><span className="grow clip">{String(s.name).replace(/^claude\.ai |^plugin:/, "")}</span>{s.status === "connected" && s.tools?.length > 0 && <span className="dim">{s.tools.length} tools</span>}<button type="button" className="quiet" disabled={busy === s.name || s.status === "pending"} onClick={() => void act(s)}>{busy === s.name ? "…" : label}</button></li> })}</ul>
}

export function Environment({ chat }: { chat: Chat }) {
  useApp()
  const [notes, setNotes] = useState<Awaited<ReturnType<Calls["files:notes"]>> | null>(null), [servers, setServers] = useState(false), [all, setAll] = useState(false)
  useEffect(() => { let current = true; void call("files:notes", chat.cwd).then((n) => { if (current) setNotes(n) }).catch(() => {}); return () => { current = false } }, [chat.cwd, chat.items.length, toolClock.value, state.tabs])
  const broken = chat.servers?.filter((s) => ["failed", "needs-auth"].includes(s.status)).length ?? 0, rules = notes?.instructions
  return (
    <aside className="environment" aria-label="Environment">
      <h2>Environment</h2>
      <Line icon={chat.worktree ? "GitBranch" : "Laptop"} label={chat.worktree ? "Worktree" : "Local"} end={<span className="dim">This computer</span>} act={() => void attempt(() => call("app:reveal", chat.cwd))} />
      <Line icon="Folder" label={baseName(chat.cwd)} note={folderOf(chat.cwd)} title={chat.cwd} act={(e) => openMenu(e.currentTarget, folderMenu(chat), { width: 300 })} />
      {chat.folders.map((f) => <Line key={f} icon="FolderPlus" label={baseName(f)} note="added" title={f} act={() => void attempt(() => call("app:reveal", f))} />)}
      <Line icon="BookText" label="Instructions" title="CLAUDE.md in this folder" end={<span className="dim">{rules ? "Edit" : "Add"}</span>} act={() => editFile("Instructions", rules ?? `${chat.cwd}/CLAUDE.md`, "What should Claude know about this folder? For example how to build it, how to test it and which style to follow.")} />
      <Line icon="Brain" label="Memory" title="What Claude remembers about this folder" end={<span className="dim">{state.settings.memory ? notes?.files.filter((f) => f.name !== "MEMORY.md").length || "" : "Off"}</span>} act={() => void openTool("memory")} />
      <Line icon="Monitor" label="Remote Control" title="Follow this session from claude.ai or your phone" end={<Switch on={chat.remote} label="Remote Control" change={(on) => void setRemote(chat, on)} />} act={() => void setRemote(chat, !chat.remote)} />
      <hr />
      <button type="button" className="fold" aria-expanded={servers} onClick={() => setServers(!servers)}><span>Connectors</span><Icon name={servers ? "ChevronDown" : "ChevronRight"} size={15} /><span className="grow" /><span className="dim">{broken ? `${broken} to reconnect` : chat.servers?.length || (chat.servers ? "None" : "")}</span></button>
      {servers && <Servers chat={chat} />}
      <hr />
      <h2>Outputs</h2>
      {chat.outputs.length === 0 && <p className="dim">Files that Claude creates or edits appear here.</p>}
      {chat.outputs.slice(0, all ? 200 : 6).map((path) => <Line key={path} icon={fileIcon(path)} label={baseName(path)} title={path} act={() => void attempt(() => openPath(path))} />)}
      {chat.outputs.length > 6 && <button type="button" className="quiet" onClick={() => setAll(!all)}>{all ? "Show less" : "Show more"}</button>}
    </aside>
  )
}

// ---- A new session ----
function Greeting() {
  const hour = new Date().getHours(), name = state.settings.name || (state.cli?.signedIn && state.cli.email?.split("@")[0]) || ""
  const [line] = useState(() => { const all = ["What’s next", hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening", "What are we building", "Ready when you are"]; return all[state.info.test ? 0 : Math.floor(Math.random() * all.length)] })
  return <h2 className="greeting">{line}{name && `, ${name}`}{line.startsWith("What") ? "?" : ""}</h2>
}
function Waiting({ chat }: { chat: Chat }) {
  const list = state.chats.filter((c) => c !== chat && (c.waiting || c.busy || c.unread)).sort((a, b) => Number(b.waiting) - Number(a.waiting)).slice(0, 4)
  return <ul className="waiting">{list.map((c) => <li key={c.key}><button type="button" onClick={() => show(c)}><Icon name="MessageCircle" size={17} /><b className={c.waiting ? "warn" : c.busy ? "link" : "good"}>{c.waiting ? "Waiting" : c.busy ? "Working" : "Done"}</b> <span className="clip">{c.title}</span></button></li>)}</ul>
}

const installCommand = bridge.platform === "win32" ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash"
/** The CLI installs and signs in on its own. This page only says how, and notices when it is done. */
function Setup() {
  const missing = !state.cli?.path, command = missing ? installCommand : "claude auth login"
  useEffect(() => { const again = () => { if (document.visibilityState === "visible") void checkCli() }, timer = setInterval(again, 6000); return () => clearInterval(timer) }, [])
  return (
    <div className="setup">
      <Logo size={52} />
      <h2>{missing ? "Install Claude Code first" : "Sign in to Claude Code"}</h2>
      <p>{missing ? "CCreen Code is a window for the Claude Code CLI, which is not on this computer yet. Run Anthropic’s installer in a terminal:" : "CCreen Code uses the Claude Code CLI on this computer, and nobody is signed in there yet. Sign in once in a terminal:"}</p>
      <div className="command-line"><code>{command}</code><CopyButton text={() => command} label="Copy command" /></div>
      <div className="ask-actions center"><Button strong onClick={() => openTerminal(command)}>Open the terminal here</Button><Button onClick={() => void checkCli()}>Check again</Button></div>
      <p className="dim">{missing ? "The command is typed for you. Press Enter to run it." : "The CLI does this by itself. This app never sees your password, codes or keys. If you use an API key, set ANTHROPIC_API_KEY instead."}</p>
      <button type="button" className="quiet" onClick={web(missing ? "https://code.claude.com/docs/en/setup" : "https://code.claude.com/docs/en/iam")}>Read more</button>
    </div>
  )
}

export function Session({ chat }: { chat: Chat }) {
  useChat(chat)
  useApp()
  const [finding, setFinding] = useState(false)
  const home = chat.empty && !chat.loading, setup = state.cli && !state.cli.signedIn && home
  useEffect(() => {
    const listen = (e: Event) => { if ((e as CustomEvent).detail === chat.key && !home) setFinding(true) }
    addEventListener("ccreen:find", listen)
    return () => removeEventListener("ccreen:find", listen)
  }, [chat, home])
  const wide = !state.second && !state.pane && state.settings.environment && !home
  return (
    <section className={`session-view ${home ? "home" : ""} ${state.second && state.focused === chat ? "focused" : ""}`} data-chat={chat.key} onPointerDownCapture={() => { if (state.focused !== chat) { state.focused = chat; changed() } }}>
      <Header chat={chat} finding={() => setFinding(true)} />
      <div className="session-body">
        <div className="main">
          {setup ? <Setup /> : home ? <div className="home-area"><Greeting /><Composer chat={chat} /><Waiting chat={chat} /></div> : <>
            <Transcript chat={chat} finding={finding} setFinding={setFinding} />
            <div className="dock"><Asks chat={chat} />{chat.asks[0]?.kind !== "question" && <Composer chat={chat} />}</div>
          </>}
        </div>
        {wide && <Environment chat={chat} />}
      </div>
    </section>
  )
}
