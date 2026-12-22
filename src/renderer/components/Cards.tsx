import { type ReactNode, useEffect, useState } from "react"
import type { Json } from "../../shared/types.ts"
import { applyFlags, changed, type Chat, closeLayer, deliver, openMenu, openSettings, readContext, readUsage, set, state, tokens, useApp } from "../app.ts"
import { Button, IconButton } from "./basics.tsx"
import { Icon } from "./Icon.tsx"

const swatches: Record<string, string> = { Messages: "var(--s1)", "MCP tools": "var(--s2)", "System tools": "var(--s3)", "System prompt": "var(--s4)", "Memory files": "var(--s7)", "Custom agents": "var(--s5)" }
const swatch = (c: Json) => (c.kind === "buffer" ? "#7a7a7a" : c.kind === "free" ? "var(--button)" : c.kind === "deferred" ? "#6a6a6a" : swatches[c.name] ?? "#a6a6a6")
export const compactSizes = [0, 100_000, 200_000, 300_000, 500_000, 1_000_000]

/** What fills the context window, and the button that makes room. */
export function ContextCard({ chat }: { chat: Chat }) {
  useApp()
  const data = chat.context
  if (!data) return null
  const used: number = data.totalTokens, max: number = data.maxTokens, share = (used / max) * 100, kinds: Json[] = (data.categories ?? []).filter((c: Json) => c.tokens > 0)
  const order = ["used", "buffer", "free", "deferred"], sorted = kinds.map((c) => ({ ...c, kind: c.kind ?? "used" })).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  const parts: [string, { name: string; tokens: number }[]][] = [
    ["Memory files", (data.memoryFiles ?? []).map((x: Json) => ({ name: String(x.path).split(/[\\/]/).pop()!, tokens: x.tokens }))], ["MCP tools", (data.mcpTools ?? []).filter((x: Json) => x.isLoaded !== false)],
    ["Skills", data.skills?.skillFrontmatter ?? []], ["MCP tools (deferred)", (data.mcpTools ?? []).filter((x: Json) => x.isLoaded === false)],
  ]
  const limit = state.settings.autoCompact || data.autoWindow || max
  return (
    <div className="card-pop context">
      <h3>Context</h3>
      <div className="line"><span className={share >= 90 ? "bad" : share >= 70 ? "warn" : ""}>{share.toFixed(0)}% used</span><span className="dim">{tokens(used)} / {tokens(max)}</span></div>
      <div className="stack" aria-hidden="true">{sorted.filter((c) => c.kind !== "deferred").map((c, i) => <i key={i} style={{ flexGrow: c.tokens, background: swatch(c) }} />)}</div>
      <div className="line"><span>Auto-compact at</span><button type="button" className="quiet ink" onClick={(e) => { const target = e.currentTarget; openMenu(target, compactSizes.filter((s) => s <= max).map((size) => ({ label: size ? `${tokens(size)} tokens` : "Claude Code default", on: state.settings.autoCompact === size, act: () => { set({ autoCompact: size }); void applyFlags().then(() => readContext(chat)) } })), { side: "above", width: 220 }) }}>{tokens(limit)} <Icon name="ChevronDown" size={14} /></button></div>
      <p className="dim">Lower uses less of your limit. Claude summarizes older messages sooner.</p>
      <ul className="kinds">{sorted.map((c, i) => <li key={i} className={i > 0 && (c.kind === "free" ? "buffer" : c.kind) !== (sorted[i - 1].kind === "free" ? "buffer" : sorted[i - 1].kind) ? "apart" : ""}><i style={{ background: swatch(c) }} /><span className="grow">{c.name}</span><span className="dim">{tokens(c.tokens)}</span><b>{c.kind === "deferred" ? "—" : `${((c.tokens / max) * 100).toFixed(1)}%`}</b></li>)}</ul>
      {parts.filter(([, list]) => list.length).map(([title, list]) => <details key={title}><summary><Icon name="ChevronRight" size={14} /><span className="grow">{title}</span><span className="dim">{list.length}</span></summary><ul>{[...list].sort((a, b) => (b.tokens ?? 0) - (a.tokens ?? 0)).slice(0, 60).map((x, i) => <li key={i}><span className="grow clip">{x.name}</span><span className="dim">{tokens(x.tokens ?? 0)}</span></li>)}</ul></details>)}
      <div className="line foot"><span className="dim">{data.autoCompactThreshold > used ? `${tokens(data.autoCompactThreshold - used)} until auto-compact` : ""}</span><Button disabled={chat.busy} onClick={() => { closeLayer(); void deliver(chat, "/compact", []) }}>Compact session</Button></div>
    </div>
  )
}

