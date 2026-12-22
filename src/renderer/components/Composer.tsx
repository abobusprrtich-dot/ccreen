import { type ClipboardEvent, type DragEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { baseName, isImage, shorten } from "../../shared/text.ts"
import type { Json } from "../../shared/types.ts"
import type { ModelRow } from "../../shared/models.ts"
import {
  attempt, changed, type Chat, efforts, failure, type MenuItem, modelLabel, modelOf, modelRows, modes, moveTo, newChat, nextMode, notify, openCard, openMenu, openPage, openTool, ownCommands, pickFolder, restart, sendNow, setEffort, setMode, setModel, state, stop, submit, trusted, useApp,
  confirm, set, speak, toggleSpeech,
} from "../app.ts"
import { bridge, call } from "../bridge.ts"
import type { Picture } from "../conversation.ts"
import { pictureUrl } from "../pictures.ts"
import { ContextCard } from "./Cards.tsx"
import { IconButton } from "./basics.tsx"
import { fileIcon, Icon } from "./Icon.tsx"

const edge = 2000
/** Large screenshots are scaled down: the model does not see more detail, and uploads have a size limit. */
async function toPicture(blob: Blob, name: string, path?: string): Promise<Picture> {
  const read = (b: Blob) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(",")[1]); r.onerror = () => fail(r.error); r.readAsDataURL(b) })
  let image: ImageBitmap
  try { image = await createImageBitmap(blob) } catch { throw new Error(`${name} is not a picture that can be read here.`) }
  const scale = Math.min(1, edge / Math.max(image.width, image.height))
  if (scale === 1 && blob.size < 3_500_000 && /^image\/(png|jpeg|gif|webp)$/.test(blob.type)) return { name, media: blob.type, data: await read(blob), path }
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale))
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height)
  const photo = blob.type === "image/jpeg", small = await canvas.convertToBlob(photo ? { type: "image/jpeg", quality: 0.9 } : { type: "image/png" })
  return { name, media: small.type, data: await read(small), path }
}

const mention = (cwd: string, path: string) => {
  const full = path.replace(/\\/g, "/"), root = cwd.replace(/\\/g, "/").replace(/\/$/, "") + "/", inside = full.toLowerCase().startsWith(root.toLowerCase()) ? full.slice(root.length) : full
  return inside.includes(" ") ? `@"${inside}" ` : `@${inside} `
}

interface Hint { icon: string; title: string; note: string; insert?: string; act?: () => void }

