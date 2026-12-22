// Puts the website together in out-site/. GitHub Pages serves it from there.
//   npm run site            the page
//   npm run site -- social  also draws docs/images/social.png, the picture that links to the project show (needs Chrome)
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

const root = path.resolve(import.meta.dirname, ".."), out = path.join(root, "out-site")
const repo = "https://github.com/abobusprrtich-dot/ccreen", url = "https://abobusprrtich-dot.github.io/ccreen/"
// The workflow passes the version of the latest release, because its files are what the page links to.
const version = (process.env.SITE_VERSION || JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version).replace(/^v/, "")
const download = `${repo}/releases/download/v${version}`
const words = { url, repo, version, download, files: `${download}/CCreen-Code-${version}` }

const copy = (from, to) => { fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true }); fs.copyFileSync(path.join(root, from), path.join(out, to)) }
fs.rmSync(out, { recursive: true, force: true })
for (const file of ["style.css", "page.js"]) copy(`site/${file}`, file)
fs.writeFileSync(path.join(out, "index.html"), fs.readFileSync(path.join(root, "site/index.html"), "utf8").replace(/\{\{(\w+)\}\}/g, (all, name) => { if (!words[name]) throw new Error(`Unknown word ${all}`); return words[name] }))
fs.writeFileSync(path.join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${url}</loc><lastmod>${new Date().toISOString().slice(0, 10)}</lastmod></url></urlset>\n`)
fs.writeFileSync(path.join(out, ".nojekyll"), "")
copy("build/icon.svg", "icon.svg")
for (const name of fs.readdirSync(path.join(root, "docs/images"))) copy(`docs/images/${name}`, `images/${name}`)
const fonts = "node_modules/@fontsource-variable"
copy(`${fonts}/source-serif-4/files/source-serif-4-latin-wght-normal.woff2`, "fonts/serif.woff2")
copy(`${fonts}/inter/files/inter-latin-wght-normal.woff2`, "fonts/sans.woff2")
copy(`${fonts}/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2`, "fonts/mono.woff2")

if (process.argv.includes("social")) {
  const { chromium } = await import("playwright-core")
  const browser = await chromium.launch({ channel: "chrome" }), page = await browser.newPage({ viewport: { width: 1280, height: 640 } })
  const card = path.join(out, "social.html")
  fs.writeFileSync(card, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="style.css"><style>
    body { width: 1280px; height: 640px; overflow: hidden; background: #1d5fc9; color: #fff; position: relative }
    div { position: absolute; left: 64px; top: 72px; width: 500px } .icon { width: 84px } h1 { font-size: 58px; margin: 26px 0 18px; max-width: none } p { font-size: 25px; line-height: 1.42 }
    .shot { position: absolute; left: 620px; top: 72px; width: 1010px; max-width: none; border-radius: 14px; box-shadow: 0 30px 70px -20px #071a3dcc }</style>
    <div><img class="icon" src="icon.svg"><h1>CCreen Code</h1><p>An open-source desktop experience for the Claude Code CLI on Windows, macOS and Linux</p><p style="font-size:19px;color:#dbe8ff">Built by an enthusiast, not affiliated with Anthropic</p></div><img class="shot" src="images/session.png">`)
  await page.goto(pathToFileURL(card).href)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: path.join(root, "docs/images/social.png") })
  await browser.close()
  fs.rmSync(card)
  copy("docs/images/social.png", "images/social.png")
}
console.log(`The site for ${version} is in out-site/`)
