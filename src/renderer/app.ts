import { type ReactNode, useSyncExternalStore } from "react"
import { creditsFor, modelMenu, type ModelRow } from "../shared/models.ts"
import { baseName, count, modelName, samePath, shorten } from "../shared/text.ts"
import { type CliStatus, defaultSettings, type Json, type Mode, type SessionInfo, type Settings, type View } from "../shared/types.ts"
import { bridge, call } from "./bridge.ts"
import { type Ask, Conversation, type Picture, type Queued } from "./conversation.ts"
import { pictureData } from "./pictures.ts"

// ---- State ----
/** A conversation together with everything the window knows about it. */
export class Chat extends Conversation {
  key = crypto.randomUUID()
  cwd: string
  title = "New session"
  file: string | null = null
  folders: string[] = []
  model = state.settings.model
  effort = state.settings.effort
  worktree = false
  draft = ""
  pictures: Picture[] = []
  queue: Queued[] = []
  running = false
  /** This app has already continued the session, so nobody else is expected to. */
  ours = false
  fork = false
  resumeAt?: string
  loading = false
  more = false
  window = 6_000_000
  unread = false
  commands: Json[] | null = null
  servers: Json[] | null = null
  context: Json | null = null
  remote = false
  aside: { ask: string; reply: string | null }[] = []
  version = 0
  starting: Promise<void> | null = null

  constructor(cwd: string, sessionId: string = crypto.randomUUID()) { super(sessionId); this.cwd = cwd; this.mode = state.settings.mode }
}

export type PageName = "projects" | "library" | "plugins" | "insights" | "prompts"
export type ToolKind = "changes" | "browser" | "files" | "terminal" | "side" | "tasks" | "memory"
export interface Tab { id: string; kind: ToolKind | "document" | "editor" | "image" | "diff"; title: string; path?: string; line?: number; hint?: string; rows?: string[]; picture?: Picture; dirty?: boolean; url?: string; run?: string }
export interface MenuItem { icon?: string; label: string; hint?: string; note?: string; badge?: string; value?: string; on?: boolean; act?: () => void; more?: () => (MenuItem | "line")[]; out?: boolean; danger?: boolean; disabled?: boolean }
export interface Layer { anchor: DOMRect; items?: (MenuItem | "line")[]; title?: string; node?: ReactNode; width?: number; side: "below" | "above" | "right"; owner: unknown }
export interface Dialog { title: string; text?: ReactNode; action: string; danger?: boolean; field?: { value: string; hint?: string }; done(value: string | boolean): void }
export interface Notice { id: number; text: string; tone: "bad" | "info"; action?: { label: string; act: () => void } }

export const state = {
  settings: defaultSettings as Settings,
  info: { version: "", platform: "", electron: "", test: false },
  ready: false,
  cli: null as CliStatus | null,
  sessions: null as SessionInfo[] | null,
  chats: [] as Chat[],
  current: null as Chat | null,
  second: null as Chat | null,
  focused: null as Chat | null,
  page: null as PageName | null,
  modal: null as null | { kind: "settings"; section: string } | { kind: "palette" },
  layer: null as Layer | null,
  dialogs: [] as Dialog[],
  notices: [] as Notice[],
  tabs: [] as Tab[],
  tab: null as string | null,
  pane: false,
  models: [] as Json[],
  commands: [] as Json[],
  styles: ["default"] as string[],
  usage: null as Json | null,
  limits: {} as Record<string, { used: number; resets: number | null }>,
  tick: 0,
  speaking: false,
  /** In a narrow window the sidebar lies over the session, and only while you use it. */
  railOpen: false,
}
type State = typeof state

const listeners = new Set<() => void>()
let version = 0, scheduled = false
/** Tell the interface that something changed. Changes within one frame are drawn together. */
export function changed(chat?: Chat) {
  if (chat) chat.version++
  const flush = () => { scheduled = false; version++; for (const listener of [...listeners]) listener() }
  // What you type is drawn at once. A frame later is too late: React would first put the old text back, and the cursor would jump to the end.
  if (window.event?.type === "input") return flush()
  if (scheduled) return
  scheduled = true
  // A hidden window gets no frames, but its state still has to be right.
  document.hidden ? setTimeout(flush, 30) : requestAnimationFrame(flush)
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) }
export const useApp = (): State => { useSyncExternalStore(subscribe, () => version); return state }
/** Menus have a clock of their own. Opening one must not draw a long conversation again. */
let layerVersion = 0
const layerListeners = new Set<() => void>()
const drawLayer = () => { layerVersion++; for (const listener of [...layerListeners]) listener() }
const subscribeLayer = (listener: () => void) => { layerListeners.add(listener); return () => layerListeners.delete(listener) }
export const useLayer = () => { useSyncExternalStore(subscribeLayer, () => layerVersion); return state.layer }
export const useChat = (chat: Chat): Chat => { useSyncExternalStore(subscribe, () => chat.version); return chat }

// ---- Small conversations with the person ----
let notices = 0
export function notify(text: string, tone: "bad" | "info" = "bad", action?: Notice["action"]) {
  if (!text) return
  const id = ++notices
  state.notices = [...state.notices.filter((n) => n.text !== text), { id, text, tone, action }].slice(-3)
  changed()
  setTimeout(() => dismiss(id), tone === "bad" || action ? 14000 : 5000)
}
export const dismiss = (id: number) => { state.notices = state.notices.filter((n) => n.id !== id); changed() }
export const failure = (error: unknown) => notify(error instanceof Error ? error.message : String(error))
/** Run something that may fail, and say so if it does. */
export const attempt = async <T>(what: () => Promise<T> | T): Promise<T | undefined> => { try { return await what() } catch (error) { failure(error); return undefined } }

