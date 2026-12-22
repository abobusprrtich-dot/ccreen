import fs from "node:fs"
import path from "node:path"
import readline from "node:readline"
import { lines, said, shorten } from "../shared/text.ts"
import type { Insights, Json, MadeFile, SessionInfo, Transcript } from "../shared/types.ts"

/** Reads the transcripts that Claude Code keeps under its projects folder. Runs in a worker, because they can be very large. */

const sessionName = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i
const parse = (line: string): Json => { try { return JSON.parse(line) } catch { return null } }

function files(root: string) {
  const found: { file: string; stat: fs.Stats }[] = []
  let folders: string[] = []
  try { folders = fs.readdirSync(root) } catch { return found }
  for (const folder of folders) {
    let names: string[] = []
    try { names = fs.readdirSync(path.join(root, folder)) } catch { continue }
    for (const name of names) {
      if (!sessionName.test(name)) continue
      const file = path.join(root, folder, name)
      try { const stat = fs.statSync(file); if (stat.size) found.push({ file, stat }) } catch { /* removed meanwhile */ }
    }
  }
  return found
}

/** The first and last part of a file are enough for a title. */
function describe(file: string, stat: fs.Stats): SessionInfo | null {
  const part = 65536
  const handle = fs.openSync(file, "r")
  const slice = (start: number, length: number) => { const b = Buffer.alloc(Math.min(length, stat.size - start)); fs.readSync(handle, b, 0, b.length, start); return b.toString("utf8") }
  let text = ""
  try { text = slice(0, part) + (stat.size > part ? "\n" + slice(Math.max(part, stat.size - part), part) : "") } finally { fs.closeSync(handle) }
  let cwd: string | undefined, first: string | null = null, custom = "", generated = ""
  const pulls: string[] = []
  for (const line of text.split("\n")) {
    if (line[0] !== "{") continue
    if (line.includes('"type":"pr-link"')) {
      const url = line.match(/"prUrl":"(https:\/\/[^"]+)"/)?.[1]
      if (url) { const at = pulls.indexOf(url); if (at >= 0) pulls.splice(at, 1); pulls.push(url) }
      continue
    }
    const title = line.includes('-title"')
    if (!title && ((cwd && first) || !line.includes('"cwd"'))) continue
    const entry = parse(line)
    if (!entry) continue
    if (entry.type === "custom-title") custom = entry.customTitle ?? custom
    else if (entry.type === "ai-title") generated = entry.aiTitle ?? generated
    else if (entry.type === "user" && !first && !entry.isMeta) first = said(entry.message?.content)
    cwd ??= entry.cwd
  }
  const name = custom || generated || first
  return name ? { id: path.basename(file, ".jsonl"), file, cwd: cwd ?? "", title: shorten(name, 120), modified: stat.mtimeMs, size: stat.size, pulls } : null
}

const cache = new Map<string, { at: number; size: number; info: SessionInfo | null }>()
export function listSessions(root: string): SessionInfo[] {
  const list: SessionInfo[] = []
  for (const { file, stat } of files(root)) {
    let known = cache.get(file)
    if (!known || known.at !== stat.mtimeMs || known.size !== stat.size) {
      let info: SessionInfo | null = null
      try { info = describe(file, stat) } catch { /* not readable now */ }
      cache.set(file, (known = { at: stat.mtimeMs, size: stat.size, info }))
    }
    if (known.info) list.push(known.info)
  }
  return list.sort((a, b) => b.modified - a.modified)
}

const shown = /"type":"(user|assistant|system|attachment)"/

/** Transcripts hold every picture twice, as text. Send it once, as bytes, and leave out what the window never shows. */
function lighten(entry: Json) {
  const pictures = (blocks: Json) => {
    if (!Array.isArray(blocks)) return
    for (const block of blocks) {
      if (block?.type === "image" && typeof block.source?.data === "string") block.source = { media_type: block.source.media_type, bytes: new Uint8Array(Buffer.from(block.source.data, "base64")) }
      else if (block?.type === "tool_result") pictures(block.content)
    }
  }
  pictures(entry.message?.content)
  const result = entry.toolUseResult
  if (result && typeof result === "object") { const { filePath, structuredPatch, type, answers, content } = result; entry.toolUseResult = { filePath, structuredPatch, type, answers, content: type === "create" ? content : undefined } }
}

