/** Data that arrives from the CLI. Its shape is checked where it is used. */
// biome-ignore lint: protocol messages are open-ended
export type Json = any

export type Mode = "default" | "acceptEdits" | "plan" | "auto" | "bypassPermissions"
export type View = "normal" | "focus" | "thinking" | "verbose"

export interface SessionInfo {
  id: string
  file: string
  cwd: string
  title: string
  modified: number
  size: number
  pulls: string[]
}

export interface Transcript {
  entries: Json[]
  /** Earlier messages exist that were not read. */
  more: boolean
}

export interface CliStatus {
  path: string | null
  version?: string
  signedIn: boolean
  email?: string
  plan?: string
  method?: string
  organization?: string
  /** The folder where the CLI keeps its settings and sessions. */
  home: string
  error?: string
}

export interface StartOptions {
  /** How the interface knows this conversation. It stays the same when a copy gets its own session. */
  key: string
  id: string
  cwd: string
  resume: boolean
  fork?: boolean
  /** Continue from this message and leave out what came after it. */
  resumeAt?: string
  model?: string
  effort?: string
  mode: Mode
  folders?: string[]
  worktree?: boolean
}

export interface Settings {
  theme: "system" | "light" | "dark"
  accent: "blue" | "teal" | "violet" | "rose" | "amber" | "graphite"
  readingFont: "serif" | "sans"
  textSize: number
  wideColumn: boolean
  view: View
  sendWith: "enter" | "ctrl"
  whileBusy: "queue" | "steer"
  followOutput: boolean
  notify: boolean
  sound: boolean
  name: string
  /** A small square picture as a data address, or nothing for the first letter of the name. */
  picture: string
  model: string
  effort: string
  /** You agreed that models outside your plan may use usage credits. */
  useCredits: boolean
  /** Let Claude Code run its own updater, as it does in a terminal. */
  keepUpdated: boolean
  mode: Mode
  language: string
  outputStyle: string
  voice: string
  autoCompact: number
  memory: boolean
  suggestions: boolean
  visuals: boolean
  folder: string
  trusted: string[]
  pinned: string[]
  folded: string[]
  railHidden: boolean
  railWidth: number
  environment: boolean
  paneWidth: number
  prompts: SavedPrompt[]
  bounds?: { x?: number; y?: number; width: number; height: number; maximized?: boolean }
}

export interface SavedPrompt { id: string; name: string; text: string }

export const defaultSettings: Settings = {
  theme: "system", accent: "blue", readingFont: "serif", textSize: 16, wideColumn: false, view: "normal", sendWith: "enter", whileBusy: "queue",
  followOutput: true, notify: true, sound: false, name: "", picture: "", model: "", effort: "", useCredits: false, keepUpdated: true, mode: "default", language: "", outputStyle: "", voice: "", autoCompact: 0,
  memory: true, suggestions: true, visuals: true, folder: "", trusted: [], pinned: [], folded: [], railHidden: false, railWidth: 298, environment: true,
  paneWidth: 640, prompts: [],
}

export interface FileChange { path: string; rows: string[]; plus: number; minus: number; created: boolean }
export interface GitState { branch: string; files: FileChange[] }
export interface FolderEntry { name: string; path: string; folder: boolean }
export interface MadeFile { path: string; session: string; title: string; at: number }
export interface Plugin { id: string; name: string; note: string; market: string; installed: boolean; enabled: boolean }
export type RuleKind = "allow" | "ask" | "deny"
export type RuleScope = "user" | "project" | "local"
export type Rules = Record<RuleKind, string[]>
/** `folder` is where the CLI keeps the personal rules for a session. */
export type AllRules = Record<RuleScope, Rules> & { folder: string }
export interface OpenedFile { path: string; text: string | null; stamp: number; size: number }

/** Totals read from the transcripts on this computer. Nothing leaves it. */
export interface Insights {
  days: { day: string; sessions: number; prompts: number; output: number; input: number }[]
  models: { name: string; output: number }[]
  tools: { name: string; count: number }[]
  projects: { name: string; prompts: number }[]
  sessions: number
  prompts: number
  output: number
  hours: number[]
}

