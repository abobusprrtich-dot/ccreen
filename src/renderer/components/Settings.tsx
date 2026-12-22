import { type ReactNode, useEffect, useRef, useState } from "react"
import { parseRule } from "../../shared/rules.ts"
import { baseName } from "../../shared/text.ts"
import type { AllRules, RuleKind, RuleScope, Settings as All } from "../../shared/types.ts"
import { applyFlags, attempt, changed, checkCli, closeModal, editFile, failure, modes, notify, openMenu, openPage, openTerminal, openTool, readUsage, restart, set, signOut, speak, state, tokens, updateCli, useApp } from "../app.ts"
import { bridge, call, keys } from "../bridge.ts"
import { Button, Finder, IconButton, Segments, Switch } from "./basics.tsx"
import { PicturePicker } from "./Avatar.tsx"
import { byKey, compactSizes, Limits, planName } from "./Cards.tsx"
import { Icon } from "./Icon.tsx"
import { Logo } from "./Logo.tsx"
import { web } from "./Rail.tsx"

const sections: ([string, string] | null)[] = [["Account", "User"], ["Usage", "BarChart3"], null, ["General", "Code"], ["Permissions", "ShieldCheck"], ["Your Claude", "Sparkles"], ["Appearance", "Palette"], ["Notifications", "Bell"], ["Privacy", "Shield"], null, ["Shortcuts", "List"], ["About", "Info"]]
const languages = ["", "English", "O‘zbekcha", "Русский", "Türkçe", "Deutsch", "Español", "Français", "Português", "Italiano", "Polski", "Українська", "Қазақша", "العربية", "हिन्दी", "Bahasa Indonesia", "日本語", "한국어", "中文"]
const accents: [All["accent"], string][] = [["blue", "Blue"], ["teal", "Teal"], ["violet", "Violet"], ["rose", "Rose"], ["amber", "Amber"], ["graphite", "Graphite"]]
export const shortcuts: [string, string][] = [["Ctrl+N", "New session"], ["Ctrl+O", "Open folder"], ["Ctrl+K", "Search sessions and actions"], ["Ctrl+F", "Find in session"], ["Ctrl+M", "Model and effort"], ["Shift+Tab", "Next permission mode"], ["Ctrl+B", "Sidebar"], ["Ctrl+J", "Tools"], ["Ctrl+\\", "Split view"], ["Ctrl+Shift+E", "Environment"], ["Ctrl+Shift+D", "Changes"], ["Ctrl+Shift+B", "Browser"], ["Ctrl+Shift+F", "Files"], ["Ctrl+`", "Terminal"], ["Ctrl+;", "Side chat"], ["Ctrl+,", "Settings"], ["Ctrl+Enter", "Send the other way while Claude works"], ["Alt+Left", "Back"], ["Esc", "Stop the task"], ["Up", "Previous message"], ["1 to 5", "Answer a question"], ["Enter", "Allow once, when the message box is empty"]]

function Pick({ label, value, options, change }: { label: string; value: string; options: [string, string][]; change: (value: string) => void }) {
  return <button type="button" className="pick" aria-label={`${label}: ${options.find(([id]) => id === value)?.[1] ?? value}`} onClick={(e) => openMenu(e.currentTarget, options.map(([id, name]) => ({ label: name, on: id === value, act: () => change(id) })), { width: 240 })}><span className="clip">{options.find(([id]) => id === value)?.[1] ?? (value || options[0][1])}</span><Icon name="ChevronDown" size={15} /></button>
}

