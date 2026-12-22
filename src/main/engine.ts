import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import readline from "node:readline"
import type { Json, StartOptions } from "../shared/types.ts"
import { environment, findCli } from "./cli.ts"
import { answerVisuals } from "./visuals.ts"

interface Listener {
  message(message: Json): void
  asked(request: string, body: Json): void
  withdrawn(request: string): void
  /** The CLI skips the shared "allow" rules of a folder that it was never told to trust. */
  untrusted?(): void
  exit(reason: string | null): void
}

/** One Claude Code process. Messages are lines of JSON on its input and output. The CLI runs exactly as you installed it. */
export class Engine {
  private pending = new Map<string, { done(value: Json): void; fail(error: Error): void }>()
  private errors: string[] = []
  private sequence = 0
  private closing = false
  used = Date.now()

  private child: ChildProcess
  private listener: Listener

  private constructor(child: ChildProcess, listener: Listener) {
    this.child = child
    this.listener = listener
    child.stdin!.on("error", () => {})
    child.stderr!.setEncoding("utf8").on("data", (text: string) => {
      for (const line of text.split("\n")) if (line.trim()) this.errors.push(line.replace(/\x1b\[[0-9;]*m/g, "").trim())
      if (/permissions\.allow entr.*has not been trusted/.test(text)) this.listener.untrusted?.()
      this.errors.splice(0, this.errors.length - 12)
    })
    readline.createInterface({ input: child.stdout!, crlfDelay: Infinity }).on("line", (line) => {
      if (line[0] !== "{" || this.closing) return
      let message: Json
      try { message = JSON.parse(line) } catch { return }
      this.receive(message)
    })
    child.on("error", (error) => this.ended(error.message))
    child.on("close", () => this.ended(this.errors.findLast((x) => /error/i.test(x)) ?? this.errors.at(-1) ?? null))
  }

  static async start(cwd: string, args: string[], listener: Listener) {
    const file = await findCli()
    if (!file) throw new Error("Claude Code is not installed.")
    const env = await environment({ CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1", CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: "1" })
    const base = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-prompt-tool", "stdio"]
    return new Engine(spawn(file, [...base, ...args], { cwd, env, windowsHide: true, detached: process.platform !== "win32" }), listener)
  }

  static arguments(options: StartOptions, settings: Json): string[] {
    const args = options.resume ? ["--resume", options.id] : ["--session-id", options.id]
    if (options.fork) args.push("--fork-session")
    if (options.resumeAt) args.push("--resume-session-at", options.resumeAt)
    if (options.worktree && !options.resume) args.push("--worktree")
    if (options.model) args.push("--model", options.model)
    if (options.effort) args.push("--effort", options.effort)
    if (options.mode === "bypassPermissions") args.push("--allow-dangerously-skip-permissions")
    for (const folder of options.folders ?? []) args.push("--add-dir", folder)
    if (settings.suggestions) args.push("--prompt-suggestions", "true")
    if (Object.keys(settings.flags).length) args.push("--settings", JSON.stringify(settings.flags))
    return args
  }

  get alive() { return !this.closing && this.child.exitCode === null }

  private receive(message: Json) {
    if (message.type === "control_response") {
      const { request_id, subtype, response, error } = message.response ?? {}
      const waiting = this.pending.get(request_id)
      if (!waiting) return
      this.pending.delete(request_id)
      subtype === "success" ? waiting.done(response ?? {}) : waiting.fail(new Error(error ?? "The request failed."))
    } else if (message.type === "control_request") {
      const visual = answerVisuals(message.request)
      if (visual) this.reply(message.request_id, visual)
      else this.listener.asked(message.request_id, message.request)
    } else if (message.type === "control_cancel_request") this.listener.withdrawn(message.request_id)
    else if (message.type !== "keep_alive") this.listener.message(message)
  }

  private ended(reason: string | null) {
    const early = !this.closing
    this.closing = true
    for (const waiting of this.pending.values()) waiting.fail(new Error(reason ?? "Claude Code stopped."))
    this.pending.clear()
    if (early) this.listener.exit(reason)
  }

  private write(value: Json) {
    if (!this.alive) throw new Error("Claude Code is not running.")
    this.used = Date.now()
    this.child.stdin!.write(JSON.stringify(value) + "\n")
  }

  control(request: Json, seconds = 30): Promise<Json> {
    const id = `ccreen-${++this.sequence}`
    return new Promise((done, fail) => {
      const limit = setTimeout(() => { this.pending.delete(id); fail(new Error("Claude Code did not answer in time.")) }, seconds * 1000)
      const settle = <T>(next: (value: T) => void) => (value: T) => { clearTimeout(limit); next(value) }
      this.pending.set(id, { done: settle(done), fail: settle(fail) })
      try { this.write({ type: "control_request", request_id: id, request }) } catch (error) { this.pending.delete(id); settle(fail)(error as Error) }
    })
  }

  send(content: Json) {
    const uuid = randomUUID()
    this.write({ type: "user", uuid, message: { role: "user", content }, parent_tool_use_id: null })
    return uuid
  }
  reply(request: string, response: Json) { this.write({ type: "control_response", response: { subtype: "success", request_id: request, response } }) }
  refuse(request: string, error: string) { this.write({ type: "control_response", response: { subtype: "error", request_id: request, error } }) }

  /** Closing its input lets the CLI save the session before it exits. */
  close(): Promise<void> {
    if (this.closing) return Promise.resolve()
    this.closing = true
    for (const waiting of this.pending.values()) waiting.fail(new Error("The session was closed."))
    this.pending.clear()
    this.child.stdin!.end()
    return new Promise((done) => {
      const force = setTimeout(() => this.kill(), 2500)
      const finish = () => { clearTimeout(force); done() }
      this.child.exitCode !== null ? finish() : this.child.once("close", finish)
    })
  }

  private kill() {
    const { pid } = this.child
    if (!pid) return
    try {
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true })
      else process.kill(-pid, "SIGKILL")
    } catch { this.child.kill("SIGKILL") }
  }
}