const dialog = (d: Omit<Dialog, "done">) => new Promise<string | boolean>((done) => {
  const mine: Dialog = { ...d, done: (value) => { state.dialogs = state.dialogs.filter((x) => x !== mine); changed(); done(value) } }
  state.dialogs = [...state.dialogs, mine]
  changed()
})
export const confirm = async (d: { title: string; text?: ReactNode; action: string; danger?: boolean }) => (await dialog(d)) === true
export const askText = async (d: { title: string; text?: ReactNode; action: string; value: string; hint?: string }) => { const value = await dialog({ ...d, field: { value: d.value, hint: d.hint } }); return typeof value === "string" ? value.trim() || null : null }

export function openMenu(target: Element, items: (MenuItem | "line")[], options: { side?: Layer["side"]; width?: number; title?: string } = {}) {
  if (state.layer?.owner === target) return closeLayer()
  state.layer = { anchor: target.getBoundingClientRect(), items, side: options.side ?? "below", width: options.width, title: options.title, owner: target }
  drawLayer()
}
export function openMenuAt(x: number, y: number, items: (MenuItem | "line")[]) { state.layer = { anchor: new DOMRect(x, y, 0, 0), items, side: "below", owner: {} }; drawLayer() }
export function openCard(target: Element, node: ReactNode, side: Layer["side"], width: number) {
  if (state.layer?.owner === target) return closeLayer()
  state.layer = { anchor: target.getBoundingClientRect(), node, side, width, owner: target }
  drawLayer()
}
export const closeLayer = () => { if (state.layer) { state.layer = null; drawLayer() } }

// ---- Settings ----
const looks: (keyof Settings)[] = ["theme", "accent", "readingFont", "textSize", "wideColumn"]
export function set(change: Partial<Settings>) {
  state.settings = { ...state.settings, ...change }
  if (looks.some((key) => key in change)) applyLook()
  changed()
  void call("settings:set", change)
}
const darkness = matchMedia("(prefers-color-scheme: dark)")
export const isDark = () => state.settings.theme === "dark" || (state.settings.theme === "system" && darkness.matches)
let frame = ""
export function applyLook() {
  const s = state.settings, root = document.documentElement
  root.dataset.theme = isDark() ? "dark" : "light"
  root.dataset.accent = s.accent
  root.dataset.reading = s.readingFont
  root.dataset.platform = bridge.platform
  root.style.setProperty("--reading-size", `${s.textSize}px`)
  root.style.setProperty("--column", s.wideColumn ? "1080px" : "802px")
  const css = getComputedStyle(root)
  const look = { dark: isDark(), bar: css.getPropertyValue(state.modal ? "--bar-dim" : "--page").trim(), symbol: css.getPropertyValue("--ink").trim() }, next = JSON.stringify([look, s.theme])
  // The system draws the frame of the window again for this and holds everything up meanwhile, so ask only for a real change.
  if (next === frame) return
  frame = next
  void call("app:theme", look)
}
darkness.addEventListener("change", () => { applyLook(); changed() })

/** A session needs about 400 pixels. When the sidebar and the tools leave less than that, the sidebar steps aside. */
const narrow = () => innerWidth <= 860 || innerWidth - state.settings.railWidth < (state.pane ? 740 : state.second ? 800 : 0)
addEventListener("resize", () => { if (state.railOpen) state.railOpen = false; changed() })
export const railVisible = () => (narrow() ? state.railOpen : !state.settings.railHidden)
export function toggleRail() { if (narrow()) { state.railOpen = !state.railOpen; changed() } else set({ railHidden: !state.settings.railHidden }) }

// ---- Start ----
export async function boot() {
  const info = await call("app:info")
  state.info = info
  state.settings = info.settings
  if (info.test) Object.assign(window, { app: state })
  applyLook()
  bridge.on("engine:message", (key, m) => { const chat = byKey(key); if (chat) receive(chat, m) })
  bridge.on("engine:asked", (key, request, body) => {
    const chat = byKey(key)
    if (!chat) return
    if (body.subtype !== "can_use_tool" && body.subtype !== "elicitation") return void call("engine:refuse", key, request, `This app does not support ${body.subtype}.`)
    chat.asked(request, body)
    attention(chat, chat.asks.at(-1)!.kind === "question" ? "Claude has a question" : "Claude needs your approval")
    settled(chat)
  })
  bridge.on("engine:withdrawn", (key, request) => { const chat = byKey(key); if (chat) { chat.answered(request); settled(chat) } })
  const told = new Set<string>()
  bridge.on("engine:untrusted", (key) => {
    const chat = byKey(key)
    if (!chat || told.has(chat.cwd)) return
    told.add(chat.cwd)
    notify("Claude Code skips the shared “Allowed” rules of this folder until you trust it there. Run claude in the terminal once and confirm.", "info", { label: "Open terminal", act: () => openTerminal("claude") })
  })
  bridge.on("engine:exit", (key, reason) => {
    const chat = byKey(key)
    if (!chat) return
    const was = chat.busy
    chat.running = false
    chat.ended()
    if (was) say(chat, `Claude Code stopped before it finished.${reason ? ` ${shorten(reason, 300)}` : ""}`)
    settled(chat)
  })
  bridge.on("sessions:changed", () => void listSessions())
  bridge.on("app:open", (key) => { const chat = byKey(key); if (chat) show(chat) })
  bridge.on("app:command", (name) => commandNames[name]?.())
  setInterval(() => { if (state.chats.some((c) => c.busy)) { state.tick++; changed() } }, 1000)
  newChat(state.settings.folder)
  state.ready = true
  changed()
  await Promise.all([checkCli(), listSessions()])
  void keepCli()
}
const byKey = (key: string) => state.chats.find((c) => c.key === key)

