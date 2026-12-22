import { execFile } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { lines } from "../shared/text.ts"
import type { FileChange, GitState } from "../shared/types.ts"
import { environment } from "./cli.ts"

/** The repository may come from someone else, so nothing in its settings may start a program here. */
const careful = ["-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "--no-pager"]

async function git(cwd: string, ...args: string[]): Promise<{ code: number; text: string }> {
  const env = await environment({ GIT_OPTIONAL_LOCKS: "0" })
  return new Promise((done, fail) =>
    execFile("git", [...careful, ...args], { cwd, env, maxBuffer: 64 << 20, timeout: 15000, windowsHide: true }, (error, out, err) => {
      if (error && (error as NodeJS.ErrnoException).code === "ENOENT") fail(new Error("Git is not installed."))
      else done({ code: error ? 1 : 0, text: error ? String(err || error.message) : String(out) })
    }))
}

export function readDiff(top: string, text: string): FileChange[] {
  const files: FileChange[] = []
  let now: FileChange | null = null, body = false
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) {
      const name = line.slice(line.lastIndexOf(" b/") + 3).replace(/"$/, "")
      now = { path: path.join(top, name), rows: [], plus: 0, minus: 0, created: false }
      files.push(now)
      body = false
      continue
    }
    if (!now) continue
    if (line.startsWith("@@")) body = true
    if (body) {
      if (line === "" || line.startsWith("\\")) continue
      now.rows.push(line)
      if (line[0] === "+") now.plus++
      else if (line[0] === "-") now.minus++
    } else if (line.startsWith("new file")) now.created = true
    else if (line.startsWith("Binary files")) now.rows.push("Binary file")
  }
  return files
}

export async function gitChanges(cwd: string): Promise<GitState | null> {
  const root = await git(cwd, "rev-parse", "--show-toplevel")
  if (root.code) return null
  const top = path.normalize(root.text.trim()), safe = ["--no-color", "--no-ext-diff", "--no-textconv", "-M"]
  const branch = (await git(cwd, "branch", "--show-current")).text.trim()
  let diff = await git(top, "diff", "HEAD", ...safe)
  if (diff.code) diff = await git(top, "diff", "--cached", ...safe) // nothing is committed yet
  const files = readDiff(top, diff.text)
  const extra = (await git(top, "ls-files", "-o", "--exclude-standard")).text.split(/\r?\n/).filter(Boolean)
  for (const name of extra.slice(0, 200)) {
    const file = path.join(top, name)
    let rows = ["Binary or large file"]
    try {
      if ((await fs.stat(file)).size < 300_000) { const text = await fs.readFile(file, "utf8"); if (!text.includes("\0")) rows = lines(text).map((x) => "+" + x) }
    } catch { continue }
    files.push({ path: file, rows, plus: rows.filter((x) => x[0] === "+").length, minus: 0, created: true })
  }
  return { branch, files }
}

export async function gitCommit(cwd: string, message: string): Promise<string> {
  const top = (await git(cwd, "rev-parse", "--show-toplevel")).text.trim()
  for (const args of [["add", "--all"], ["commit", "-m", message]]) {
    const { code, text } = await git(top, ...args)
    if (code) throw new Error(text.trim() || "Git could not commit.")
  }
  return (await git(top, "log", "-1", "--format=%h %s")).text.trim()
}

export async function trackedFiles(cwd: string): Promise<string[] | null> {
  try {
    const { code, text } = await git(cwd, "ls-files", "-co", "--exclude-standard")
    const files = text.split(/\r?\n/).filter(Boolean).slice(0, 40000)
    // A folder that a repository around it ignores has files too, but Git does not name them.
    return code || !files.length ? null : files
  } catch { return null }
}
