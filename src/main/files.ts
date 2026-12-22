import fs from "node:fs"
import path from "node:path"
import { baseName, isImage, withoutLine } from "../shared/text.ts"
import type { FolderEntry, OpenedFile, AllRules, Rules, RuleKind, RuleScope } from "../shared/types.ts"
import { configFolder } from "./cli.ts"
import { trackedFiles } from "./git.ts"

const skipped = new Set(["node_modules", "bin", "obj", ".git", ".venv", "venv", "dist", "out", "target", "__pycache__", ".next"])
let listing: { root: string; at: number; files: string[] } | null = null

function walk(root: string) {
  const files: string[] = [], folders = [root]
  while (folders.length && files.length < 20000) {
    const folder = folders.shift()!
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(folder, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.isDirectory()) { if (!skipped.has(entry.name) && !entry.name.startsWith(".")) folders.push(path.join(folder, entry.name)) }
      else if (entry.isFile()) files.push(path.relative(root, path.join(folder, entry.name)).replaceAll("\\", "/"))
    }
  }
  return files
}

/** Git already knows which files matter. Outside a repository, look through a limited part of the folder. */
export async function findFiles(root: string, query: string, count: number): Promise<string[]> {
  if (listing?.root !== root || Date.now() - listing.at > 20000) listing = { root, at: Date.now(), files: (await trackedFiles(root)) ?? walk(root) }
  const words = query.toLowerCase()
  const rank = (file: string) => { const name = baseName(file).toLowerCase(); return name.startsWith(words) ? 0 : name.includes(words) ? 1 : file.toLowerCase().includes(words) ? 2 : 9 }
  return listing.files.map((file) => ({ file, rank: rank(file) })).filter((x) => x.rank < 9).sort((a, b) => a.rank - b.rank || a.file.length - b.file.length).slice(0, count).map((x) => x.file)
}

export function listFolder(folder: string): FolderEntry[] {
  return fs.readdirSync(folder, { withFileTypes: true })
    .filter((x) => x.name !== ".git" && x.name !== ".DS_Store")
    .map((x) => ({ name: x.name, path: path.join(folder, x.name), folder: x.isDirectory() }))
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }))
    .slice(0, 600)
}

export function openFile(file: string): OpenedFile {
  let stat: fs.Stats
  try { stat = fs.statSync(file) } catch { return { path: file, text: null, stamp: 0, size: 0 } }
  if (!stat.isFile() || stat.size > 3_000_000) return { path: file, text: null, stamp: stat.mtimeMs, size: stat.size }
  const text = fs.readFileSync(file, "utf8")
  return { path: file, text: text.includes("\0") ? null : text, stamp: stat.mtimeMs, size: stat.size }
}

export function writeFile(file: string, text: string, stamp: number): number {
  const now = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0
  if (now !== stamp) throw new Error("This file was changed by something else after you opened it. Open it again to see the new version.")
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
  return fs.statSync(file).mtimeMs
}

const media: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif", svg: "image/svg+xml" }
export function readImage(file: string) {
  if (!isImage(file) || !fs.existsSync(file) || fs.statSync(file).size > 40_000_000) return null
  return { data: fs.readFileSync(file).toString("base64"), media: media[path.extname(file).slice(1).toLowerCase()] }
}

