// A conversation that contains every kind of thing an answer can have. All of it is made up.
export const rich = `Here is what I found. The **short version**: the cache helps, but only for *repeated* reads, and ~~never~~ rarely for writes.

## What changed

1. The parser keeps blank lines
   - inside code blocks
   - and in \`nested\` lists
2. Reads are cached for \`5 s\`, see [src/cache.ts:12](src/cache.ts:12) and the [guide](https://example.com/guide)
3. Costs went from $5 to $3

- [x] Read the code
- [ ] Update the docs

| Endpoint | Before | After | Note |
|:--|--:|--:|:-:|
| \`/users\` | 1,240 ms | 310 ms | cached |
| \`/orders\` | 890 ms | 402 ms | |
| \`/search\` | 2,310 ms | 1,980 ms | needs an index |

\`\`\`ts
export async function read(key: string): Promise<Value | null> {
  const hit = cache.get(key) // fast path
  if (hit && Date.now() - hit.at < 5_000) return hit.value
  return load(key, { retries: 3 })
}
\`\`\`

> The numbers come from the staging database.

> [!WARNING]
> Clear the cache after a migration.

The hit rate follows $h = \\frac{n_{hit}}{n_{hit} + n_{miss}}$, and the expected time is:

$$T = h \\cdot t_{cache} + (1 - h) \\cdot t_{db}$$

\`\`\`mermaid
flowchart LR
  A[Request] --> B{In cache?}
  B -- yes --> C[Answer]
  B -- no --> D[(Database)] --> C
\`\`\`

Press <kbd>Ctrl</kbd> + <kbd>R</kbd> to try it. <script>window.hacked = 1</script><img src=x onerror="window.hacked = 2">`

const chart = (type, extra) => ({ title: `A ${type} chart`, type, ...extra })
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
export const charts = [
  chart("column", { title: "Response time by endpoint", note: "Staging, 50 requests each", labels: ["/users", "/orders", "/search", "/login"], unit: "ms", series: [{ name: "Before", values: [1240, 890, 2310, 420] }, { name: "After", values: [310, 402, 1980, 415] }], reference: { label: "Target", value: 500 } }),
  chart("line", { title: "Requests per month", labels: months, series: [{ name: "Web", values: [12000, 15400, 14900, 21000, 26500, 31200] }, { name: "Mobile", values: [8000, 9100, 12800, 16700, 18200, 24900] }] }),
  chart("area", { title: "Memory", labels: months, unit: "MB", series: [{ name: "Heap", values: [120, 180, 160, 240, 210, 190] }] }),
  chart("stacked", { title: "Time by phase", labels: ["Build", "Test", "Deploy"], unit: "s", series: [{ name: "Wait", values: [12, 30, 8] }, { name: "Run", values: [44, 91, 20] }, { name: "Upload", values: [6, 4, 31] }] }),
  chart("bar", { title: "Largest modules", labels: ["renderer/components/Transcript", "main/index", "shared/text", "worker"], unit: "KB", series: [{ name: "Size", values: [48.2, 21.5, 6.1, 9.8] }] }),
  chart("donut", { title: "Lines by language", labels: ["TypeScript", "CSS", "HTML", "Shell"], series: [{ name: "Lines", values: [5200, 900, 60, 140] }] }),
  chart("scatter", { title: "Size and time", x_title: "Size (KB)", y_title: "Time", unit: "ms", series: [{ name: "Files", points: [{ x: 4, y: 12 }, { x: 18, y: 30 }, { x: 40, y: 72 }, { x: 55, y: 80 }, { x: 90, y: 160, label: "bundle.js" }] }] }),
]
export const drawing = `<style>.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}b{color:var(--accent)}</style><div class="row"><button id="b">Count</button><span>Pressed <b id="n">0</b> times</span></div><svg viewBox="0 0 300 60" width="300"><rect x="2" y="10" width="120" height="40" rx="8" fill="var(--s1)"/><circle cx="200" cy="30" r="22" fill="var(--s3)"/></svg><script>let n=0;document.getElementById("b").onclick=()=>document.getElementById("n").textContent=++n;fetch("https://example.com").catch(()=>document.body.dataset.net="blocked")</script>`