let checking: Promise<void> | null = null
export const checkCli = () => (checking ??= (async () => {
  try {
    const was = state.cli?.signedIn
    state.cli = { version: state.cli?.version, ...(await call("cli:status")) }
    if (state.cli.signedIn) { for (const chat of state.chats) chat.signedOut = false; if (!was || !state.models.length) void readCatalog() }
    changed()
  } catch (error) { failure(error) } finally { checking = null }
})())

export async function readCatalog() {
  if (!state.cli?.path) return
  try {
    const { initialize, usage } = await call("catalog:read")
    learn(initialize)
    if (usage) state.usage = usage
    fitModels()
    changed()
  } catch { /* the first session asks again */ }
}

/** New models come with new versions of Claude Code. A session that waits continues with the new version. */
async function useNewCli({ version, updated }: { version: string; updated: boolean }) {
  if (!updated) return
  for (const chat of state.chats) if (chat.running && !chat.busy && !chat.waiting) await restart(chat)
  await checkCli()
  if (state.cli) state.cli.version = version
  await readCatalog()
  notify(`Claude Code was updated to ${version}.`, "info")
}
async function keepCli() { try { const done = await call("cli:keep"); if (done) await useNewCli(done) } catch (error) { console.warn("Claude Code was not updated:", error) } }
export async function updateCli() {
  notify("Updating Claude Code. This can take a few minutes.", "info")
  await attempt(async () => { const done = await call("cli:update"); if (done.updated) await useNewCli(done); else notify(`Claude Code ${done.version} is up to date.`, "info") })
}
function learn(answer: Json, chat?: Chat) {
  if (answer?.models?.length) state.models = answer.models
  if (answer?.claude_code_version && state.cli) state.cli.version = answer.claude_code_version
  if (answer?.available_output_styles?.length) state.styles = answer.available_output_styles
  if (answer?.commands?.length) { if (chat) chat.commands = answer.commands; else state.commands = answer.commands }
}

export async function listSessions() {
  try {
    const list = await call("sessions:list")
    for (const chat of state.chats) {
      const info = list.find((x) => x.id === chat.sessionId)
      if (info && !chat.fork) { chat.file = info.file; if (chat.started) chat.title = info.title }
    }
    state.sessions = list
  } catch (error) { state.sessions ??= []; failure(error) }
  changed()
}

// ---- Moving around ----
const trail: Chat[] = []
let place = -1
export const canGo = (step: number) => state.page !== null ? step < 0 : trail.some((c, i) => (step < 0 ? i < place : i > place) && state.chats.includes(c))
export function go(step: number) {
  if (state.page) { state.page = null; return changed() }
  for (let at = place + step; at >= 0 && at < trail.length; at += step) if (state.chats.includes(trail[at])) { place = at; return show(trail[at], true) }
}
export function show(chat: Chat, walking = false) {
  const old = state.current
  state.page = null
  state.layer = null
  state.railOpen = false
  if (state.modal) closeModal()
  if (state.second === chat) state.second = old && old !== chat ? old : null
  state.current = state.focused = chat
  chat.unread = false
  if (old && old !== chat && disposable(old) && old !== state.second) drop(old)
  if (!walking && trail[place] !== chat) { trail.splice(place + 1); trail.push(chat); place = trail.length - 1 }
  if (chat.cwd !== state.settings.folder) set({ folder: chat.cwd })
  changed()
  focusComposer()
}
const disposable = (chat: Chat) => chat.empty && !chat.busy && !chat.loading && !chat.draft && !chat.pictures.length
function drop(chat: Chat) { state.chats = state.chats.filter((c) => c !== chat); if (chat.running) void call("engine:close", chat.key) }

