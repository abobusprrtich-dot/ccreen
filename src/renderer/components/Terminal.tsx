import { FitAddon } from "@xterm/addon-fit"
import { WebLinksAddon } from "@xterm/addon-web-links"
import { Terminal } from "@xterm/xterm"
import { useEffect, useRef, useState } from "react"
import { changed, failure, isDark, type Tab, useApp } from "../app.ts"
import { bridge, call } from "../bridge.ts"
import { Button, IconButton } from "./basics.tsx"

const dark = { background: "#101113", foreground: "#d8dade", cursor: "#d8dade", selectionBackground: "#3a4a66", black: "#24262a", red: "#f0776d", green: "#5fc97a", yellow: "#e2b04a", blue: "#6ba6f5", magenta: "#c792ea", cyan: "#5cc7cf", white: "#d8dade", brightBlack: "#7c8088", brightRed: "#ff9a91", brightGreen: "#84e39c", brightYellow: "#f5cd74", brightBlue: "#93c0ff", brightMagenta: "#dfb3fa", brightCyan: "#86e2e9", brightWhite: "#ffffff" }
const light = { background: "#fbfbfb", foreground: "#26282c", cursor: "#26282c", selectionBackground: "#cfe0fb", black: "#26282c", red: "#b3372c", green: "#1b7f35", yellow: "#8a5a00", blue: "#1a62b8", magenta: "#8839a8", cyan: "#0a7680", white: "#6b6f76", brightBlack: "#8b8f97", brightRed: "#d1493c", brightGreen: "#249a43", brightYellow: "#a56f08", brightBlue: "#2c7be0", brightMagenta: "#a44fc7", brightCyan: "#118d99", brightWhite: "#26282c" }

/** A real shell. It starts in the folder of the session and keeps running while the tab is open. */
export function TerminalView({ tab, cwd }: { tab: Tab; cwd: string }) {
  useApp()
  const box = useRef<HTMLDivElement>(null), term = useRef<Terminal>(null), id = useRef<string>(null)
  const [round, setRound] = useState(0), [ended, setEnded] = useState(false), [folder] = useState(cwd)
  useEffect(() => {
    let current = true
    const xterm = new Terminal({ fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--mono"), fontSize: 13, lineHeight: 1.2, cursorBlink: true, scrollback: 8000, theme: isDark() ? dark : light, allowProposedApi: true, macOptionIsMeta: true, minimumContrastRatio: 4.5 })
    const fit = new FitAddon()
    xterm.loadAddon(fit)
    xterm.loadAddon(new WebLinksAddon((_, url) => void call("app:external", url)))
    xterm.open(box.current!)
    fit.fit()
    term.current = xterm
    // Ctrl+C copies when something is selected, and Ctrl+V pastes, as in other Windows and Linux terminals of today.
    xterm.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown" || bridge.platform === "darwin" || !e.ctrlKey || e.altKey) return true
      if ((e.key.toLowerCase() === "c" || e.code === "KeyC") && xterm.hasSelection()) { void navigator.clipboard.writeText(xterm.getSelection()); xterm.clearSelection(); return false }
      return !["v", "k", "j", "b", "`", ","].includes(e.key.toLowerCase()) || (e.shiftKey && e.key.toLowerCase() !== "v")
    })
    const offData = bridge.on("terminal:data", (from, text) => { if (from === id.current) xterm.write(text) }), offExit = bridge.on("terminal:exit", (from) => { if (from === id.current) { id.current = null; setEnded(true) } })
    xterm.onData((text) => { if (id.current) void call("terminal:write", id.current, text) })
    xterm.onResize(({ cols, rows }) => { if (id.current) void call("terminal:resize", id.current, cols, rows) })
    call("terminal:open", folder, xterm.cols, xterm.rows).then((opened) => { if (!current) return void call("terminal:close", opened); id.current = opened; setRound((r) => r); type(); xterm.focus() }).catch((e) => { failure(e); setEnded(true) })
    const watch = new ResizeObserver(() => { if (box.current?.offsetWidth) try { fit.fit() } catch { /* between two layouts */ } })
    watch.observe(box.current!)
    return () => { current = false; watch.disconnect(); offData(); offExit(); if (id.current) void call("terminal:close", id.current); id.current = null; term.current = null; xterm.dispose() }
  }, [round])
  /** A command that a button brought here. It is typed for you, and you decide to run it. A line break inside it is run, as when you paste. */
  const type = () => { if (!tab.run || !id.current) return; const text = tab.run; tab.run = undefined; const to = id.current; setTimeout(() => void call("terminal:write", to, text), 500) }
  useEffect(() => { type(); if (term.current) term.current.options.theme = isDark() ? dark : light })
  return <><div className="bar-line"><span className="grow clip dim" title={folder}>{folder}</span><IconButton icon="Trash2" label="Clear" size={15} className="small" onClick={() => term.current?.clear()} /><IconButton icon="RotateCcw" label="Restart" size={15} className="small" onClick={() => { setEnded(false); setRound(round + 1) }} /></div>
    <div className="terminal" ref={box} onClick={() => term.current?.focus()} />{ended && <div className="terminal-end"><p>The shell has ended.</p><Button strong onClick={() => { setEnded(false); setRound(round + 1); changed() }}>Start again</Button></div>}</>
}