const names: Record<string, string> = { five_hour: "5-hour limit", seven_day: "Weekly, all models", seven_day_opus: "Weekly, Opus", seven_day_sonnet: "Weekly, Sonnet", extra_usage: "Extra usage", overage: "Extra usage" }
export interface Limit { name: string; used: number; resets: Date | null }
const moment = (value: Json): Date | null => { if (value === null || value === undefined) return null; const d = typeof value === "number" ? new Date(value * 1000) : new Date(value); return Number.isNaN(d.getTime()) ? null : d }
export function limits(): Limit[] {
  const list: Limit[] = []
  for (const [kind, value] of Object.entries<Json>(state.usage?.rate_limits ?? {})) for (const one of Array.isArray(value) ? value : [value]) {
    const used = one?.used_percentage ?? one?.utilization
    if (typeof used === "number") list.push({ name: one.display_name ?? names[kind] ?? kind.replace(/_/g, " "), used: Math.min(100, Math.max(0, used)), resets: moment(one.resets_at ?? one.resetsAt) })
  }
  for (const [kind, one] of Object.entries(state.limits)) { const name = names[kind] ?? kind.replace(/_/g, " "); if (!list.some((x) => x.name === name)) list.push({ name, used: Math.min(100, one.used), resets: moment(one.resets) }) }
  return list
}
const resets = (at: Date | null) => {
  if (!at) return ""
  const minutes = (at.getTime() - Date.now()) / 60000
  if (minutes < 1) return "Resets soon"
  return minutes < 1440 ? `Resets in ${minutes >= 60 ? `${Math.floor(minutes / 60)} hr ` : ""}${Math.floor(minutes % 60)} min` : `Resets ${at.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`
}
export const byKey = () => /key/i.test(state.cli?.method ?? "")
export const planName = () => { const p = state.cli?.plan; return p ? p[0].toUpperCase() + p.slice(1).replace(/_/g, " ") : byKey() ? "API key" : "" }

export function Limits(): ReactNode {
  useApp()
  const list = limits(), cost = state.usage?.session?.total_cost_usd
  return <div className="limits">
    {list.map((l) => <div key={l.name}><div className="line"><span>{l.name}</span><span className="dim">{resets(l.resets)}{l.resets && "   "}{l.used.toFixed(0)}%</span></div><div className="track"><i className={l.used >= 90 ? "bad" : l.used >= 75 ? "warn" : ""} style={{ width: `${Math.max(1, l.used)}%` }} /></div></div>)}
    {!list.length && <p className="dim">{byKey() ? "This sign-in pays per use, so there are no plan limits." : "Limits appear after your next message."}</p>}
    {byKey() && cost > 0 && <p>This session: ${cost.toFixed(2)}</p>}
  </div>
}
export function UsageCard() {
  const [reading, setReading] = useState(true)
  useEffect(() => { void readUsage().finally(() => { setReading(false); changed() }) }, [])
  return <div className="card-pop"><div className="line"><h3 className="dim">Plan usage limits{planName() && `, ${planName()}`}</h3><button type="button" className="quiet" onClick={() => { closeLayer(); openSettings("Usage") }}>See all</button></div><Limits />{reading && <span className="visually-hidden">Reading</span>}</div>
}
export { IconButton }