/** The newest part of a conversation. Rewinding leaves branches behind, so follow the parents of the last message. */
async function readPart(file: string, window: number): Promise<Transcript> {
  const start = Math.max(0, fs.statSync(file).size - window)
  const input = readline.createInterface({ input: fs.createReadStream(file, { start, encoding: "utf8" }), crlfDelay: Infinity })
  const all: Json[] = [], places = new Map<string, number>()
  let partial = start > 0
  for await (const line of input) {
    if (partial) { partial = false; continue }
    if (line[0] !== "{" || !shown.test(line)) continue
    const entry = parse(line)
    if (!entry?.uuid || entry.isSidechain) continue
    places.set(entry.uuid, all.length)
    all.push(entry)
  }
  const leaf = all.findLastIndex((x) => x.type === "user" || x.type === "assistant")
  if (leaf < 0) return { entries: [], more: start > 0 }
  const kept = new Set<number>(), messages = new Set<string>(), calls = new Set<string>()
  for (let at: number | undefined = leaf; at !== undefined && !kept.has(at); ) {
    kept.add(at)
    if (all[at].message?.id) messages.add(all[at].message.id)
    at = places.get(all[at].parentUuid ?? all[at].logicalParentUuid)
  }
  // Parallel tool calls are siblings, not ancestors. Bring in the rest of each message and the results.
  all.forEach((entry, at) => {
    if (entry.type !== "assistant" || !messages.has(entry.message?.id)) return
    kept.add(at)
    for (const block of entry.message.content ?? []) if (block?.type === "tool_use") calls.add(block.id)
  })
  all.forEach((entry, at) => { if (entry.type === "user" && Array.isArray(entry.message?.content) && entry.message.content.some((b: Json) => calls.has(b?.tool_use_id))) kept.add(at) })
  const entries = [...kept].sort((a, b) => a - b).map((at) => all[at]).filter((x) => x.type !== "attachment")
  entries.forEach(lighten)
  return { entries, more: start > 0 }
}

export async function loadSession(file: string, window: number): Promise<Transcript> {
  // The end of a file can be mostly images or bookkeeping. Read further back until there is a conversation to show.
  for (let size = window; ; size *= 3) {
    const part = await readPart(file, size)
    const prompts = part.entries.filter((x) => x.type === "user" && !x.isMeta && said(x.message?.content) !== null).length
    if (!part.more || prompts >= 8 || size > 400_000_000) return part
  }
}

/** The CLI stores a chosen name the same way: one more line in the transcript. */
export function renameSession(file: string, id: string, title: string) {
  fs.appendFileSync(file, JSON.stringify({ type: "custom-title", customTitle: title, sessionId: id }) + "\n")
}

export interface Scan { size: number; at: number; files: string[]; days: Record<string, [prompts: number, output: number, input: number]>; models: Record<string, number>; tools: Record<string, number>; hours: number[] }

const created = /"type":"create","filePath":("(?:[^"\\]|\\.)*")/g

async function scan(info: SessionInfo): Promise<Scan> {
  const result: Scan = { size: info.size, at: info.modified, files: [], days: {}, models: {}, tools: {}, hours: Array(24).fill(0) }
  const seen = new Set<string>(), made = new Set<string>()
  const input = readline.createInterface({ input: fs.createReadStream(info.file, "utf8"), crlfDelay: Infinity })
  for await (const line of input) {
    if (line.includes('"type":"create"')) for (const hit of line.matchAll(created)) made.add(JSON.parse(hit[1]))
    const reply = line.includes('"type":"assistant"') && line.includes('"usage"'), asked = !reply && line.includes('"type":"user"') && !line.includes('"tool_use_id"')
    if (!reply && !asked) continue
    const entry = parse(line)
    const time = entry?.timestamp && new Date(entry.timestamp)
    if (!time || entry.isSidechain) continue
    const day = `${time.getFullYear()}-${String(time.getMonth() + 1).padStart(2, "0")}-${String(time.getDate()).padStart(2, "0")}`
    const total = (result.days[day] ??= [0, 0, 0])
    if (asked) { if (entry.type === "user" && !entry.isMeta && !entry.isCompactSummary && said(entry.message?.content)) { total[0]++; result.hours[time.getHours()]++ } continue }
    for (const block of entry.message?.content ?? []) if (block?.type === "tool_use" && !seen.has(block.id)) { seen.add(block.id); const name = String(block.name).replace(/^mcp__(.+?)__/, "$1: "); result.tools[name] = (result.tools[name] ?? 0) + 1 }
    // A message is written once for each of its blocks, always with the same totals.
    const id = entry.message?.id
    if (!id || seen.has(id)) continue
    seen.add(id)
    const use = entry.message.usage ?? {}, model = entry.message.model
    total[1] += use.output_tokens ?? 0
    total[2] += (use.input_tokens ?? 0) + (use.cache_creation_input_tokens ?? 0) + (use.cache_read_input_tokens ?? 0)
    if (model && model !== "<synthetic>") result.models[model] = (result.models[model] ?? 0) + (use.output_tokens ?? 0)
  }
  result.files = [...made]
  return result
}