/** Everything the interface may ask the main process to do. */
export interface Calls {
  "app:info": () => { version: string; platform: string; electron: string; settings: Settings; test: boolean }
  "app:external": (url: string) => void
  "app:reveal": (path: string) => void
  "app:notify": (note: { title: string; body: string; session: string }) => void
  "app:theme": (colors: { dark: boolean; bar: string; symbol: string }) => void
  "app:waiting": (count: number) => void
  "settings:set": (change: Partial<Settings>) => Settings
  "dialog:folder": (start: string) => string | null
  "dialog:files": (start: string) => string[]
  "dialog:save": (name: string, content: string) => string | null
  "cli:status": () => CliStatus
  "cli:signOut": () => void
  "cli:update": () => { version: string; updated: boolean; text: string }
  /** Updates Claude Code if it is time and nobody turned that off. Null means that nothing was done. */
  "cli:keep": () => { version: string; updated: boolean; text: string } | null
  "plugins:list": () => Plugin[]
  "plugins:change": (verb: "install" | "uninstall" | "enable" | "disable", id: string) => void
  "sessions:list": () => SessionInfo[]
  "sessions:load": (file: string, window: number) => Transcript
  "sessions:rename": (file: string, id: string, title: string) => void
  "sessions:trash": (file: string) => void
  "sessions:library": () => MadeFile[]
  "sessions:insights": () => Insights
  "sessions:search": (query: string) => { id: string; excerpt: string }[]
  "engine:start": (options: StartOptions) => Json
  "engine:send": (id: string, content: Json) => string
  "engine:control": (id: string, request: Json, seconds?: number) => Json
  "engine:reply": (id: string, request: string, response: Json) => void
  "engine:refuse": (id: string, request: string, error: string) => void
  "engine:close": (id: string) => void
  "catalog:read": () => Json
  "git:changes": (cwd: string) => GitState | null
  "git:commit": (cwd: string, message: string) => string
  "files:find": (cwd: string, query: string, count: number) => string[]
  "files:list": (folder: string) => FolderEntry[]
  "files:open": (path: string) => OpenedFile
  "files:write": (path: string, text: string, stamp: number) => number
  "files:image": (path: string) => { data: string; media: string } | null
  "files:resolve": (cwd: string, target: string) => { path: string; folder: boolean; inside: boolean } | null
  "files:notes": (cwd: string) => { folder: string; files: { name: string; path: string; at: number }[]; instructions: string | null }
  "rules:read": (cwd: string) => AllRules
  "rules:change": (cwd: string, scope: RuleScope, kind: RuleKind, rule: string, add: boolean) => void
  "visual:put": (html: string) => string
  "terminal:open": (cwd: string, columns: number, rows: number) => string
  "terminal:write": (id: string, data: string) => void
  "terminal:resize": (id: string, columns: number, rows: number) => void
  "terminal:close": (id: string) => void
}

/** Everything the main process may tell the interface. */
export interface Events {
  "engine:message": (id: string, message: Json) => void
  "engine:asked": (id: string, request: string, body: Json) => void
  "engine:withdrawn": (id: string, request: string) => void
  "engine:untrusted": (id: string) => void
  "engine:exit": (id: string, reason: string | null) => void
  "terminal:data": (id: string, data: string) => void
  "terminal:exit": (id: string) => void
  "sessions:changed": () => void
  "app:open": (session: string) => void
  "app:command": (name: string) => void
}

export interface Bridge {
  invoke<K extends keyof Calls>(name: K, ...args: Parameters<Calls[K]>): Promise<Awaited<ReturnType<Calls[K]>>>
  on<K extends keyof Events>(name: K, listener: Events[K]): () => void
  /** The path of a file dropped or pasted into the window. */
  pathOf(file: File): string
  platform: string
}
