import { randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { Worker } from "node:worker_threads"
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, protocol, screen, session, shell, type MenuItemConstructorOptions } from "electron"
import type { Calls, Events, Json, Plugin, StartOptions } from "../shared/types.ts"
import { cliStatus, configFolder, findCli, runCli, updateCli, updatesItself } from "./cli.ts"
import { Engine } from "./engine.ts"
import * as files from "./files.ts"
import { gitChanges, gitCommit } from "./git.ts"
import { changeSettings, projectsFolder, sessionFlags, settings } from "./settings.ts"
import * as terminal from "./terminal.ts"
import { visualServer } from "./visuals.ts"

const testing = Boolean(process.env.CCREEN_TEST)
if (process.env.CCREEN_DATA) app.setPath("userData", process.env.CCREEN_DATA)
app.setName("CCreen Code")
if (process.platform === "win32") app.setAppUserModelId("dev.ccreen.app")

protocol.registerSchemesAsPrivileged([{ scheme: "ccreen", privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }])

let window: BrowserWindow | null = null
const tell = <K extends keyof Events>(name: K, ...args: Parameters<Events[K]>) => { if (window && !window.isDestroyed()) window.webContents.send(name, ...args) }

// ---- Heavy reading happens in a worker, so the window never waits for a large transcript ----
// It goes away when there is nothing to read, and takes the memory it used with it.
let worker: Worker | undefined, jobs = 0, rest: NodeJS.Timeout | undefined
const waiting = new Map<number, { done(value: Json): void; fail(error: Error): void }>()
function work<T>(name: string, ...args: unknown[]): Promise<T> {
  if (!worker) {
    worker = new Worker(path.join(import.meta.dirname, "worker.mjs"))
    worker.on("message", ({ id, value, error }) => { const job = waiting.get(id); waiting.delete(id); error ? job?.fail(new Error(error)) : job?.done(value) })
    worker.on("error", (error) => { for (const job of waiting.values()) job.fail(error as Error); waiting.clear(); worker = undefined })
  }
  clearTimeout(rest)
  const over = () => { if (!waiting.size) rest = setTimeout(() => { void worker?.terminate(); worker = undefined }, 30_000) }
  return new Promise<T>((done, fail) => { waiting.set(++jobs, { done, fail }); worker!.postMessage({ id: jobs, name, args }) }).finally(over)
}
const store = () => path.join(app.getPath("userData"), "transcripts.json")

// ---- Sessions ----
const engines = new Map<string, Engine>()

async function start(options: StartOptions): Promise<Json> {
  if (!fs.existsSync(options.cwd)) throw new Error(`This folder no longer exists: ${options.cwd}`)
  const { key } = options
  await engines.get(key)?.close()
  let engine: Engine
  engine = await Engine.start(options.cwd, Engine.arguments(options, { flags: sessionFlags(), suggestions: settings().suggestions }), {
    message: (message) => { if (engines.get(key) === engine) tell("engine:message", key, message) },
    asked: (request, body) => { if (engines.get(key) === engine) tell("engine:asked", key, request, body) },
    withdrawn: (request) => tell("engine:withdrawn", key, request),
    untrusted: () => tell("engine:untrusted", key),
    exit: (reason) => { if (engines.get(key) === engine) { engines.delete(key); tell("engine:exit", key, reason) } },
  })
  engines.set(key, engine)
  try {
    const answer = await engine.control({ subtype: "initialize", ...(settings().visuals ? { sdkMcpServers: [visualServer] } : {}) }, 60)
    await engine.control({ subtype: "set_permission_mode", mode: options.mode })
    return answer
  } catch (error) {
    engines.delete(key)
    void engine.close()
    throw error
  }
}

const running = (id: string) => { const engine = engines.get(id); if (!engine?.alive) throw new Error("This session is not running."); return engine }

