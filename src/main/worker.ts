import { parentPort } from "node:worker_threads"
import * as sessions from "./sessions.ts"

type Name = "listSessions" | "loadSession" | "renameSession" | "library" | "insights" | "searchSessions"

parentPort!.on("message", async ({ id, name, args }: { id: number; name: Name; args: unknown[] }) => {
  try {
    const value = await (sessions[name] as (...args: unknown[]) => unknown)(...args)
    parentPort!.postMessage({ id, value })
  } catch (error) {
    parentPort!.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
})
