// Draws build/icon.png from build/icon.svg. The packager makes the formats of each system from it.
//   npm run icon
import fs from "node:fs"
import path from "node:path"
import { app, BrowserWindow } from "electron"

const folder = path.join(import.meta.dirname, "../build"), size = 1024
void app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } })
  const svg = fs.readFileSync(path.join(folder, "icon.svg"), "utf8")
  await window.loadURL(`data:text/html,${encodeURIComponent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)}`)
  await new Promise((done) => setTimeout(done, 400))
  const picture = await window.webContents.capturePage()
  fs.writeFileSync(path.join(folder, "icon.png"), picture.resize({ width: size, height: size, quality: "best" }).toPNG())
  app.quit()
})
