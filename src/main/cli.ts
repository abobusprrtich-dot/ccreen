import { execFile, spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { CliStatus } from "../shared/types.ts"

const windows = process.platform === "win32"
const home = os.homedir()

/**
 * Programs started from a dock or a menu do not get the PATH of your shell on macOS and Linux.
 * Ask the login shell once, so the CLI and the tools it uses are found.
 */
let shellPath: Promise<string> | undefined
export function searchPath(): Promise<string> {
  const own = process.env.PATH ?? process.env.Path ?? ""
  if (windows) return Promise.resolve(own)
  return (shellPath ??= new Promise((done) => {
    const shell = process.env.SHELL || "/bin/sh"
    execFile(shell, ["-ilc", 'printf "<<%s>>" "$PATH"'], { timeout: 5000 }, (_, out) => {
      const found = String(out ?? "").match(/<<(.*)>>/s)?.[1] ?? ""
      done([...new Set([...found.split(":"), ...own.split(":"), "/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin")])].filter(Boolean).join(":"))
    })
  }))
}

/** Settings of an outer Claude Code session must not reach the one that this app starts. */
export async function environment(extra: Record<string, string> = {}) {
  const env: Record<string, string> = {}
  const nested = Boolean(process.env.CLAUDECODE)
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || /^(ELECTRON_|CCREEN_)/.test(key)) continue
    if (nested && /^(CLAUDE|ANTHROPIC)/i.test(key) && key !== "CLAUDE_CONFIG_DIR") continue
    if (key === "CLAUDE_CODE_ENTRYPOINT" || key === "CLAUDE_CODE_SESSION_ID") continue
    env[key] = value
  }
  delete env.Path
  return { ...env, PATH: await searchPath(), ...extra }
}

const runnable = (file: string) => { try { return fs.statSync(file).isFile() } catch { return false } }

let known: string | null = null
export async function findCli(): Promise<string | null> {
  if (process.env.CCREEN_CLI !== undefined) return runnable(process.env.CCREEN_CLI) ? process.env.CCREEN_CLI : null
  if (known && runnable(known)) return known
  const name = windows ? "claude.exe" : "claude"
  const places = [path.join(home, ".local", "bin", name), path.join(home, ".claude", "local", name)]
  for (const folder of (await searchPath()).split(path.delimiter)) if (folder) places.push(path.join(folder.replace(/"/g, ""), name))
  if (windows) {
    places.push(path.join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WinGet", "Links", name))
    // An npm install puts a script on the PATH. The program itself is inside the package.
    const npm = (await searchPath()).split(path.delimiter).filter((folder) => folder && runnable(path.join(folder, "claude.cmd")))
    for (const folder of [...npm, path.join(process.env.APPDATA ?? "", "npm")]) {
      const scope = path.join(folder, "node_modules", "@anthropic-ai")
      try { for (const entry of fs.readdirSync(scope, { recursive: true }) as string[]) if (path.basename(entry) === name) places.push(path.join(scope, entry)) } catch { /* not installed with npm */ }
    }
  }
  known = places.find(runnable) ?? null
  return known
}

export const configFolder = () => process.env.CLAUDE_CONFIG_DIR || path.join(home, ".claude")

/** Run a short command such as "auth status" and return what it prints. */
export async function runCli(args: string[], seconds = 30): Promise<{ code: number; text: string }> {
  const file = await findCli()
  if (!file) throw new Error("Claude Code is not installed.")
  const env = await environment()
  return new Promise((done, fail) => {
    const child = spawn(file, args, { cwd: home, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    let out = "", err = ""
    const limit = setTimeout(() => { child.kill(); fail(new Error("Claude Code did not answer in time.")) }, seconds * 1000)
    child.stdout.setEncoding("utf8").on("data", (d) => (out += d))
    child.stderr.setEncoding("utf8").on("data", (d) => (err += d))
    child.on("error", (e) => { clearTimeout(limit); fail(e) })
    child.on("close", (code) => { clearTimeout(limit); done({ code: code ?? 1, text: out.trim() || err.trim() }) })
  })
}

/** Who is signed in is a question for the CLI. This app never sees a password, a code or a token. */
export async function cliStatus(): Promise<CliStatus> {
  const base = { signedIn: false, home: configFolder() }
  const file = await findCli()
  if (!file) return { ...base, path: null }
  try {
    const { text } = await runCli(["auth", "status", "--json"], 20)
    const data = JSON.parse(text.slice(text.indexOf("{")))
    return {
      path: file, home: data.configDirectory ?? base.home, signedIn: data.loggedIn === true, email: data.email ?? undefined, method: data.authMethod ?? data.apiKeySource ?? undefined,
      plan: data.subscriptionType ?? data.plan ?? undefined, organization: data.orgName ?? data.organization ?? undefined,
    }
  } catch (error) {
    return { ...base, path: file, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function cliVersion(): Promise<string> { try { return (await runCli(["--version"], 15)).text.match(/\d+\.\d+\.\d+/)?.[0] ?? "" } catch { return "" } }

/** Run the updater of Claude Code itself. It decides what is new and where it comes from. */
export async function updateCli(): Promise<{ version: string; updated: boolean; text: string }> {
  const before = await cliVersion()
  const { code, text } = await runCli(["update"], 900)
  if (code) throw new Error(text.split("\n").filter(Boolean).pop() ?? "Claude Code was not updated.")
  const version = await cliVersion()
  return { version, updated: version !== before, text }
}

/** Claude Code keeps a native install up to date by itself, but only while it runs in a terminal. Other installs belong to a package manager. */
export function updatesItself(file: string | null, env: Record<string, string | undefined>, userSettings: Record<string, any> = {}, homeFolder = home): boolean {
  if (!file || path.resolve(path.dirname(file)) !== path.resolve(homeFolder, ".local", "bin")) return false
  const off = (value: unknown) => value !== undefined && !["", "0", "false", "no", "off"].includes(String(value).toLowerCase())
  return !["DISABLE_AUTOUPDATER", "DISABLE_UPDATES"].some((name) => off(env[name]) || off(userSettings.env?.[name]))
}
