// Bundles the main process, the preload script, the worker and the interface into out/.
//   node scripts/build.mjs           for a release
//   node scripts/build.mjs --watch   rebuilds while you work
import fs from "node:fs"
import path from "node:path"
import { build, context } from "esbuild"

process.chdir(path.join(import.meta.dirname, ".."))
const watch = process.argv.includes("--watch")
fs.rmSync("out", { recursive: true, force: true })
fs.mkdirSync("out/ui", { recursive: true })
fs.copyFileSync("src/renderer/index.html", "out/ui/index.html")
if (fs.existsSync("build/icon.png")) fs.copyFileSync("build/icon.png", "out/icon.png")

const common = { bundle: true, sourcemap: watch ? "inline" : false, minify: !watch, logLevel: "warning", legalComments: "none", define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") } }
const node = { ...common, platform: "node", target: "node22", external: ["electron", "@lydell/node-pty"] }
const jobs = [
  { ...node, entryPoints: { main: "src/main/index.ts", worker: "src/main/worker.ts" }, outdir: "out", format: "esm", outExtension: { ".js": ".mjs" } },
  { ...node, entryPoints: { preload: "src/preload/index.ts" }, outdir: "out", format: "cjs", outExtension: { ".js": ".cjs" } },
  { ...common, entryPoints: { main: "src/renderer/main.tsx" }, outdir: "out/ui", platform: "browser", format: "esm", splitting: true, target: "chrome140", jsx: "automatic", loader: { ".woff2": "file", ".woff": "empty", ".ttf": "empty" }, assetNames: "fonts/[name]-[hash]", chunkNames: "parts/[name]-[hash]" },
]
if (watch) { for (const job of jobs) await (await context(job)).watch(); console.log("Watching. Start the app with: npx electron .") }
else {
  const results = await Promise.all(jobs.map((job) => build({ ...job, metafile: true })))
  licenses(results.flatMap((r) => Object.keys(r.metafile.inputs)))
}

/** The bundle contains other people's work. Their licenses travel with it. */
function licenses(inputs) {
  const folders = new Set(["node_modules/@lydell/node-pty", ...inputs.map((i) => i.match(/^(node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean)])
  const parts = [...folders].sort().map((folder) => {
    const { name, version, license } = JSON.parse(fs.readFileSync(`${folder}/package.json`, "utf8")), file = fs.readdirSync(folder).find((x) => /^(licen[sc]e|copying)/i.test(x))
    return `${name} ${version} (${typeof license === "string" ? license : "see below"})\n\n${file ? fs.readFileSync(`${folder}/${file}`, "utf8").trim() : ""}`
  })
  fs.writeFileSync("out/licenses.txt", parts.join(`\n\n${"-".repeat(80)}\n\n`) + "\n")
}
