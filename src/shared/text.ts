import type { Json } from "./types.ts"

export const shorten = (text: string, length: number) => {
  const flat = text.replace(/\s*\r?\n\s*/g, " ").trim()
  return flat.length > length ? flat.slice(0, length).trimEnd() + "…" : flat
}

/** What a person typed, without the notes that the CLI adds around it. Null means there is nothing to show. */
export function said(content: Json): string | null {
  const parts: string[] = Array.isArray(content) ? content.filter((p) => p?.type === "text").map((p) => p.text ?? "") : typeof content === "string" ? [content] : []
  const text = parts.join("\n").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim()
  if (!text || /^<(local-command-caveat|local-command-std|task-notification)/.test(text)) return null
  const command = text.match(/<command-name>([^<]*)<\/command-name>/)
  if (!command) return text
  const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1].trim() ?? ""
  return `/${command[1].trim().replace(/^\//, "")} ${args}`.trim()
}

export const tag = (text: string, name: string) => text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1].trim() ?? null

export const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path
export const folderOf = (path: string) => path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "")
export const isImage = (path: string) => /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(path)
export const samePath = (a: string, b: string) => {
  const plain = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "")
  return /^[a-z]:/i.test(a) ? plain(a).toLowerCase() === plain(b).toLowerCase() : plain(a) === plain(b)
}

/** "plugin:parcels:parcels" and "claude.ai Gmail" are names for the CLI. People know them as parcels and Gmail. */
export const connectorName = (name: string) => [...new Set(name.replace(/^claude\.ai |^plugin:/, "").split(":"))].join(": ")

/** Is this path the folder itself or something in it? */
export const within = (path: string, folder: string) => {
  const parts = path.split(/[\\/]/), depth = folder.replace(/[\\/]+$/, "").split(/[\\/]/).length
  return !parts.includes("..") && samePath(parts.slice(0, depth).join("/"), folder)
}

export const lines = (text: string) => {
  const all = text.replace(/\r\n?/g, "\n")
  return all === "" ? [] : (all.endsWith("\n") ? all.slice(0, -1) : all).split("\n")
}

/** A small line diff for requests. Shared lines at both ends stay as context. */
export function compare(before: string, after: string): string[] {
  const a = lines(before), b = lines(after)
  let head = 0, tail = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  return [
    ...a.slice(Math.max(0, head - 3), head).map((x) => " " + x),
    ...a.slice(head, a.length - tail).map((x) => "-" + x),
    ...b.slice(head, b.length - tail).map((x) => "+" + x),
    ...a.slice(a.length - tail).slice(0, 3).map((x) => " " + x),
  ]
}

export function count(value: number) {
  if (value >= 1e9) return +(value / 1e9).toFixed(1) + "B"
  if (value >= 1e6) return +(value / 1e6).toFixed(1) + "M"
  if (value >= 1e4) return +(value / 1e3).toFixed(1) + "K"
  return value.toLocaleString("en-US")
}

export function lasted(ms: number) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60
  return `${h ? h + "h " : ""}${h || m ? m + "m " : ""}${s % 60}s`
}

export function ago(at: number, now = Date.now()) {
  const minutes = (now - at) / 60000
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${Math.floor(minutes)} min ago`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hr ago`
  const days = Math.floor(minutes / 1440)
  return days < 7 ? `${days} day${days === 1 ? "" : "s"} ago` : new Date(at).toLocaleDateString()
}

/** "claude-opus-5-5" reads as "Opus 5.5". */
export const modelName = (id: string) =>
  id.replace(/^claude-/, "").replace(/-\d{8}$/, "").replace(/\[.*\]$/, "").split("-").map((x) => x && x[0].toUpperCase() + x.slice(1)).join(" ").replace(/(\d+) (\d{1,2})(?!\d)/, "$1.$2")

/** "file.cs:42", "file.cs:42:7" and "file.cs#L42" all point at line 42. */
const suffix = /(?::(\d+)(?:[:-]\d+)*|#L(\d+)(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)$/
export const lineOf = (target: string) => { const m = target.match(suffix); return m ? Number(m[1] ?? m[2]) : 0 }
export const withoutLine = (target: string) => target.replace(suffix, "")