const patch = (file, lines) => ({ filePath: file, structuredPatch: [{ oldStart: 8, oldLines: 4, newStart: 8, newLines: 5, lines }] })
export function conversation(cwd, picture) {
  const lines = [], file = (name) => `${cwd.replace(/\\/g, "/")}/${name}`
  let last = null, n = 0
  const add = (entry) => { const uuid = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; lines.push({ uuid, parentUuid: last, timestamp: new Date(Date.UTC(2026, 10, 3, 9, n)).toISOString(), ...entry }); last = uuid }
  const person = (content) => add({ type: "user", message: { role: "user", content } }), claude = (...content) => add({ type: "assistant", message: { id: `m${n}`, model: "claude-opus-5-5", usage: { input_tokens: 900, output_tokens: 240 }, content } })
  const use = (id, name, input) => ({ type: "tool_use", id, name, input }), result = (id, content, toolUseResult, bad) => add({ type: "user", toolUseResult, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, ...(bad ? { is_error: true } : {}) }] } })
  person("The API is slow. Can you find out why and fix it?")
  claude({ type: "thinking", thinking: "First look at how reads are done." }, use("a1", "Read", { file_path: file("src/api.ts") }), use("a2", "Grep", { pattern: "cache" }))
  result("a1", "export const api = 1"); result("a2", "src/cache.ts:12")
  claude(use("t1", "TodoWrite", { todos: [{ content: "Measure", status: "completed" }, { content: "Add a cache", status: "in_progress", activeForm: "Adding a cache" }, { content: "Write a test", status: "pending" }] }))
  claude({ type: "text", text: "Every request reads the same rows again. I will add a small cache." }, use("b1", "Edit", { file_path: file("src/api.ts"), old_string: "a", new_string: "b" }), use("b2", "Write", { file_path: file("src/cache.ts"), content: "x" }), use("b3", "Bash", { command: "npm test", description: "Run the tests" }))
  result("b1", "ok", patch(file("src/api.ts"), [" export async function read(key: string) {", "-  return db.find(key)", "+  const hit = cache.get(key)", "+  return hit ?? db.find(key)", " }"]))
  result("b2", "ok", { type: "create", filePath: file("src/cache.ts"), content: "export const cache = new Map()\nexport const age = 5_000\n", structuredPatch: [] })
  result("b3", "1 test failed: expected 5000, got 5", undefined, true)
  if (picture) { claude(use("c1", "Read", { file_path: file("before.png") }), use("c2", "Read", { file_path: file("after.png") })); for (const id of ["c1", "c2"]) result(id, [{ type: "image", source: { type: "base64", media_type: "image/png", data: picture } }]) }
  claude({ type: "text", text: rich })
  person("Show me the numbers as charts, and something I can click.")
  claude(...charts.map((c, i) => use(`v${i}`, "mcp__ccreen__show_chart", c)), use("w", "mcp__ccreen__show_visual", { title: "A small counter", html: drawing }))
  charts.forEach((_, i) => result(`v${i}`, "shown")); result("w", "shown")
  claude(use("q", "AskUserQuestion", { questions: [{ question: "Which database?", header: "Database", multiSelect: false, options: [{ label: "Staging", description: "Safe" }, { label: "Production", description: "Real numbers" }] }] }))
  result("q", "answered", { questions: [], answers: { "Which database?": "Staging" } })
  claude(use("f", "ReportFindings", { level: "high", findings: [{ file: "src/cache.ts", line: 2, summary: "The age is compared in seconds, but stored in milliseconds.", short_summary: "Wrong unit for the age", failure_scenario: "Entries never expire.", severity: "important" }, { file: "src/api.ts", summary: "The name read is used twice.", failure_scenario: "None", severity: "nit" }] }))
  result("f", "ok")
  claude({ type: "text", text: "Two things are left, both small. Tell me which one to start with." })
  lines.push({ type: "ai-title", aiTitle: "Make the API faster", sessionId: "x" }, { type: "pr-link", sessionId: "x", prNumber: 12, prUrl: "https://github.com/example/api/pull/12", prRepository: "example/api" })
  return lines
}