/** Turns "src/app.ts:42" from an answer into a file on this computer. */
export function resolveTarget(cwd: string, target: string) {
  if (!cwd) return null
  let value = target.trim()
  try { value = decodeURIComponent(value) } catch { /* a plain % */ }
  value = withoutLine(value.replace(/^file:\/\/\/?(?=[a-z]:)/i, "").replace(/^file:\/\//, ""))
  if (!value || value.startsWith("\\\\") || value.startsWith("//") || /^[a-z][a-z0-9+.-]+:\/\//i.test(value)) return null
  const full = path.resolve(cwd, value.replace(/^~(?=[\\/]|$)/, process.env.HOME ?? process.env.USERPROFILE ?? "~"))
  try {
    const folder = fs.statSync(full).isDirectory()
    const rest = path.relative(fs.realpathSync(cwd), fs.realpathSync(full))
    return { path: full, folder, inside: rest === "" || (!rest.startsWith("..") && !path.isAbsolute(rest)) }
  } catch { return null }
}

export const projectHome = (cwd: string) => path.join(configFolder(), "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))

export function notes(cwd: string) {
  const folder = path.join(projectHome(cwd), "memory")
  let files: { name: string; path: string; at: number }[] = []
  try { files = fs.readdirSync(folder).filter((x) => x.endsWith(".md")).map((name) => ({ name, path: path.join(folder, name), at: fs.statSync(path.join(folder, name)).mtimeMs })).sort((a, b) => b.at - a.at) } catch { /* none yet */ }
  return { folder, files, instructions: [path.join(cwd, "CLAUDE.md"), path.join(cwd, ".claude", "CLAUDE.md")].find((x) => fs.existsSync(x)) ?? null }
}

// ---- Permission rules, kept where the CLI looks for them ----
const kinds: RuleKind[] = ["allow", "ask", "deny"]
/** On Windows the CLI keeps personal rules in the folder of the session. Elsewhere they belong to the whole repository, worktrees included, and it reads both places. */
export function personalFolders(cwd: string, windows = process.platform === "win32"): string[] {
  for (let at = cwd; !windows; at = path.dirname(at)) {
    const mark = path.join(at, ".git")
    if (fs.existsSync(mark)) return [...new Set([repositoryOf(at, mark), cwd])]
    if (path.dirname(at) === at) break
  }
  return [cwd]
}
function repositoryOf(folder: string, mark: string) {
  try {
    if (fs.statSync(mark).isDirectory()) return folder
    // A worktree has a file that leads to its repository.
    const store = path.resolve(folder, fs.readFileSync(mark, "utf8").match(/^gitdir: (.+)/)![1].trim())
    return path.dirname(path.resolve(store, fs.readFileSync(path.join(store, "commondir"), "utf8").trim()))
  } catch { return folder }
}
const rulesFiles = (cwd: string, scope: RuleScope) => scope === "user" ? [path.join(configFolder(), "settings.json")] : !cwd ? [] : scope === "project" ? [path.join(cwd, ".claude", "settings.json")] : personalFolders(cwd).map((folder) => path.join(folder, ".claude", "settings.local.json"))

function readSettings(file: string): Record<string, any> {
  if (!fs.existsSync(file)) return {}
  try { return JSON.parse(fs.readFileSync(file, "utf8") || "{}") } catch { throw new Error(`${file} is not valid JSON. Correct it first, so nothing in it is lost.`) }
}

const rulesIn = (settings: Record<string, any>, kind: RuleKind): string[] => { const list = settings.permissions?.[kind]; return Array.isArray(list) ? list.filter((x: unknown) => typeof x === "string") : [] }

export function readRules(cwd: string): AllRules {
  const read = (scope: RuleScope): Rules => {
    const found = rulesFiles(cwd, scope).map(readSettings)
    return Object.fromEntries(kinds.map((kind) => [kind, [...new Set(found.flatMap((settings) => rulesIn(settings, kind)))]])) as Rules
  }
  return { user: read("user"), project: read("project"), local: read("local"), folder: cwd ? personalFolders(cwd)[0] : "" }
}

/** Changes one rule and leaves the rest of the file alone, because the CLI writes to it too. */
export function changeRule(cwd: string, scope: RuleScope, kind: RuleKind, rule: string, add: boolean) {
  if (!kinds.includes(kind)) throw new Error("Not a kind of rule.")
  const files = rulesFiles(cwd, scope)
  if (!files.length) throw new Error("Choose a folder first.")
  if (add) return writeRule(files[0], kind, rule, true)
  for (const file of files) if (rulesIn(readSettings(file), kind).includes(rule)) writeRule(file, kind, rule, false)
}

function writeRule(file: string, kind: RuleKind, rule: string, add: boolean) {
  const settings = readSettings(file), list = rulesIn(settings, kind).filter((x) => x !== rule)
  settings.permissions = { ...settings.permissions, [kind]: add ? [...list, rule] : list }
  if (!settings.permissions[kind].length) delete settings.permissions[kind]
  if (!Object.keys(settings.permissions).length) delete settings.permissions
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + ".tmp", JSON.stringify(settings, null, 2) + "\n")
  fs.renameSync(file + ".tmp", file)
}
