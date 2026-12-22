import { randomUUID } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import type { IPty } from "@lydell/node-pty"
import { environment } from "./cli.ts"

const open = new Map<string, IPty>()

/** Your own shell, in the folder of the session. */
export async function openTerminal(cwd: string, columns: number, rows: number, on: { data(id: string, text: string): void; exit(id: string): void }) {
  const { spawn } = await import("@lydell/node-pty")
  const windows = process.platform === "win32", id = randomUUID()
  const shell = windows ? `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` : process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash")
  const pty = spawn(shell, windows ? ["-NoLogo"] : ["-l"], { name: "xterm-256color", cols: columns, rows, cwd: fs.existsSync(cwd) ? cwd : os.homedir(), env: await environment({ TERM_PROGRAM: "CCreen" }) })
  open.set(id, pty)
  pty.onData((text) => on.data(id, text))
  pty.onExit(() => { if (open.delete(id)) on.exit(id) })
  return id
}
export const writeTerminal = (id: string, text: string) => open.get(id)?.write(text)
export const resizeTerminal = (id: string, columns: number, rows: number) => { try { open.get(id)?.resize(Math.max(2, columns), Math.max(2, rows)) } catch { /* it has just ended */ } }
export function closeTerminal(id: string) {
  const pty = open.get(id)
  open.delete(id)
  try { pty?.kill() } catch { /* already gone */ }
}
export const closeTerminals = () => [...open.keys()].forEach(closeTerminal)