// ---- Permission rules ----
const kinds: [RuleKind, string, string][] = [["allow", "Allowed", "Runs without asking"], ["ask", "Always asks", "Even when a wider rule allows it"], ["deny", "Never", "Refused without asking"]]
function RuleList() {
  const cwd = state.focused!.cwd
  const [scope, setScope] = useState<RuleScope>("user"), [all, setAll] = useState<AllRules | null>(null), [text, setText] = useState<Record<string, string>>({})
  const read = () => call("rules:read", cwd).then(setAll).catch(failure)
  // The CLI and your editor can change the same files while this is open.
  useEffect(() => { void read(); const again = setInterval(() => void call("rules:read", cwd).then(setAll).catch(() => {}), 1500); return () => clearInterval(again) }, [cwd])
  if (!all) return null
  const change = async (kind: RuleKind, rule: string, add: boolean) => { await attempt(() => call("rules:change", cwd, scope, kind, rule, add)); await read() }
  const add = (kind: RuleKind) => { const rule = (text[kind] ?? "").trim(); if (!rule) return; if (!parseRule(rule)) return notify("Write a tool name, with details in brackets if needed: Bash(npm test *)"); if (!all[scope][kind].includes(rule)) void change(kind, rule, true); setText({ ...text, [kind]: "" }) }
  return <>
    <div className="set-row"><div><b>Rules for</b><p>{scope === "user" ? "Every folder on this computer" : scope === "local" ? `${baseName(all.folder)}, only for you` : `${baseName(cwd)}, for everyone who uses the repository`}</p></div><Segments label="Rules for" value={scope} change={setScope} options={cwd ? [["user", "All folders"], ["local", "This folder"], ["project", "Shared"]] : [["user", "All folders"]]} /></div>
    {kinds.map(([kind, name, note]) => <section key={kind} className="rule-kind"><h4>{name} <span className="dim">{scope === "project" && kind === "allow" ? "Runs without asking, once you have trusted this folder in Claude Code itself" : note}</span></h4><ul>{all[scope][kind].map((rule) => <li key={rule}><code>{rule}</code><IconButton icon="X" label={`Remove ${rule}`} size={13} className="small" onClick={() => void change(kind, rule, false)} /></li>)}</ul>
      <form onSubmit={(e) => { e.preventDefault(); add(kind) }}><input value={text[kind] ?? ""} spellCheck={false} placeholder={kind === "allow" ? "Bash(npm test *)" : kind === "ask" ? "Bash(git push *)" : "Read(./.env)"} aria-label={`New rule: ${name}`} onChange={(e) => setText({ ...text, [kind]: e.target.value })} /><Button type="submit" disabled={!(text[kind] ?? "").trim()}>Add</Button></form></section>)}
  </>
}