/** Models, commands and limits, asked once in an empty folder so no project settings are loaded. */
async function catalog(): Promise<Json> {
  const place = path.join(app.getPath("userData"), "catalog")
  fs.mkdirSync(place, { recursive: true })
  const engine = await Engine.start(place, ["--no-session-persistence"], { message() {}, asked() {}, withdrawn() {}, exit() {} })
  try {
    const initialize = await engine.control({ subtype: "initialize" }, 45)
    const usage = await engine.control({ subtype: "get_usage" }, 25).catch(() => null)
    return { initialize, usage }
  } finally { void engine.close() }
}

/** The CLI lists what is installed without a description. The plugin has one. */
function about(folder?: string): string {
  try { return String(JSON.parse(fs.readFileSync(path.join(folder!, ".claude-plugin", "plugin.json"), "utf8")).description ?? "") } catch { return "" }
}

async function plugins(): Promise<Plugin[]> {
  const { code, text } = await runCli(["plugin", "list", "--json", "--available"], 60)
  const from = text.indexOf("{")
  if (code || from < 0) throw new Error(text.slice(0, 300) || "The list of plugins could not be read.")
  const data = JSON.parse(text.slice(from))
  const own: Plugin[] = (data.installed ?? []).map((x: Json) => ({ id: x.id, name: x.displayName ?? String(x.id).split("@")[0], note: x.summary ?? x.description ?? about(x.installPath), market: String(x.id).split("@").pop(), installed: true, enabled: x.enabled === true }))
  const have = new Set(own.map((x) => x.id))
  return [...own, ...(data.available ?? []).filter((x: Json) => !have.has(x.pluginId)).map((x: Json) => ({ id: x.pluginId, name: x.name, note: x.description ?? "", market: x.marketplaceName ?? "", installed: false, enabled: false }))]
}

// ---- What the interface may ask for ----
const web = (url: string) => { try { return ["https:", "http:", "mailto:"].includes(new URL(url).protocol) } catch { return false } }