export function Composer({ chat }: { chat: Chat }) {
  useApp()
  const box = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(0), [hints, setHints] = useState<Hint[]>([]), [at, setAt] = useState(0), [closed, setClosed] = useState(""), [over, setOver] = useState(false)
  const past = useRef(-1)
  const { settings } = state, home = chat.empty && !chat.loading, text = chat.draft, filled = text.trim() !== "" || chat.pictures.length > 0
  const write = (value: string) => { chat.draft = value; changed(chat) }
  const [tall, setTall] = useState(false)
  useLayoutEffect(() => {
    const el = box.current!
    el.style.height = "0"
    const next = Math.min(260, el.scrollHeight)
    el.style.height = `${next}px`
    el.style.overflowY = el.scrollHeight > 260 ? "auto" : "hidden"
    setTall((was) => text !== "" && (was || next > 34 || text.includes("\n")))
  }, [text, home, tall])
  const wide = home || tall || chat.pictures.length > 0

  // ---- "/" and "@" ----
  const token = (() => {
    let start = caret
    while (start > 0 && !/\s/.test(text[start - 1])) start--
    if (start >= caret) return null
    return text[start] === "@" || (text[start] === "/" && start === 0) ? { kind: text[start], start, query: text.slice(start + 1, caret) } : null
  })()
  const tokenKey = token ? `${token.kind}${token.start}${token.query}` : ""
  useEffect(() => {
    if (!token || closed === tokenKey) return setHints([])
    let current = true
    const query = token.query.toLowerCase()
    const show = (list: Hint[]) => { if (current) { setHints(list); setAt(0) } }
    if (token.kind === "/") {
      const known = (chat.commands ?? state.commands).filter((c: Json) => c?.name && !c.name.startsWith("__"))
      const all: Hint[] = [
        ...settings.prompts.map((p) => ({ icon: "TextQuote", title: `/${p.name}`, note: shorten(p.text, 120), insert: p.text })),
        ...ownCommands.map(([name, note]) => ({ icon: "SquareTerminal", title: `/${name}`, note, insert: `/${name}` })),
        ...known.filter((c: Json) => !ownCommands.some(([name]) => name === c.name)).map((c: Json) => ({ icon: "SquareTerminal", title: `/${c.name}`, note: c.description ?? "", insert: `/${c.name}${c.argumentHint ? " " : ""}` })),
      ]
      show(all.filter((h) => h.title.toLowerCase().includes(query)).sort((a, b) => Number(b.title.toLowerCase().startsWith(`/${query}`)) - Number(a.title.toLowerCase().startsWith(`/${query}`))).slice(0, 60))
    } else {
      // Until the search answers, keep only what still fits. Otherwise Tab could take a file that nobody meant.
      setHints((old) => old.filter((h) => h.note.toLowerCase().includes(query.replace(/^"/, ""))))
      setAt(0)
      const wait = setTimeout(() => void call("files:find", chat.cwd, token.query.replace(/^"/, ""), 30).then((files) => show(files.map((f) => ({ icon: fileIcon(f), title: baseName(f), note: f, insert: f.includes(" ") ? `@"${f}" ` : `@${f} ` })))).catch(() => show([])), 90)
      return () => { current = false; clearTimeout(wait) }
    }
    return () => { current = false }
  }, [tokenKey, closed, chat.commands, chat.cwd])
  const choose = (hint: Hint) => {
    if (!token) return
    const next = text.slice(0, token.start) + hint.insert + text.slice(caret), end = token.start + hint.insert!.length
    write(next)
    setHints([])
    setClosed(`${token.kind}${token.start}${hint.insert!.trim().slice(1)}`)
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(end, end); setCaret(end) })
  }

  // ---- Files and pictures ----
  const insert = (value: string) => { const el = box.current!, start = el.selectionStart, next = text.slice(0, start) + value + text.slice(el.selectionEnd); write(next); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + value.length, start + value.length); setCaret(start + value.length) }) }
  const addPaths = async (paths: string[]) => {
    let names = ""
    for (const path of paths) {
      if (!isImage(path) || /\.svg$/i.test(path)) { names += mention(chat.cwd, path); continue }
      const image = await attempt(() => call("files:image", path))
      if (image) await attempt(async () => { const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0)); chat.pictures = [...chat.pictures, await toPicture(new Blob([bytes], { type: image.media }), baseName(path), path)] })
    }
    if (names) insert(names)
    changed(chat)
  }
  const addFiles = async (files: File[]) => {
    const paths = files.map((f) => bridge.pathOf(f))
    if (paths.every(Boolean)) return addPaths(paths)
    for (const file of files) if (file.type.startsWith("image/")) await attempt(async () => { chat.pictures = [...chat.pictures, await toPicture(file, file.name && file.name !== "image.png" ? file.name : "Pasted picture")] })
    changed(chat)
  }
  const paste = (e: ClipboardEvent) => { const files = [...e.clipboardData.files]; if (files.length && !e.clipboardData.getData("text/plain")) { e.preventDefault(); void addFiles(files) } }
  const drop = (e: DragEvent) => { setOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles([...e.dataTransfer.files]) } }

  const send = (now = false) => { past.current = -1; void submit(chat, now) }
  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    // Read the message itself. What was drawn last can be older than this key.
    const text = chat.draft, filled = text.trim() !== "" || chat.pictures.length > 0
    if (hints.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return setAt((at + (e.key === "ArrowDown" ? 1 : -1) + hints.length) % hints.length) }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return setClosed(tokenKey) }
      // A command that is already complete runs right away.
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && hints[at].insert?.trim() !== text.trim())) { e.preventDefault(); return choose(hints[at]) }
    }
    if (e.key === "Tab" && e.shiftKey) { e.preventDefault(); return nextMode(chat) }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.altKey) {
      const prompts = chat.items.flatMap((x) => (x.kind === "prompt" && x.text ? [x.text] : [])), browsing = past.current >= 0 && text === prompts[past.current]
      if ((!browsing && (text || e.key === "ArrowDown")) || !prompts.length) return
      e.preventDefault()
      const next = browsing ? past.current + (e.key === "ArrowUp" ? -1 : 1) : prompts.length - 1
      if (next < 0) return
      past.current = next < prompts.length ? next : -1
      return write(prompts[next] ?? "")
    }
    if (e.key !== "Enter" || e.shiftKey || e.altKey) return
    const control = e.ctrlKey || e.metaKey, main = settings.sendWith === "ctrl" ? control : !control
    if (!main && !(chat.busy && settings.sendWith === "enter")) return
    e.preventDefault()
    if (!filled) { if (chat.suggestion && control) { const next = chat.suggestion; chat.suggestion = null; chat.draft = next; send() } return }
    send(chat.busy && (settings.whileBusy === "steer") !== (!main && control))
  }

  const plus = (e: React.MouseEvent) => openMenu(e.currentTarget, [
    { icon: "Paperclip", label: "Add pictures or files…", act: () => void attempt(async () => addPaths(await call("dialog:files", chat.cwd))) },
    { icon: "FileText", label: "Mention a file", hint: "@", act: () => insert(text && !/\s$/.test(text) ? " @" : "@") },
    { icon: "SquareTerminal", label: "Commands and skills", hint: "/", disabled: text !== "", act: () => insert("/") }, "line",
    { icon: "TextQuote", label: "Saved prompts", more: () => [...settings.prompts.map((p) => ({ label: p.name, note: shorten(p.text, 70), act: () => insert(p.text) })), ...(settings.prompts.length ? ["line" as const] : []), { icon: "Pencil", label: "Edit saved prompts…", act: () => openPage("prompts") }] },
    { icon: "Blocks", label: "Plugins and connectors", act: () => openPage("plugins") },
  ], { side: "above", width: 268 })
  const busy = chat.busy && !filled
  return (
    <div className={`composer-area ${home ? "home" : ""}`}>
      {chat.queue.length > 0 && <ul className="queue" aria-label="Waiting messages">{chat.queue.map((q) => <li key={q.id}><Icon name="Clock" size={15} /><span className="grow" title="Sends when the current task finishes">{q.text || "Picture"}</span>
        <IconButton icon="Send" label="Send now" size={15} className="small" onClick={() => void sendNow(chat, q)} />
        <IconButton icon="Pencil" label="Edit" size={15} className="small" onClick={() => { chat.queue = chat.queue.filter((x) => x !== q); chat.draft = [chat.draft, q.text].filter(Boolean).join("\n"); chat.pictures = [...chat.pictures, ...q.pictures]; changed(chat); box.current?.focus() }} />
        <IconButton icon="Trash2" label="Remove" size={15} className="small" onClick={() => { chat.queue = chat.queue.filter((x) => x !== q); changed(chat) }} /></li>)}</ul>}
      {chat.suggestion && !chat.busy && !filled && (
        <section className="card suggestion" aria-label="Suggested next step"><header><span className="grow dim">Suggested next step</span><IconButton icon="X" label="Dismiss" size={16} className="small" onClick={() => { chat.suggestion = null; changed(chat) }} /></header>
          <div className="ask-actions"><button type="button" className="button strong" title={chat.suggestion} onClick={() => { chat.draft = chat.suggestion!; chat.suggestion = null; send() }}><span className="clip">{chat.suggestion}</span><kbd>{bridge.platform === "darwin" ? "⌘" : "Ctrl"} ↵</kbd></button><button type="button" className="button" onClick={() => { write(chat.suggestion!); chat.suggestion = null; box.current?.focus() }}>Edit first</button></div></section>
      )}
      <div className={`composer ${wide ? "wide" : ""} ${over ? "over" : ""}`} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)} onDrop={drop} onClick={(e) => { if (e.target === e.currentTarget) box.current?.focus() }}>
        {hints.length > 0 && (
          <ul className="hints" role="listbox" id={`hints-${chat.key}`}>{hints.map((h, i) => <li key={h.title + h.note} role="option" aria-selected={i === at} ref={(el) => { if (i === at) el?.scrollIntoView({ block: "nearest" }) }} onPointerDown={(e) => { e.preventDefault(); choose(h) }}><Icon name={h.icon} size={16} /><b>{h.title}</b><span>{h.note}</span></li>)}</ul>
        )}
        {chat.pictures.length > 0 && <div className="tray">{chat.pictures.map((p, i) => <span key={i} className="tile" title={p.name} style={{ backgroundImage: `url("${pictureUrl(p)}")` }}><IconButton icon="X" label={`Remove ${p.name}`} size={12} onClick={() => { chat.pictures = chat.pictures.filter((x) => x !== p); changed(chat) }} /></span>)}</div>}
        <IconButton icon="Plus" label="Add" className="plus" onClick={plus} />
        <textarea ref={box} rows={1} value={text} spellCheck placeholder={home ? "Describe a task or ask a question" : chat.asks.length ? "Send a message instead" : "Type / for commands"} aria-label="Message" aria-expanded={hints.length > 0} aria-controls={`hints-${chat.key}`}
          onChange={(e) => { write(e.target.value); setCaret(e.target.selectionStart) }} onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onKeyDown={keyDown} onPaste={paste} onFocus={() => { if (state.focused !== chat) { state.focused = chat; changed() } }} onBlur={() => setHints([])} />
        <span className="ends">
          {chat.lastAnswer && !chat.busy && !filled && <IconButton icon="AudioLines" label={state.speaking ? "Stop reading" : "Read the last answer aloud"} className={state.speaking ? "on" : ""} onClick={() => toggleSpeech(chat)} />}
          {(filled || chat.busy) && <button type="button" className={`icon send ${busy ? "stop" : ""}`} disabled={chat.stopping && !filled} title={busy ? "Stop (Esc)" : chat.busy && settings.whileBusy === "queue" ? "Send when the current task finishes" : "Send"} aria-label={busy ? "Stop" : "Send"} onClick={() => (busy ? void stop(chat) : send(chat.busy && settings.whileBusy === "steer"))}>{busy ? <span className="square" /> : <Icon name="ArrowUp" size={19} />}</button>}
        </span>
      </div>
      <Footer chat={chat} home={home} />
    </div>
  )
}

