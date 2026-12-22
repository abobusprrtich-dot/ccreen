import "./main.css"
import { Component, type ReactNode, useEffect } from "react"
import { createRoot } from "react-dom/client"
import { boot, closeLayer, closeModal, commandNames, changed, failure, go, openTool, railVisible, set, state, stop, togglePane, toggleRail, type ToolKind, useApp } from "./app.ts"
import { mac } from "./bridge.ts"
import { IconButton } from "./components/basics.tsx"
import { Layers } from "./components/Layers.tsx"
import { InsightsPage, Library, Plugins, Projects, Prompts } from "./components/Pages.tsx"
import { Palette } from "./components/Palette.tsx"
import { Pane } from "./components/Pane.tsx"
import { Rail, RailButtons } from "./components/Rail.tsx"
import { Session } from "./components/Session.tsx"
import { SettingsWindow } from "./components/Settings.tsx"

/** A mistake in one part must not take the whole window with it. */
class Guard extends Component<{ children: ReactNode; name: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError = (error: Error) => ({ error })
  componentDidCatch(error: Error) { console.error(this.props.name, error) }
  render() { return this.state.error ? <div className="broken"><p>Something went wrong in this part: {this.state.error.message}</p><button type="button" className="button" onClick={() => this.setState({ error: null })}>Try again</button></div> : this.props.children }
}

const pages = { projects: Projects, library: Library, plugins: Plugins, insights: InsightsPage, prompts: Prompts }
const tools: Record<string, ToolKind> = { KeyD: "changes", KeyB: "browser", KeyF: "files" }
/** On a Mac the menu bar answers these. */
const inMenu = new Set(["N", "O", "K", ",", "B", "J", "\\"])

function shortcuts(e: KeyboardEvent) {
  // Command and ` switches windows on a Mac, so the terminal keeps Control there.
  const control = mac ? e.metaKey || (e.ctrlKey && e.code === "Backquote") : e.ctrlKey, key = e.key.length === 1 ? e.key.toUpperCase() : e.key
  if (e.key === "Escape") {
    if (state.layer) closeLayer()
    else if (state.modal) closeModal()
    else if (state.page) { state.page = null; changed() }
    else if (state.focused?.busy && !(document.activeElement as HTMLElement | null)?.closest(".xterm, .editor, .address, .side")) void stop(state.focused)
    else return
    return e.preventDefault()
  }
  if (e.altKey && !control && (key === "ArrowLeft" || key === "ArrowRight")) { go(key === "ArrowLeft" ? -1 : 1); return e.preventDefault() }
  if (!control || e.altKey) return
  // Letters count by their place on the keyboard as well, so shortcuts work with a Cyrillic or any other layout.
  if (e.shiftKey) { const code = /^[A-Z]$/.test(key) ? `Key${key}` : e.code; if (tools[code]) openTool(tools[code]); else if (code === "KeyE") { state.pane = false; set({ environment: !state.settings.environment }) } else return; return e.preventDefault() }
  const place: Record<string, string> = { KeyN: "N", KeyO: "O", KeyK: "K", KeyF: "F", KeyM: "M", KeyB: "B", KeyJ: "J", Comma: ",", Backquote: "`", Semicolon: ";", Backslash: "\\" }
  const acts: Record<string, () => void> = {
    N: commandNames.new, O: commandNames.folder, K: commandNames.search, B: commandNames.rail, J: togglePane, "\\": commandNames.split, ",": commandNames.settings, "`": () => void openTool("terminal"), ";": () => void openTool("side"),
    F: () => dispatchEvent(new CustomEvent("ccreen:find", { detail: state.focused?.key })), M: () => document.querySelector<HTMLElement>(`[data-chat="${state.focused?.key}"] .model`)?.click(),
  }
  const name = acts[key] ? key : place[e.code], act = acts[name]
  if (mac && inMenu.has(name) && !state.info.test) return
  if (act) { e.preventDefault(); act() }
}

function App() {
  useApp()
  useEffect(() => { addEventListener("keydown", shortcuts); return () => removeEventListener("keydown", shortcuts) }, [])
  const { settings, current, second, page, pane, modal, ready } = state
  useEffect(() => { document.documentElement.style.setProperty("--rail-width", `${settings.railWidth}px`); document.documentElement.style.setProperty("--pane-width", `${settings.paneWidth}px`) }, [settings.railWidth, settings.paneWidth])
  if (!ready || !current) return null
  const Page = page && pages[page], title = page && { projects: "Projects", library: "Your library", plugins: "Plugins", insights: "Insights", prompts: "Saved prompts" }[page]
  return (
    <div className={`app ${state.railOpen ? "rail-over" : ""} ${pane ? "with-pane" : ""} ${railVisible() ? "" : "no-rail"}`}>
      {railVisible() && <Guard name="sidebar">{state.railOpen && <div className="rail-shade" onClick={toggleRail} />}<Rail /></Guard>}
      <main>
        {Page ? <section className="session-view"><header className="head drag">{!railVisible() && <RailButtons />}<h1 className="dim">{title}</h1><span className="grow" />{!pane && <IconButton icon="PanelRight" label="Tools" hint="Ctrl+J" onClick={togglePane} />}</header><Guard name="page" key={page}><Page /></Guard></section>
          : <><Guard name="session" key={current.key}><Session chat={current} /></Guard>{second && <Guard name="second session" key={second.key}><Session chat={second} /></Guard>}</>}
      </main>
      {pane && <Guard name="tools"><Pane chat={state.focused ?? current} /></Guard>}
      {modal && <div className="shade" onPointerDown={(e) => { if (e.target === e.currentTarget) closeModal() }}><Guard name="dialog">{modal.kind === "settings" ? <SettingsWindow section={modal.section} /> : <Palette />}</Guard></div>}
      <Guard name="menus"><Layers /></Guard>
    </div>
  )
}

addEventListener("unhandledrejection", (e) => { console.error(e.reason); failure(e.reason) })
// A file dropped beside the message box must not replace the page.
for (const name of ["dragover", "drop"]) addEventListener(name, (e) => e.preventDefault())
createRoot(document.getElementById("root")!).render(<App />)
void boot().catch((error) => { document.body.textContent = `CCreen Code could not start: ${error.message}` })