export const focusComposer = () => setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-chat="${state.focused?.key}"] .composer textarea`)?.focus(), 0)

export function newChat(folder: string) {
  const cwd = folder || state.current?.cwd || state.settings.folder
  const empty = state.chats.find((c) => disposable(c) && !c.started && samePath(c.cwd, cwd))
  const chat = empty ?? new Chat(cwd)
  if (!empty) state.chats = [...state.chats, chat]
  show(chat)
  return chat
}
/** An unsent draft follows you to the other folder. */
export function moveTo(folder: string) {
  const from = state.focused!
  const { draft, pictures } = from
  const wasEmpty = from.empty && !from.busy
  if (wasEmpty) { from.draft = ""; from.pictures = [] }
  const chat = newChat(folder)
  if (wasEmpty && !chat.draft) { chat.draft = draft; chat.pictures = pictures; changed(chat) }
}
export async function pickFolder() { const folder = await call("dialog:folder", state.focused?.cwd ?? ""); if (folder) moveTo(folder) }

/** Two sessions next to each other. */
export function split(chat?: Chat) {
  if (state.second && !chat) { state.second = null; state.focused = state.current; return changed() }
  const other = chat ?? new Chat(state.current!.cwd)
  if (other === state.current) return
  if (!state.chats.includes(other)) state.chats = [...state.chats, other]
  state.second = state.focused = other
  state.page = null
  other.unread = false
  changed()
  focusComposer()
}
export function closeSplit(chat: Chat) {
  if (chat === state.current && state.second) state.current = state.second
  state.second = null
  state.focused = state.current
  changed()
}

export async function openSession(info: SessionInfo, beside = false) {
  const open = state.chats.find((c) => c.sessionId === info.id && !c.fork)
  if (open) return beside ? split(open) : show(open)
  const chat = new Chat(info.cwd || state.current!.cwd, info.id)
  Object.assign(chat, { file: info.file, title: info.title, started: true, loading: true })
  state.chats = [...state.chats, chat]
  beside ? split(chat) : show(chat)
  await load(chat)
  // Keep memory in check: forget sessions that have not been looked at for a while.
  const idle = state.chats.filter((c) => ![state.current, state.second].includes(c) && !c.busy && !c.waiting && c.file && !c.draft && !c.pictures.length && !c.queue.length)
  idle.slice(0, -8).forEach(drop)
}
export async function load(chat: Chat) {
  if (!chat.file) return
  chat.loading = true
  changed(chat)
  try {
    const { entries, more } = await call("sessions:load", chat.file, chat.window)
    const fresh = new Conversation(chat.sessionId)
    for (const entry of entries) try { fresh.apply(entry, false) } catch (error) { console.error(error) }
    fresh.endTurn()
    chat.adopt(fresh)
    chat.more = more
  } catch (error) { failure(error) }
  chat.loading = false
  changed(chat)
}
export async function loadEarlier(chat: Chat) { if (chat.loading || chat.busy || !chat.more) return; chat.window *= 4; await load(chat) }

// ---- The running session ----
function settled(chat: Chat) {
  bridge.busy(chat.key, chat.busy)
  void call("app:waiting", state.chats.filter((c) => c.waiting).length)
  changed(chat)
}
function attention(chat: Chat, what: string) {
  if (chat !== state.current && chat !== state.second) chat.unread = true
  if (state.settings.notify) void call("app:notify", { title: what, body: chat.title, session: chat.key })
}
const say = (chat: Chat, text: string) => (chat === state.current || chat === state.second ? notify(text) : chat.note(text, true))

function receive(chat: Chat, m: Json) {
  const busy = chat.busy, id = chat.sessionId, had = chat.outputs.length
  if (m.type === "rate_limit_event") {
    const info = m.rate_limit_info ?? {}
    if (typeof info.utilization === "number") state.limits[info.rateLimitType ?? "usage"] = { used: info.utilization <= 1 ? info.utilization * 100 : info.utilization, resets: info.resetsAt ?? null }
    if (info.status === "rejected") say(chat, `You reached a usage limit.${info.resetsAt ? ` It resets ${new Date(info.resetsAt * 1000).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.` : ""}`)
    return changed()
  }
  try { chat.apply(m, true) } catch (error) { console.error(error) }
  if (m.type === "system" && m.subtype === "session_title_changed" && m.title) chat.title = m.title
  if (m.type === "system" && m.subtype === "init" && m.cwd && chat.worktree && !samePath(m.cwd, chat.cwd)) { chat.cwd = m.cwd; if (!trusted(m.cwd)) set({ trusted: [...state.settings.trusted, m.cwd] }) }
  if (m.type === "system" && m.subtype === "bridge_state") chat.remote = ["connected", "ready", "active"].includes(m.state)
  if (chat.sessionId !== id) chat.fork = false
  if (chat.problem) { say(chat, chat.problem); chat.problem = null }
  if (chat.signedOut) void checkCli()
  if (busy !== chat.busy) {
    settled(chat)
    if (!chat.busy) ended(chat)
  } else changed(chat)
  if (chat.outputs.length !== had) refreshTools()
}
function ended(chat: Chat) {
  const stopped = chat.queue.length === 0
  if (chat !== state.current && chat !== state.second) chat.unread = true
  if (!stopped) return void sendQueued(chat)
  attention(chat, "Claude is done")
  void readContext(chat)
  void listSessions()
  void readUsage()
  refreshTools()
}

export const trusted = (folder: string) => folder !== "" && state.settings.trusted.some((x) => x !== "" && ( samePath(x, folder) || folder.replace(/\\/g, "/").toLowerCase().startsWith(x.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() + "/")))
async function trust(folder: string) {
  if (trusted(folder)) return true
  const yes = await confirm({ title: "Do you trust this folder?", text: `${folder}\n\nClaude Code can read and change files here with your permission. It also starts the hooks and connectors that the folder’s own settings define, so continue only with code you trust.`, action: "Trust and continue" })
  if (yes) set({ trusted: [...state.settings.trusted, folder] })
  return yes
}

export async function ensure(chat: Chat) {
  if (chat.starting) return chat.starting
  if (chat.running) return
  chat.starting = begin(chat)
  try { await chat.starting } finally { chat.starting = null }
}
class Cancelled extends Error {}
async function begin(chat: Chat) {
  if (!state.cli?.path) { await checkCli(); if (!state.cli?.path) throw new Cancelled() }
  if (!chat.cwd) {
    const folder = await call("dialog:folder", "")
    if (!folder) throw new Cancelled()
    chat.cwd = folder
    set({ folder })
  }
  if (!(await trust(chat.cwd))) throw new Cancelled()
  fitModels()
  // Two programs that continue the same session at once would split its history.
  if (chat.started && !chat.ours && !chat.fork) {
    await listSessions()
    const info = state.sessions?.find((x) => x.id === chat.sessionId)
    if (info && Date.now() - info.modified < 180_000 && !(await confirm({ title: "This session may be in use", text: "It changed a moment ago and may still be open in a terminal or another app. You can also fork it and work on a separate copy.", action: "Continue here" }))) throw new Cancelled()
  }
  const answer = await call("engine:start", {
    key: chat.key, id: chat.sessionId, cwd: chat.cwd, resume: chat.started, fork: chat.fork, resumeAt: chat.resumeAt, model: chat.model, effort: chat.effort, mode: chat.mode, folders: chat.folders, worktree: chat.worktree,
  })
  chat.running = chat.ours = true
  chat.reportsState = false
  chat.resumeAt = undefined
  learn(answer, chat)
  void readServers(chat)
  // An idle session continues in a moment, so only a few keep a process.
  const idle = state.chats.filter((c) => c.running && !c.busy && !c.waiting && ![chat, state.current, state.second].includes(c))
  for (const old of idle.slice(0, -2)) { old.running = false; void call("engine:close", old.key) }
  changed(chat)
}
/** Some choices only take effect when the CLI starts. The session continues with your next message. */
export async function restart(chat: Chat) { if (chat.running) { chat.running = false; await call("engine:close", chat.key) } changed(chat) }

export async function control(chat: Chat, request: Json, seconds?: number): Promise<Json> { return call("engine:control", chat.key, request, seconds) }
/** Pass a choice on to a running session. One that is not running gets it when it starts. */
async function pass(chat: Chat, request: Json) { if (chat.starting) await chat.starting.catch(() => {}); if (chat.running) await attempt(() => control(chat, request)) }

export async function deliver(chat: Chat, text: string, pictures: Picture[]): Promise<boolean> {
  const steering = chat.busy, first = chat.empty
  const key = chat.prompt(text, pictures, { time: new Date().toISOString() })
  if (first && !chat.started) chat.title = shorten(text || "Image", 120)
  if (!steering) { chat.stopping = false; chat.say(chat.running ? "Working…" : "Starting Claude Code…"); chat.working() }
  settled(chat)
  try {
    await ensure(chat)
    if (chat.stopping) throw new Cancelled()
    const images = await Promise.all(pictures.map(async (p) => ({ type: "image", source: { type: "base64", media_type: p.media, data: await pictureData(p) } })))
    const uuid = await call("engine:send", chat.key, images.length ? [...images, ...(text ? [{ type: "text", text }] : [])] : text)
    steering ? undefined : chat.identify(key, uuid)
    if (chat.activity.startsWith("Starting")) chat.say("Working…")
    changed(chat)
    return true
  } catch (error) {
    chat.withdraw(key)
    if (!steering) chat.idle()
    if (first && !chat.started) chat.title = "New session"
    settled(chat)
    if (!(error instanceof Cancelled)) failure(error)
    return false
  }
}
export async function submit(chat: Chat, now: boolean) {
  const text = chat.draft.trim(), pictures = chat.pictures
  if (!text && !pictures.length) return
  if (!pictures.length && own(chat, text)) { chat.draft = ""; return changed(chat) }
  chat.draft = ""
  chat.pictures = []
  if (chat.busy && !now) { chat.queue = [...chat.queue, { id: crypto.randomUUID(), text, pictures }]; return changed(chat) }
  if (await deliver(chat, text, pictures)) return
  chat.draft = chat.draft ? `${text}\n${chat.draft}` : text
  chat.pictures = [...pictures, ...chat.pictures]
  changed(chat)
}
async function sendQueued(chat: Chat) {
  const [next, ...rest] = chat.queue
  if (!next || chat.busy) return
  chat.queue = rest
  if (!(await deliver(chat, next.text, next.pictures))) { chat.queue = [next, ...chat.queue]; changed(chat) }
}
export async function sendNow(chat: Chat, item: Queued) {
  chat.queue = chat.queue.filter((q) => q !== item)
  if (!(await deliver(chat, item.text, item.pictures))) { chat.queue = [item, ...chat.queue]; changed(chat) }
}
export async function stop(chat: Chat) {
  if (!chat.busy || chat.stopping) return
  chat.stopping = true
  chat.say("Stopping…")
  changed(chat)
  if (chat.starting || !chat.running) return
  try { await control(chat, { subtype: "interrupt" }) } catch (error) { chat.stopping = false; failure(error); changed(chat) }
}

/** Commands that belong to this window. Everything else goes to Claude Code. */
function own(chat: Chat, text: string): boolean {
  const command = text.toLowerCase()
  const act: Record<string, () => void> = {
    "/clear": () => newChat(chat.cwd), "/new": () => newChat(chat.cwd), "/resume": () => openPalette(), "/config": () => openSettings(), "/settings": () => openSettings(), "/permissions": () => openSettings("Permissions"),
    "/usage": () => openSettings("Usage"), "/memory": () => openTool("memory"), "/plugin": () => openPage("plugins"), "/login": () => openTerminal("claude auth login"), "/logout": () => void signOut(), "/insights": () => openPage("insights"), "/exit": () => window.close(),
  }
  if (!act[command]) return false
  act[command]()
  return true
}
export const ownCommands: [string, string][] = [["clear", "Start a new session in this folder"], ["resume", "Find an earlier session"], ["permissions", "Choose what runs without asking"], ["memory", "See what Claude remembers here"], ["insights", "Your activity on this computer"], ["config", "Open settings"]]

// ---- Answers to requests ----
export async function reply(chat: Chat, ask: Ask, response: Json) {
  try { await call("engine:reply", chat.key, ask.request, response) } catch (error) { failure(error) }
  if (response?.behavior === "allow") for (const update of response.updatedPermissions ?? []) if (update.type === "setMode" && update.mode) chat.mode = update.mode
  chat.answered(ask.request)
  settled(chat)
}
export const allow = (ask: Ask, input?: Json, updates?: Json[]) => ({ behavior: "allow", updatedInput: input ?? ask.body.input ?? {}, ...(updates?.length ? { updatedPermissions: updates } : {}) })
export const deny = (message: string, interrupt = false) => ({ behavior: "deny", message, ...(interrupt ? { interrupt: true } : {}) })

// ---- Choices of a session ----
export const modes: { id: Mode; name: string; note: string; icon: string }[] = [
  { id: "default", name: "Ask first", note: "Asks before it edits files or runs commands", icon: "Shield" },
  { id: "acceptEdits", name: "Accept edits", note: "Edits files without asking. Commands still ask", icon: "FilePen" },
  { id: "plan", name: "Plan", note: "Reads and plans, and changes nothing until you agree", icon: "Map" },
  { id: "auto", name: "Auto", note: "Checks each action and asks only when it looks risky", icon: "Sparkles" },
  { id: "bypassPermissions", name: "Skip permissions", note: "Nothing asks. Only for folders and tasks you fully trust", icon: "ShieldOff" },
]
export const efforts: [string, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra"], ["max", "Max"]]
export async function setMode(chat: Chat, mode: Mode) {
  if (mode === chat.mode) return
  if (mode === "bypassPermissions") {
    if (chat.busy) return notify("Wait for the current task to finish before you skip permissions.")
    if (!(await confirm({ title: "Skip all permissions?", text: "Claude will edit files and run any command in this session without asking. Mistakes can delete data.", action: "Skip permissions", danger: true }))) return
    chat.mode = mode
    return restart(chat) // The CLI only allows this when it starts with it.
  }
  chat.mode = mode
  if (mode !== "plan") set({ mode }) // Planning belongs to one session. New ones start the usual way.
  changed(chat)
  await pass(chat, { subtype: "set_permission_mode", mode })
}
export function nextMode(chat: Chat) { const cycle: Mode[] = ["default", "acceptEdits", "plan", "auto"]; void setMode(chat, cycle[(cycle.indexOf(chat.mode) + 1) % cycle.length]) }
export const modelOf = (chat: Chat) => state.models.find((m) => m.value === (chat.model || "default")) ?? state.models.find((m) => m.resolvedModel === chat.model)
export const modelLabel = (chat: Chat) => { const m = modelOf(chat); return m?.resolvedModel ? modelName(m.resolvedModel) : m?.displayName ?? (chat.model ? modelName(chat.model) : "Default model") }
const creditsOn = () => state.usage?.rate_limits?.extra_usage?.is_enabled === true
export const modelRows = () => modelMenu(state.models, state.cli?.plan, creditsOn())
/** A model that your plan does not include runs only after you agreed to pay for it, because Claude Code itself does not ask here. */
function fits(model: string) {
  if (!model) return true
  const credits = creditsFor(state.models.find((m) => m.value === model)?.resolvedModel ?? model, state.cli?.plan)
  return !credits || (state.settings.useCredits && (credits === "maybe" || !state.usage || creditsOn()))
}
function fitModels() {
  const wrong = [state.settings, ...state.chats].filter((x) => !fits(x.model)), name = wrong[0] && modelName(state.models.find((m) => m.value === wrong[0].model)?.resolvedModel ?? wrong[0].model)
  if (!wrong.length) return
  if (!fits(state.settings.model)) set({ model: "", effort: "" })
  for (const chat of state.chats) if (!fits(chat.model)) { chat.model = chat.effort = ""; changed(chat); void pass(chat, { subtype: "set_model", model: null }) }
  notify(`${name} is paid with usage credits on your plan, so ${modelLabel(state.focused!)} is used instead.`, "info")
}
export async function setModel(chat: Chat, row: ModelRow) {
  if (row.credits && !state.settings.useCredits) {
    const why = row.credits === "needed" ? "Your plan does not include this model, so every message with it is paid with usage credits." : "Depending on your seat, messages with this model are paid with usage credits."
    if (!(await confirm({ title: `Use ${row.name} with usage credits?`, text: `${why} Claude Code does not ask again before it bills them.`, action: "Use credits" }))) return
    set({ useCredits: true })
  }
  chat.model = row.value === "default" ? "" : row.value
  if (chat.effort && !modelOf(chat)?.supportedEffortLevels?.includes(chat.effort)) chat.effort = ""
  set({ model: chat.model, effort: chat.effort })
  changed(chat)
  await pass(chat, { subtype: "set_model", model: chat.model || null })
}
export async function setEffort(chat: Chat, effort: string) { chat.effort = effort; set({ effort }); changed(chat); await pass(chat, { subtype: "apply_flag_settings", settings: { effortLevel: effort || null } }) }
/** Language, style and memory choices reach every running session right away. */
export async function applyFlags() {
  const s = state.settings, flags = { language: s.language || null, outputStyle: s.outputStyle || null, autoCompactWindow: s.autoCompact || null, autoMemoryEnabled: s.memory ? null : false }
  await Promise.all(state.chats.filter((c) => c.running).map((c) => pass(c, { subtype: "apply_flag_settings", settings: flags })))
}

export async function readContext(chat: Chat) { if (!chat.running) return; try { const usage = await control(chat, { subtype: "get_context_usage" }, 15); if (usage.maxTokens > 0) { chat.context = usage; changed(chat) } } catch { /* asked again after the next turn */ } }
export async function readServers(chat: Chat) { if (!chat.running) return; try { chat.servers = ((await control(chat, { subtype: "mcp_status" }, 20)).mcpServers ?? []).filter((s: Json) => s.name !== "ccreen"); changed(chat) } catch { /* shown as unknown */ } }
export async function readUsage() { const chat = state.chats.find((c) => c.running); if (!chat) return; try { state.usage = await control(chat, { subtype: "get_usage" }, 25); changed() } catch { /* not every sign-in has limits */ } }
export async function setRemote(chat: Chat, on: boolean) {
  if (on && !(await confirm({ title: "Turn on Remote Control?", text: "You can then follow and steer this session from claude.ai and the Claude app. Anyone who is signed in to your Claude account can see it and write to it.", action: "Turn on" }))) return
  try { await ensure(chat); await control(chat, { subtype: "remote_control", enabled: on }, 40); chat.remote = on } catch (error) { if (!(error instanceof Cancelled)) notify(`Remote Control did not ${on ? "start" : "stop"}. ${error instanceof Error ? error.message : ""}`) }
  changed(chat)
}
export async function signOut() {
  if (state.chats.some((c) => c.busy)) return notify("Wait for running tasks to finish first.")
  if (!(await confirm({ title: "Sign out of Claude Code?", text: "This also signs out the claude command in your terminals.", action: "Sign out" }))) return
  await attempt(async () => { await call("cli:signOut"); for (const c of state.chats) c.running = false; state.usage = null; state.limits = {}; await checkCli() })
}

// ---- History ----
export async function undo(chat: Chat, checkpoint: string) {
  if (chat.busy) return notify("Wait for the current task to finish.")
  try {
    await ensure(chat)
    const plan = await control(chat, { subtype: "rewind_files", user_message_id: checkpoint, dry_run: true })
    if (!plan.canRewind) return notify(`These changes can’t be undone. ${plan.error ?? ""}`)
    const files: string[] = plan.filesChanged ?? []
    if (!files.length) return notify("These files already match the earlier version.", "info")
    if (!(await confirm({ title: files.length === 1 ? "Put 1 file back?" : `Put ${files.length} files back?`, text: `${files.map((f) => baseName(f)).slice(0, 8).join(", ")}\n\nThey return to how they were before your message. Files created since then are removed, and later edits to them are lost. Changes made by commands are not tracked.`, action: "Put back", danger: true }))) return
    await control(chat, { subtype: "rewind_files", user_message_id: checkpoint })
    chat.note(files.length === 1 ? `Put ${baseName(files[0])} back` : `Put ${files.length} files back`)
    refreshTools()
    changed(chat)
  } catch (error) { if (!(error instanceof Cancelled)) failure(error) }
}
/** Go back to an earlier message. The original session stays as it is: you continue in a copy that ends just before it. */
export function rewind(chat: Chat, item: { text: string; pictures: Picture[]; before?: string; key: string }) {
  if (!item.before) { const fresh = newChat(chat.cwd); fresh.draft = item.text; fresh.pictures = item.pictures; return changed(fresh) }
  const copy = new Chat(chat.cwd, chat.sessionId)
  copy.adopt(chat)
  copy.items = chat.items.slice(0, chat.items.findIndex((x) => x.key === item.key))
  Object.assign(copy, { title: `${chat.title} (edited)`, started: true, fork: true, ours: true, resumeAt: item.before, model: chat.model, effort: chat.effort, mode: chat.mode, folders: chat.folders, draft: item.text, pictures: item.pictures })
  state.chats = [...state.chats, copy]
  show(copy)
}
export function forkChat(chat: Chat) {
  const copy = new Chat(chat.cwd, chat.sessionId)
  copy.adopt(chat)
  Object.assign(copy, { title: `${chat.title} (copy)`, started: true, fork: true, ours: true, model: chat.model, effort: chat.effort, mode: chat.mode, folders: chat.folders })
  state.chats = [...state.chats, copy]
  show(copy)
  notify("This is a copy. Your next message continues here and leaves the original unchanged.", "info")
}
export async function renameChat(info: SessionInfo) {
  const title = await askText({ title: "Rename session", action: "Save", value: info.title })
  if (title) await attempt(async () => { await call("sessions:rename", info.file, info.id, title); await listSessions() })
}
export async function trashChat(info: SessionInfo) {
  const chat = state.chats.find((c) => c.sessionId === info.id && !c.fork)
  if (chat?.busy) return notify("Stop this session before you delete it.")
  if (!(await confirm({ title: "Delete this session?", text: `“${shorten(info.title, 90)}” moves to the ${bridge.platform === "win32" ? "Recycle Bin" : "Trash"}.`, action: "Delete", danger: true }))) return
  await attempt(async () => {
    if (chat) { if (chat.running) await call("engine:close", chat.key); state.chats = state.chats.filter((c) => c !== chat) }
    await call("sessions:trash", info.file)
    state.sessions = state.sessions?.filter((x) => x.id !== info.id) ?? null
    if (state.second === chat) closeSplit(chat!)
    if (state.current === chat || !state.current) newChat(info.cwd)
    changed()
  })
}
export async function setView(view: View) { set({ view }) }
export async function sideQuestion(chat: Chat, ask: string) {
  chat.aside = [...chat.aside, { ask, reply: null }]
  changed(chat)
  let answer: string
  try { await ensure(chat); answer = String((await control(chat, { subtype: "side_question", question: ask }, 180)).response ?? "").trim() || "There was no answer. Try asking in another way." } catch (error) { answer = error instanceof Cancelled ? "This was not asked." : `Could not ask. ${error instanceof Error ? error.message : ""}` }
  chat.aside = chat.aside.with(-1, { ask, reply: answer })
  changed(chat)
}

// ---- Pages, dialogs and tools ----
export function openPage(page: PageName) { state.page = state.page === page ? null : page; state.layer = null; state.railOpen = false; closeModal(); changed() }
export function openSettings(section = "General") { state.modal = { kind: "settings", section }; state.layer = null; applyLook(); changed() }
export function openPalette() { state.modal = { kind: "palette" }; state.layer = null; applyLook(); changed() }
export function closeModal() { if (!state.modal) return; state.modal = null; applyLook(); changed(); focusComposer() }

export const toolList: { kind: ToolKind; title: string; icon: string; keys: string }[] = [
  { kind: "changes", title: "Changes", icon: "FileDiff", keys: "Ctrl+Shift+D" }, { kind: "browser", title: "Browser", icon: "Globe", keys: "Ctrl+Shift+B" }, { kind: "files", title: "Files", icon: "Folder", keys: "Ctrl+Shift+F" },
  { kind: "terminal", title: "Terminal", icon: "SquareTerminal", keys: "Ctrl+`" }, { kind: "side", title: "Side chat", icon: "MessagesSquare", keys: "Ctrl+;" }, { kind: "tasks", title: "Background tasks", icon: "Layers", keys: "" },
]
export function openTool(kind: ToolKind) {
  let tab = state.tabs.find((t) => t.kind === kind)
  if (!tab) { tab = { id: crypto.randomUUID(), kind, title: toolList.find((t) => t.kind === kind)?.title ?? "Memory" }; state.tabs = [...state.tabs, tab] }
  state.pane = true
  state.tab = tab.id
  state.layer = null
  changed()
  return tab
}
export function openTab(tab: Omit<Tab, "id">) {
  const same = state.tabs.find((t) => t.kind === tab.kind && t.title === tab.title && t.path === tab.path)
  const next = { ...tab, id: same?.id ?? crypto.randomUUID() }
  if (same?.dirty) { state.pane = true; state.tab = same.id; return changed() }
  const papers = state.tabs.filter((t) => ["document", "image", "diff"].includes(t.kind))
  const full = !same && papers.length >= 8 ? papers[0] : null
  state.tabs = same ? state.tabs.map((t) => (t === same ? next : t)) : [...state.tabs.filter((t) => t !== full), next]
  state.pane = true
  state.tab = next.id
  if (state.modal) closeModal()
  changed()
}
export async function closeTab(tab: Tab) {
  if (tab.dirty && !(await confirm({ title: `Close ${tab.title} without saving?`, action: "Close", danger: true }))) return
  const at = state.tabs.indexOf(tab)
  state.tabs = state.tabs.filter((t) => t.id !== tab.id)
  if (state.tab === tab.id) state.tab = state.tabs[Math.min(at, state.tabs.length - 1)]?.id ?? null
  changed()
}
export function openTerminal(run?: string) { const tab = openTool("terminal"); if (run) { tab.run = run; changed() } }
export const togglePane = () => { state.pane = !state.pane; changed() }
/** Tools such as the list of changes read again after files changed. */
export const toolClock = { value: 0 }
let refresher = 0
export function refreshTools() { clearTimeout(refresher); refresher = window.setTimeout(() => { toolClock.value++; changed() }, 350) }