export function SettingsWindow({ section }: { section: string }) {
  useApp()
  const { settings: s, cli } = state
  const [query, setQuery] = useState(""), [voices, setVoices] = useState<string[]>([]), search = useRef<HTMLElement>(null), body = useRef<HTMLDivElement>(null)
  useEffect(() => { const read = () => setVoices(speechSynthesis.getVoices().map((v) => v.name)); read(); speechSynthesis.addEventListener("voiceschanged", read); return () => speechSynthesis.removeEventListener("voiceschanged", read) }, [])
  useEffect(() => { search.current?.querySelector("input")?.focus() }, [])
  useEffect(() => { body.current?.scrollTo(0, 0); if (section === "Usage") void readUsage() }, [section])
  const words = query.trim().toLowerCase(), home = cli?.home ?? "~/.claude", settingsFile = `${home}/settings.json`, instructions = () => editFile("Personal instructions", `${home}/CLAUDE.md`, "How should Claude work with you? This applies to every folder on this computer.")
  let hits = 0
  // Search shows the rows of every section that match.
  const row = (title: string, note: ReactNode, end?: ReactNode) => { if (words && !`${title} ${typeof note === "string" ? note : ""}`.toLowerCase().includes(words)) return null; hits++; return <div className="set-row" key={title}><div><b>{title}</b>{note && <p>{note}</p>}</div>{end}</div> }
  const group = (title: string, ...rows: ReactNode[]) => { const real = rows.flat().filter(Boolean); return real.length ? <section key={title}><h3>{title}</h3>{real}</section> : null }
  const toggle = (title: string, note: string, key: "keepUpdated" | "memory" | "suggestions" | "visuals" | "followOutput" | "notify" | "sound" | "wideColumn" | "environment", after?: () => void) => row(title, note, <Switch on={s[key]} label={title} change={(on) => { set({ [key]: on }); after?.() }} />)
  const flags = (change: Partial<All>) => { set(change); void applyFlags() }

  const parts: Record<string, () => ReactNode> = {
    Account: () => <>{group("Your profile",
      row("Picture", "Only you see it. It stays on this computer", <PicturePicker />),
      row("Your name", "Used in the greeting", <input className="text" value={s.name} maxLength={40} aria-label="Your name" onChange={(e) => set({ name: e.target.value })} />))}
      {group("Account",
      row(cli?.signedIn ? cli.email ?? "Signed in" : cli?.path ? "Not signed in" : "Claude Code is not installed", cli?.signedIn ? [planName(), cli.organization].filter(Boolean).join(", ") || "Shared with the claude command on this computer" : "Signing in and out is done by Claude Code itself", cli?.signedIn ? <Button onClick={() => void signOut()}>Sign out</Button> : <span className="ends"><Button onClick={() => openTerminal("claude auth login")}>Open the terminal</Button><Button onClick={() => void checkCli()}>Check again</Button></span>),
      row("Billing", "Handled by Anthropic. This app cannot see or change it", <Button onClick={web(byKey() ? "https://platform.claude.com/settings/billing" : "https://claude.ai/settings/billing")}>Open <Icon name="ArrowUpRight" size={14} /></Button>))}</>,
    Usage: () => words ? group("Usage", row("Plan usage limits", "", <Button onClick={() => { setQuery(""); go("Usage") }}>Show</Button>)) : <><h3>Plan usage limits</h3><Limits /><div className="ask-actions"><Button onClick={() => void readUsage()}>Refresh</Button><Button onClick={web("https://claude.ai/settings/usage")}>Usage page <Icon name="ArrowUpRight" size={14} /></Button><Button onClick={() => openPage("insights")}>Insights</Button></div></>,
    General: () => <>
      {group("Your setup", row("Personal instructions", "What Claude should know in every folder", <Button onClick={instructions}>Edit</Button>),
        row("Output style", "How Claude writes. Applies when a session starts", <Pick label="Output style" value={s.outputStyle} options={state.styles.map((x) => [x === "default" ? "" : x, x === "default" ? "Default" : x])} change={(v) => { set({ outputStyle: v }); for (const c of state.chats) if (c.running && !c.busy) void restart(c) }} />),
        row("All Claude Code settings", settingsFile, <Button onClick={() => editFile("Claude Code settings", settingsFile, "{ }")}>Edit</Button>))}
      {group("Messages", row("Send with", "Shift+Enter always starts a new line", <Segments label="Send with" value={s.sendWith} change={(v) => set({ sendWith: v })} options={[["enter", "Enter"], ["ctrl", keys("Ctrl+Enter")]]} />),
        row("While Claude is working", "Hold Ctrl when you send to do the other one", <Segments label="While Claude is working" value={s.whileBusy} change={(v) => set({ whileBusy: v })} options={[["queue", "Queue"], ["steer", "Send right away"]]} />),
        row("Transcript view", "How much of the work you see", <Segments label="Transcript view" value={s.view} change={(v) => set({ view: v })} options={[["normal", "Normal"], ["focus", "Focus"], ["thinking", "Thinking"], ["verbose", "Verbose"]]} />),
        toggle("Follow the answer", "Stay at the end while Claude writes", "followOutput"), toggle("Charts and drawings", "Lets Claude show charts and small interactive pieces in the conversation. Applies when a session starts", "visuals"), toggle("Suggest a next step", "A short suggestion after Claude finishes. Uses a little of your limit. Applies when a session starts", "suggestions"))}
      {group("Claude Code", row(cli?.version ? `Version ${cli.version}` : "Installed at", cli?.path ?? "Not installed", <Button disabled={!cli?.path} onClick={() => void updateCli()}>Update</Button>), toggle("Keep Claude Code up to date", "Runs its own updater in the background, as it does in a terminal. New models come with new versions", "keepUpdated"), row("Saved prompts", "Texts you insert with /", <Button onClick={() => openPage("prompts")}>Open</Button>), row("Plugins and connectors", "", <Button onClick={() => openPage("plugins")}>Open</Button>))}</>,
    Permissions: () => <>{group("How Claude asks", row("Mode for new sessions", "Skipping permissions is always a choice for one session", <Pick label="Mode for new sessions" value={s.mode} options={modes.filter((m) => !["plan", "bypassPermissions"].includes(m.id)).map((m) => [m.id, m.name])} change={(v) => set({ mode: v as All["mode"] })} />))}{!words && <section><h3>Rules</h3><p className="dim">Claude Code reads these rules itself, so they also apply in your terminals. When rules disagree, Never wins, then Always asks.</p><RuleList /></section>}</>,
    "Your Claude": () => group("Your Claude",
      row("Language", "The language Claude answers in", <Pick label="Language" value={s.language} options={languages.map((l) => [l, l || "Same as my messages"])} change={(v) => flags({ language: v })} />), row("Personal instructions", "What Claude should know in every folder", <Button onClick={instructions}>Edit</Button>),
      toggle("Memory", "Claude notes what it learns about each folder and uses it later", "memory", () => void applyFlags()), state.focused!.cwd && row(`Memories for ${baseName(state.focused!.cwd)}`, "", <Button onClick={() => { closeModal(); openTool("memory") }}>Open</Button>),
      row("Auto-compact at", "Claude summarizes older messages when a session reaches this size", <Pick label="Auto-compact at" value={String(s.autoCompact)} options={compactSizes.map((n) => [String(n), n ? `${tokens(n)} tokens` : "Claude Code default"])} change={(v) => flags({ autoCompact: Number(v) })} />),
      row("Voice", "Reads answers aloud", <span className="ends"><Pick label="Voice" value={s.voice} options={[["", "System default"], ...voices.map((v): [string, string] => [v, v])]} change={(v) => set({ voice: v })} /><IconButton icon="Play" label="Try the voice" size={16} onClick={() => speak("Hello. This is how answers sound.")} /></span>)),
    Appearance: () => group("Appearance",
      row("Theme", "", <Segments label="Theme" value={s.theme} change={(v) => set({ theme: v })} options={[["system", "System"], ["light", "Light"], ["dark", "Dark"]]} />),
      row("Accent color", "", <div className="accents" role="radiogroup" aria-label="Accent color">{accents.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={s.accent === id} aria-label={name} title={name} data-accent={id} onClick={() => set({ accent: id })} />)}</div>),
      row("Answer font", "", <Segments label="Answer font" value={s.readingFont} change={(v) => set({ readingFont: v })} options={[["serif", "Serif"], ["sans", "Sans"]]} />), row("Text size", "", <Segments label="Text size" value={String(s.textSize)} change={(v) => set({ textSize: Number(v) })} options={[["14", "Small"], ["16", "Medium"], ["18", "Large"], ["20", "Largest"]]} />),
      toggle("Wide conversation", "Uses more of a large screen", "wideColumn"), toggle("Environment list", "Shows folder, connectors and outputs beside a session", "environment")),
    Notifications: () => group("Notifications", toggle("Tell me when Claude needs me or is done", "Only while the window is in the background", "notify"), toggle("With a sound", "", "sound")),
    Privacy: () => <>{group("Trusted folders", s.trusted.length ? s.trusted.map((f) => row(baseName(f), f, <Button onClick={() => set({ trusted: s.trusted.filter((x) => x !== f) })}>Stop trusting</Button>)) : words ? null : <p className="dim">Folders you trust appear here.</p>)}{group("Data", row("Sessions", "Claude Code keeps them on this computer in its own folder", <Button onClick={() => void attempt(() => call("app:reveal", `${home}/projects`))}>Show</Button>), row("This app", "Collects nothing and sends nothing by itself. Pictures from the web in an answer are not loaded, because that would tell their server that you read it"), row("Anthropic", "What you send to Claude is handled by Claude Code and Anthropic", <Button onClick={web("https://www.anthropic.com/legal/privacy")}>Privacy policy <Icon name="ArrowUpRight" size={14} /></Button>))}</>,
    Shortcuts: () => group("Shortcuts", shortcuts.map(([k, what]) => row(what, "", <kbd>{keys(k)}</kbd>))),
    About: () => words ? null : <div className="about"><Logo size={64} /><h3>CCreen Code</h3><p className="dim">Version {state.info.version}</p><p>An open-source desktop experience for the Claude Code CLI. Built by an enthusiast, not affiliated with Anthropic.</p><p className="dim">Claude and Claude Code are trademarks of Anthropic. This app starts the Claude Code that you installed, exactly as it is.</p><div className="ask-actions center"><Button onClick={web("https://github.com/abobusprrtich-dot/ccreen")}>Source code <Icon name="ArrowUpRight" size={14} /></Button><Button onClick={web("https://github.com/abobusprrtich-dot/ccreen/issues")}>Report a problem <Icon name="ArrowUpRight" size={14} /></Button></div></div>,
  }
  const go = (name: string) => { state.modal = { kind: "settings", section: name }; setQuery(""); changed() }
  const found = words ? Object.entries(parts).map(([name, part]) => <div key={name}>{part()}</div>) : null
  return (
    <div className="modal settings" role="dialog" aria-modal="true" aria-label="Settings">
      <header><h2>Settings</h2><IconButton icon="X" label="Close" onClick={closeModal} /></header>
      <nav ref={search}><Finder hint="Search" value={query} change={setQuery} autoFocus />{sections.map((x, i) => x === null ? <hr key={i} /> : <button key={x[0]} type="button" className={!words && section === x[0] ? "on" : ""} aria-current={!words && section === x[0] ? "page" : undefined} onClick={() => go(x[0])}><Icon name={x[1]} size={18} />{x[0]}</button>)}</nav>
      <div className="modal-body" ref={body}>{words ? <>{found}{hits === 0 && <p className="empty">No settings match.</p>}</> : (parts[section] ?? parts.General)()}</div>
    </div>
  )
}
export { bridge }