export const folderMenu = (chat: Chat): (MenuItem | "line")[] => {
  const recent = [...new Set((state.sessions ?? []).map((s) => s.cwd).filter((c) => c && c !== chat.cwd))].slice(0, 6)
  if (!chat.cwd) return [...recent.map((folder) => ({ icon: "Folder", label: baseName(folder), note: folder, act: () => moveTo(folder) })), ...(recent.length ? ["line" as const] : []), { icon: "FolderOpen", label: "Open folder…", hint: "Ctrl+O", act: () => void pickFolder() }]
  return [
    { icon: "FolderOpen", label: bridge.platform === "darwin" ? "Show in Finder" : bridge.platform === "win32" ? "Show in Explorer" : "Show in file manager", act: () => void attempt(() => call("app:reveal", chat.cwd)) }, "line" as const,
    { icon: "Copy", label: "Copy path", act: () => void navigator.clipboard.writeText(chat.cwd) },
    ...(chat.empty ? recent.map((folder) => ({ icon: "Folder", label: baseName(folder), note: folder, act: () => moveTo(folder) })) : []),
    { icon: "FolderInput", label: chat.empty ? "Change folder…" : "New session in another folder…", hint: "Ctrl+O", act: () => void pickFolder() },
    { icon: "FolderPlus", label: "Add folder…", act: () => void addFolder(chat) },
    ...chat.folders.map((folder) => ({ icon: "X", label: `Remove ${baseName(folder)}`, act: () => { chat.folders = chat.folders.filter((x) => x !== folder); void restart(chat) } })), "line" as const,
    { icon: "SquareTerminal", label: "Open in terminal pane", hint: "Ctrl+`", act: () => void openTool("terminal") },
  ]
}
async function addFolder(chat: Chat) {
  if (chat.busy) return notify("Wait for the current task to finish before you add a folder.")
  const folder = await call("dialog:folder", chat.cwd)
  if (!folder || chat.folders.includes(folder)) return
  if (!trusted(folder)) { if (!(await confirm({ title: "Do you trust this folder?", text: folder, action: "Trust and add" }))) return; set({ trusted: [...state.settings.trusted, folder] }) }
  chat.folders = [...chat.folders, folder]
  await restart(chat)
}
export const modeItems = (chat: Chat) => modes.map((m) => ({ icon: m.icon, label: m.name, note: m.note, on: m.id === chat.mode, danger: m.id === "bypassPermissions", act: () => void setMode(chat, m.id).catch(failure) }))