export async function openTarget(chat: Chat, target: string) {
  if (/^(https?|mailto):/i.test(target)) return void call("app:external", target)
  const found = await call("files:resolve", chat.cwd, target)
  if (!found) return notify(`File not found: ${shorten(target, 120)}`)
  if (!found.inside && !chat.folders.some((f) => found.path.startsWith(f)) && !chat.outputs.includes(found.path) && !(await confirm({ title: "Open a file outside this folder?", text: found.path, action: "Open" }))) return
  if (found.folder) return void attempt(() => call("app:reveal", found.path))
  openPath(found.path, Number(target.match(/(?::|#L)(\d+)/)?.[1] ?? 0))
}
export async function openPath(path: string, line = 0) {
  if (/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(path)) {
    const image = await call("files:image", path)
    if (image) return openTab({ kind: "image", title: baseName(path), path, picture: { name: baseName(path), ...image, path } })
  }
  openTab({ kind: "document", title: baseName(path), path, line })
}
export const editFile = (title: string, path: string, hint = "") => openTab({ kind: "editor", title, path, hint })

export const commandNames: Record<string, () => void> = {
  new: () => newChat(state.focused?.cwd ?? ""), folder: () => void pickFolder(), search: () => (state.modal?.kind === "palette" ? closeModal() : openPalette()), settings: () => (state.modal?.kind === "settings" ? closeModal() : openSettings()),
  rail: toggleRail, tools: togglePane, split: () => split(),
}
// ---- Reading aloud, with the voices of the operating system ----
export const spoken = (text: string) => text.replace(/```[\s\S]*?(```|$)|https?:\/\/\S+/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*`>|_~]/g, " ").replace(/\s+/g, " ").trim()
export function speak(text: string) {
  speechSynthesis.cancel()
  const say = new SpeechSynthesisUtterance(spoken(text))
  const voice = speechSynthesis.getVoices().find((v) => v.name === state.settings.voice)
  if (voice) say.voice = voice
  say.onend = say.onerror = () => { state.speaking = false; changed() }
  state.speaking = true
  speechSynthesis.speak(say)
  changed()
}
export function toggleSpeech(chat: Chat) { if (state.speaking) { speechSynthesis.cancel(); state.speaking = false; changed() } else if (chat.lastAnswer) speak(chat.lastAnswer) }
export const tokens = count