const calls: { [K in keyof Calls]: (...args: Parameters<Calls[K]>) => ReturnType<Calls[K]> | Promise<ReturnType<Calls[K]>> } = {
  "app:info": () => ({ version: app.getVersion(), platform: process.platform, electron: process.versions.electron, settings: settings(), test: testing }),
  "app:external": (url) => { if (web(url) && !testing) void shell.openExternal(url) },
  "app:reveal": (target) => { if (!fs.existsSync(target)) throw new Error("This path is no longer available."); if (!testing) fs.statSync(target).isDirectory() ? void shell.openPath(target) : shell.showItemInFolder(target) },
  "app:notify": ({ title, body, session: id }) => {
    if (window?.isFocused() || testing || !Notification.isSupported()) return
    const note = new Notification({ title, body, silent: !settings().sound })
    note.on("click", () => { window?.show(); window?.focus(); tell("app:open", id) })
    note.show()
    if (process.platform === "win32") window?.flashFrame(true)
  },
  "app:theme": ({ dark, bar, symbol }) => {
    nativeTheme.themeSource = settings().theme === "system" ? "system" : dark ? "dark" : "light"
    if (process.platform !== "darwin") window?.setTitleBarOverlay({ color: bar, symbolColor: symbol, height: 47 })
  },
  "app:waiting": (count) => { app.setBadgeCount(count) },
  "settings:set": (change) => changeSettings(change),
  "dialog:folder": async (from) => (await dialog.showOpenDialog(window!, { title: "Choose a folder for Claude to work in", message: "Choose a folder for Claude to work in", defaultPath: from || app.getPath("home"), properties: ["openDirectory", "createDirectory"] })).filePaths[0] ?? null,
  "dialog:files": async (from) => (await dialog.showOpenDialog(window!, { defaultPath: from, properties: ["openFile", "multiSelections"] })).filePaths,
  "dialog:save": async (name, content) => {
    const { filePath } = await dialog.showSaveDialog(window!, { defaultPath: path.join(app.getPath("documents"), name) })
    if (filePath) fs.writeFileSync(filePath, content)
    return filePath || null
  },
  "cli:status": () => cliStatus(),
  "cli:signOut": async () => { await Promise.all([...engines.values()].map((x) => x.close())); engines.clear(); const { code, text } = await runCli(["auth", "logout"]); if (code) throw new Error(text) },
  "cli:update": () => updateCli(),
  "cli:keep": async () => {
    const note = path.join(app.getPath("userData"), "updates.json")
    let last = 0
    try { last = JSON.parse(fs.readFileSync(note, "utf8")).at ?? 0 } catch { /* never yet */ }
    let own = {}
    try { own = JSON.parse(fs.readFileSync(path.join(configFolder(), "settings.json"), "utf8")) } catch { /* no settings */ }
    if (testing || !settings().keepUpdated || Date.now() - last < 12 * 3600_000 || !updatesItself(await findCli(), process.env, own)) return null
    fs.writeFileSync(note, JSON.stringify({ at: Date.now() }))
    return updateCli()
  },
  "plugins:list": plugins,
  "plugins:change": async (verb, id) => {
    if (!["install", "uninstall", "enable", "disable"].includes(verb) || id.startsWith("-")) throw new Error("Not possible.")
    const { code, text } = await runCli(["plugin", verb, id], 180)
    if (code) throw new Error(text.slice(0, 400))
    for (const engine of engines.values()) if (engine.alive) void engine.control({ subtype: "reload_plugins" }).catch(() => {})
  },
  "sessions:list": () => work("listSessions", projectsFolder()),
  "sessions:load": (file, size) => work("loadSession", file, size),
  "sessions:rename": (file, id, title) => work("renameSession", file, id, title),
  "sessions:trash": async (file) => { if (!file.endsWith(".jsonl")) throw new Error("Not a session."); testing ? fs.rmSync(file) : await shell.trashItem(file) },
  "sessions:library": () => work("library", projectsFolder(), store(), app.getPath("temp")),
  "sessions:insights": () => work("insights", projectsFolder(), store()),
  "sessions:search": (query) => work("searchSessions", projectsFolder(), query),
  "engine:start": start,
  "engine:send": (id, content) => running(id).send(content),
  "engine:control": (id, request, seconds) => running(id).control(request, seconds),
  "engine:reply": (id, request, response) => running(id).reply(request, response),
  "engine:refuse": (id, request, error) => running(id).refuse(request, error),
  "engine:close": async (id) => { const engine = engines.get(id); engines.delete(id); await engine?.close() },
  "catalog:read": catalog,
  "git:changes": (cwd) => (cwd ? gitChanges(cwd) : null),
  "git:commit": gitCommit,
  "files:find": (cwd, query, count) => (cwd ? files.findFiles(cwd, query, count) : []),
  "files:list": (folder) => (folder ? files.listFolder(folder) : []),
  "files:open": files.openFile,
  "files:write": files.writeFile,
  "files:image": files.readImage,
  "files:resolve": files.resolveTarget,
  "files:notes": (cwd) => (cwd ? files.notes(cwd) : { folder: "", files: [], instructions: null }),
  "rules:read": files.readRules,
  "rules:change": files.changeRule,
  "visual:put": (html) => { const id = randomUUID(); drawings.set(id, html); if (drawings.size > 200) drawings.delete(drawings.keys().next().value!); return `ccreen://visual/${id}` },
  "terminal:open": (cwd, columns, rows) => terminal.openTerminal(cwd, columns, rows, { data: (id, text) => tell("terminal:data", id, text), exit: (id) => tell("terminal:exit", id) }),
  "terminal:write": (id, data) => { terminal.writeTerminal(id, data) },
  "terminal:resize": (id, columns, rows) => { terminal.resizeTerminal(id, columns, rows) },
  "terminal:close": (id) => terminal.closeTerminal(id),
}