function Footer({ chat, home }: { chat: Chat; home: boolean }) {
  const mode = modes.find((m) => m.id === chat.mode)!, effort = efforts.find(([id]) => id === chat.effort)?.[1]
  const used = chat.context ? (chat.context.totalTokens / chat.context.maxTokens) * 100 : null
  const modelItems = (rows: ModelRow[], numbered: boolean) => rows.map((r, i) => ({ label: r.name, badge: [r.standard && "Default", r.credits === "needed" ? "Uses credits" : r.credits && "May use credits"].filter(Boolean).join(", ") || undefined, hint: numbered && i < 9 ? String(i + 1) : undefined, on: r.id === (modelOf(chat)?.resolvedModel ?? chat.model), act: () => void setModel(chat, r) }))
  const modelMenu = (e: React.MouseEvent) => {
    // Read the lists when the menu opens. What was drawn last can be older.
    const { main, more } = modelRows(), model = modelOf(chat)
    openMenu(e.currentTarget, [
      ...(main.length ? modelItems(main, true) : [{ label: state.cli?.signedIn ? "Reading models…" : "Sign in to see models", disabled: true }]),
      ...(model?.supportedEffortLevels?.length ? ["line" as const, { label: "Effort", value: effort ?? "Automatic", more: () => [["", "Automatic"] as [string, string], ...efforts].filter(([id]) => !id || model.supportedEffortLevels.includes(id)).map(([id, name]) => ({ label: name, on: chat.effort === id, act: () => void setEffort(chat, id) })) }] : []),
      ...(more.length ? ["line" as const, { label: "More models", more: () => modelItems(more, false) }] : []),
    ], { side: "above", width: 300 })
  }
  return (
    <div className="footer">
      <button type="button" className="chip-button" title={[chat.cwd, ...chat.folders].join("\n")} aria-label={chat.cwd ? `Folder: ${baseName(chat.cwd)}` : "Choose a folder"} onClick={(e) => openMenu(e.currentTarget, folderMenu(chat), { side: "above", width: 300 })}><Icon name="Folder" size={16} /><span>{baseName(chat.cwd) || "Choose a folder"}{chat.folders.length > 0 && ` +${chat.folders.length}`}</span>{home && <Icon name="ChevronDown" size={14} />}</button>
      <button type="button" className="chip-button" aria-label="Where the session runs" onClick={(e) => openMenu(e.currentTarget, [
        { icon: "Laptop", label: "This computer", note: "Works directly in the folder", on: !chat.worktree, disabled: !chat.empty, act: () => { chat.worktree = false; changed(chat) } },
        { icon: "GitBranch", label: "A separate worktree", note: "Works on its own branch in a copy of the repository", on: chat.worktree, disabled: !chat.empty, act: () => { chat.worktree = true; changed(chat) } },
      ], { side: "above", width: 310 })}><Icon name={chat.worktree ? "GitBranch" : "Laptop"} size={16} /><span>{chat.worktree ? "Worktree" : "Local"}</span>{home && <Icon name="ChevronDown" size={14} />}</button>
      <button type="button" className={`chip-button mode ${chat.mode}`} title="How Claude asks before acting (Shift+Tab)" aria-label={`Permission mode: ${mode.name}`} onClick={(e) => openMenu(e.currentTarget, modeItems(chat), { side: "above", width: 330 })}><Icon name={mode.icon} size={16} /><span>{mode.name}</span></button>
      <span className="grow" />
      <button type="button" className="chip-button model" aria-label={`Model: ${modelLabel(chat)}`} onClick={modelMenu}><b>{modelLabel(chat)}</b>{effort && <em>{effort}</em>}{home && <Icon name="ChevronDown" size={14} />}</button>
      {used !== null && <button type="button" className="chip-button meter" title={`Context: ${used.toFixed(0)}% used`} aria-label={`Context: ${used.toFixed(0)}% used`} onClick={(e) => openCard(e.currentTarget, <ContextCard chat={chat} />, "above", 396)}><i className={used >= 90 ? "bad" : used >= 70 ? "warn" : ""} style={{ width: `${Math.max(8, Math.min(100, used))}%` }} /></button>}
    </div>
  )
}
export { newChat, speak }
