import { contextBridge, ipcRenderer, webUtils } from "electron"
import type { Bridge } from "../shared/types.ts"

/** The only door between the page and the computer. The main process checks who is asking. */
const bridge: Bridge & { busy(id: string, on: boolean): void } = {
  platform: process.platform,
  invoke: async (name, ...args) => {
    const answer = await ipcRenderer.invoke(name, ...args)
    if (answer.error !== undefined) throw new Error(answer.error)
    return answer.value
  },
  on: (name, listener) => {
    const relay = (_: unknown, ...args: unknown[]) => (listener as (...args: unknown[]) => void)(...args)
    ipcRenderer.on(name, relay)
    return () => ipcRenderer.off(name, relay)
  },
  pathOf: (file) => webUtils.getPathForFile(file),
  busy: (id, on) => ipcRenderer.send("busy", id, on),
}
contextBridge.exposeInMainWorld("ccreen", bridge)