function answerCalls() {
  for (const [name, call] of Object.entries(calls)) {
    ipcMain.handle(name, async (event, ...args) => {
      // Only the app's own page may ask. Frames with drawings from an answer and web pages may not.
      if (event.senderFrame !== window?.webContents.mainFrame) throw new Error("Not allowed.")
      // Failures travel as values. The page decides how to tell them.
      try { return { value: await (call as (...args: unknown[]) => unknown)(...args) } } catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
    })
  }
}

// ---- Pages ----
// The interface comes from its own address with a strict policy. Drawings from an answer get another one: scripts may run there, but nothing can be loaded or sent.
const drawings = new Map<string, string>()
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".map": "application/json" }
const pagePolicy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src ccreen://visual; media-src 'self' blob:; base-uri 'none'; form-action 'none'"
const drawingPolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"

function servePages() {
  const root = path.join(import.meta.dirname, "ui")
  protocol.handle("ccreen", async (request) => {
    const { host, pathname } = new URL(request.url)
    if (host === "visual") {
      const html = drawings.get(pathname.slice(1))
      return new Response(html ?? "", { status: html === undefined ? 404 : 200, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": drawingPolicy } })
    }
    const file = path.join(root, path.normalize(decodeURIComponent(pathname)))
    if (host !== "app" || !file.startsWith(root + path.sep)) return new Response("", { status: 404 })
    try { return new Response(new Uint8Array(await fs.promises.readFile(file)), { headers: { "content-type": types[path.extname(file)] ?? "application/octet-stream", "content-security-policy": pagePolicy } }) } catch { return new Response("", { status: 404 }) }
  })
}

// ---- Window ----

function createWindow() {
  const saved = settings().bounds, area = screen.getPrimaryDisplay().workAreaSize
  const visible = saved?.x !== undefined && screen.getAllDisplays().some(({ workArea: a }) => saved.x! < a.x + a.width - 80 && saved.x! + saved.width > a.x + 80 && saved.y! >= a.y - 10 && saved.y! < a.y + a.height - 80)
  window = new BrowserWindow({
    width: saved?.width ?? Math.min(1440, Math.round(area.width * 0.92)), height: saved?.height ?? Math.min(920, Math.round(area.height * 0.92)), ...(visible ? { x: saved!.x, y: saved!.y } : {}),
    minWidth: 480, minHeight: 420, show: false, title: "CCreen Code", backgroundColor: nativeTheme.shouldUseDarkColors ? "#17181a" : "#ffffff", titleBarStyle: "hidden", trafficLightPosition: { x: 16, y: 16 },
    ...(process.platform === "darwin" ? {} : { titleBarOverlay: { color: "#17181a", symbolColor: "#e8e8e8", height: 47 } }),
    ...(process.platform === "linux" ? { icon: nativeImage.createFromPath(path.join(import.meta.dirname, "icon.png")) } : {}),
    webPreferences: { preload: path.join(import.meta.dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: true, spellcheck: true },
  })
  if (saved?.maximized) window.maximize()
  window.once("ready-to-show", () => testing ? window?.showInactive() : window?.show())
  window.on("focus", () => { window?.flashFrame(false); tell("sessions:changed") })
  window.on("close", (event) => {
    if (!window) return
    const bounds = window.getNormalBounds()
    changeSettings({ bounds: { ...bounds, maximized: window.isMaximized() } })
    if (busy.size && !testing && !leaving) {
      event.preventDefault()
      void dialog.showMessageBox(window, { type: "question", buttons: ["Stop and close", "Cancel"], defaultId: 1, cancelId: 1, message: "A task is still running.", detail: "Closing CCreen Code stops it. The session itself is saved." }).then(({ response }) => { if (!response) { leaving = true; window?.close() } })
    }
  })
  window.on("closed", () => (window = null))
  // Links open in your browser. The app's own page never goes anywhere else.
  window.webContents.setWindowOpenHandler(({ url }) => { calls["app:external"](url); return { action: "deny" } })
  window.webContents.on("will-navigate", (event) => event.preventDefault())
  window.webContents.on("will-attach-webview", (event, preferences, params) => {
    delete preferences.preload
    Object.assign(preferences, { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true })
    if (params.partition !== "persist:browser" || (params.src && params.src !== "about:blank" && !/^https?:/.test(params.src))) event.preventDefault()
  })
  window.webContents.on("did-attach-webview", (_, guest) => {
    guest.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void guest.loadURL(url); return { action: "deny" } })
    guest.on("will-navigate", (event) => { if (!/^https?:/.test(event.url)) event.preventDefault() })
  })
  window.webContents.on("context-menu", (_, p) => {
    const items: MenuItemConstructorOptions[] = []
    for (const word of p.dictionarySuggestions.slice(0, 4)) items.push({ label: word, click: () => window?.webContents.replaceMisspelling(word) })
    if (items.length) items.push({ type: "separator" })
    if (p.isEditable) items.push({ role: "cut", enabled: p.editFlags.canCut }, { role: "copy", enabled: p.editFlags.canCopy }, { role: "paste", enabled: p.editFlags.canPaste }, { role: "selectAll" })
    else if (p.selectionText.trim()) items.push({ role: "copy" })
    if (p.linkURL && web(p.linkURL)) items.push({ label: "Copy link", click: () => void window?.webContents.executeJavaScript(`navigator.clipboard.writeText(${JSON.stringify(p.linkURL)})`) })
    if (items.length) Menu.buildFromTemplate(items).popup()
  })
  void window.loadURL("ccreen://app/index.html")
}

const busy = new Set<string>()
let leaving = false
ipcMain.on("busy", (_, id: string, on: boolean) => { on ? busy.add(id) : busy.delete(id); window?.setProgressBar(busy.size ? 2 : -1) })

function menu() {
  const command = (label: string, name: string, accelerator?: string): MenuItemConstructorOptions => ({ label, accelerator, click: () => tell("app:command", name) })
  const mac = process.platform === "darwin"
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: "appMenu" } as MenuItemConstructorOptions] : []),
    { label: "File", submenu: [command("New session", "new", "CmdOrCtrl+N"), command("Open folder…", "folder", "CmdOrCtrl+O"), command("Search", "search", "CmdOrCtrl+K"), command("Settings", "settings", "CmdOrCtrl+,"), { type: "separator" }, mac ? { role: "close" } : { role: "quit" }] },
    { role: "editMenu" },
    { label: "View", submenu: [command("Sidebar", "rail", "CmdOrCtrl+B"), command("Tools", "tools", "CmdOrCtrl+J"), command("Split view", "split", "CmdOrCtrl+\\"), { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" }, ...(app.isPackaged ? [] : [{ role: "toggleDevTools" } as MenuItemConstructorOptions])] },
    { role: "windowMenu" },
  ]))
}

if (!testing && !app.requestSingleInstanceLock()) app.quit()
app.on("second-instance", () => { if (window?.isMinimized()) window.restore(); window?.focus() })
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit() })
app.on("activate", () => { if (!window) createWindow() })
let ended = false
app.on("before-quit", (event) => {
  terminal.closeTerminals()
  if (ended || !engines.size) return
  event.preventDefault()
  ended = true
  void Promise.allSettled([...engines.values()].map((x) => x.close())).then(() => app.quit())
})

void app.whenReady().then(() => {
  // Web pages in the browser tool get no access to the camera, the microphone, your location or anything else, and cannot download.
  const guests = session.fromPartition("persist:browser")
  guests.setPermissionRequestHandler((_, __, answer) => answer(false))
  guests.setPermissionCheckHandler(() => false)
  guests.on("will-download", (event) => event.preventDefault())
  session.defaultSession.setPermissionRequestHandler((_, permission, answer) => answer(["clipboard-sanitized-write", "media", "fullscreen"].includes(permission)))
  void findCli()
  servePages()
  answerCalls()
  menu()
  createWindow()
})
