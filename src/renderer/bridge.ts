import type { Bridge } from "../shared/types.ts"
declare global { interface Window { ccreen: Bridge & { busy(id: string, on: boolean): void } } }
export const bridge = window.ccreen
export const call: Bridge["invoke"] = (name, ...args) => window.ccreen.invoke(name, ...args)
export const mac = window.ccreen.platform === "darwin"
/** "Ctrl+K" on Windows and Linux, "⌘K" on a Mac. */
export const keys = (text: string) => (mac ? text.replace("Ctrl+`", "⌃`").replace("Ctrl+", "⌘").replace("Shift+", "⇧").replace("Alt+", "⌥") : text)
