import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import { defaultSettings, type Json, type Settings } from "../shared/types.ts"
import { configFolder } from "./cli.ts"

const file = () => path.join(app.getPath("userData"), "settings.json")
let current: Settings | undefined

export function settings(): Settings {
  if (current) return current
  let saved: Partial<Settings> = {}
  try { saved = JSON.parse(fs.readFileSync(file(), "utf8")) } catch { /* the first start */ }
  // Keep only values of the expected kind, so a damaged file cannot break the app.
  const next: Json = { ...defaultSettings }
  for (const [key, value] of Object.entries(saved)) {
    const standard = (defaultSettings as Json)[key]
    if (key === "bounds" || (standard !== undefined && typeof standard === typeof value && Array.isArray(standard) === Array.isArray(value))) next[key] = value
  }
  // An empty path would match every folder on macOS and Linux.
  next.trusted = next.trusted.filter((folder: unknown) => typeof folder === "string" && folder.trim() !== "")
  if (!/^data:image\/(webp|png|jpeg);base64,/.test(next.picture)) next.picture = ""
  // Skipping permissions is a choice for one session. It is never restored.
  if (!["default", "acceptEdits", "auto"].includes(next.mode)) next.mode = "default"
  return (current = next as Settings)
}

export function changeSettings(change: Partial<Settings>): Settings {
  current = { ...settings(), ...change }
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file() + ".tmp", JSON.stringify(current, null, 2))
    fs.renameSync(file() + ".tmp", file())
  } catch (error) { console.error("Settings were not saved:", error) }
  return current
}

/** Choices made in this app travel with each session instead of changing your own Claude Code settings. */
export function sessionFlags(): Json {
  const s = settings(), flags: Json = {}
  if (s.language) flags.language = s.language
  if (s.outputStyle) flags.outputStyle = s.outputStyle
  if (s.autoCompact) flags.autoCompactWindow = s.autoCompact
  if (!s.memory) flags.autoMemoryEnabled = false
  return flags
}

export const projectsFolder = () => path.join(configFolder(), "projects")