/** Totals of each file are kept between runs, so only sessions that changed are read again. */
async function scanAll(root: string, store: string) {
  let known: Record<string, Scan> = {}
  try { known = JSON.parse(fs.readFileSync(store, "utf8")) } catch { /* the first run */ }
  const list = listSessions(root), next: Record<string, Scan> = {}
  for (const info of list) {
    const old = known[info.id]
    try { next[info.id] = old?.size === info.size && old.at === info.modified && old.hours ? old : await scan(info) } catch { /* removed meanwhile */ }
  }
  try { fs.mkdirSync(path.dirname(store), { recursive: true }); fs.writeFileSync(store, JSON.stringify(next)) } catch { /* read-only profile */ }
  return { list, scans: next }
}

export async function library(root: string, store: string, skip: string): Promise<MadeFile[]> {
  const { list, scans } = await scanAll(root, store)
  const found = new Map<string, MadeFile>()
  for (const info of list) for (const file of scans[info.id]?.files ?? []) {
    if (found.has(file) || file.startsWith("\\\\") || file.toLowerCase().startsWith(skip.toLowerCase())) continue
    try { found.set(file, { path: file, session: info.id, title: info.title, at: fs.statSync(file).mtimeMs }) } catch { /* no longer there */ }
  }
  return [...found.values()].sort((a, b) => b.at - a.at)
}

export async function insights(root: string, store: string): Promise<Insights> {
  const { list, scans } = await scanAll(root, store)
  const days = new Map<string, Insights["days"][number]>(), models = new Map<string, number>(), tools = new Map<string, number>(), projects = new Map<string, number>(), hours: number[] = Array(24).fill(0)
  let prompts = 0, output = 0
  const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value)
  for (const info of list) {
    const one = scans[info.id]
    if (!one) continue
    for (const [day, [p, out, input]] of Object.entries(one.days)) {
      const total = days.get(day) ?? { day, sessions: 0, prompts: 0, output: 0, input: 0 }
      total.sessions++; total.prompts += p; total.output += out; total.input += input
      days.set(day, total); prompts += p; output += out
      if (info.cwd) add(projects, info.cwd, p)
    }
    for (const [name, value] of Object.entries(one.models)) add(models, name, value)
    for (const [name, value] of Object.entries(one.tools)) add(tools, name, value)
    one.hours.forEach((value, hour) => (hours[hour] += value))
  }
  const top = (map: Map<string, number>, size: number) => [...map].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, size)
  return {
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)), hours, sessions: list.length, prompts, output,
    models: top(models, 8).map(([name, value]) => ({ name, output: value })), tools: top(tools, 10).map(([name, value]) => ({ name, count: value })), projects: top(projects, 8).map(([name, value]) => ({ name, prompts: value })),
  }
}

/** Looks through what was typed and answered. Newest sessions first, and one excerpt for each. */
export async function searchSessions(root: string, query: string): Promise<{ id: string; excerpt: string }[]> {
  const words = query.toLowerCase(), found: { id: string; excerpt: string }[] = [], limit = Date.now() + 6000
  for (const info of listSessions(root)) {
    if (found.length >= 30 || Date.now() > limit) break
    const input = readline.createInterface({ input: fs.createReadStream(info.file, { encoding: "utf8", start: Math.max(0, info.size - 20_000_000) }), crlfDelay: Infinity })
    for await (const line of input) {
      if (!/"type":"(user|assistant)"/.test(line) || !line.toLowerCase().includes(JSON.stringify(words).slice(1, -1))) continue
      const entry = parse(line)
      if (!entry || entry.isMeta || entry.isSidechain) continue
      const text = entry.type === "user" ? said(entry.message?.content) : (entry.message?.content ?? []).filter?.((b: Json) => b?.type === "text").map((b: Json) => b.text).join("\n")
      const at = text?.toLowerCase().indexOf(words) ?? -1
      if (at < 0) continue
      found.push({ id: info.id, excerpt: (at > 40 ? "…" : "") + shorten(text.slice(Math.max(0, at - 40), at + 120), 160) })
      break
    }
    input.close()
  }
  return found
}
export const countLines = (text: string) => lines(text).length
