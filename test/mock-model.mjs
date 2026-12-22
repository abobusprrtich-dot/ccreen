// A small local stand-in for the Messages API, so the real Claude Code CLI can run in tests without an account, a network or any cost.
// What you type decides the reply:
//   use <Tool> <json>          calls that tool once
//   say <text>                 answers with that text
//   slowly <text>              answers in small pieces
//   anything else              "Noted."
import http from "node:http"
import fs from "node:fs"

const log = process.env.MOCK_LOG
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
let count = 0

/** The newest thing a person typed, without the reminders that the CLI adds around it. */
function lastTurn(messages = []) {
  const turns = messages
    .filter((m) => m.role === "user")
    .map((m) => (Array.isArray(m.content) ? m.content : [{ type: "text", text: String(m.content ?? "") }]).filter((p) => !(p.type === "text" && /^\s*<system-reminder>/.test(p.text))))
    .filter((parts) => parts.length)
  const parts = turns.at(-1) ?? []
  // The CLI may put notes of its own, such as a changed model, in front of what was typed.
  const texts = parts.filter((p) => p.type === "text").map((p) => p.text)
  const text = texts.findLast((t) => /^\s*(use|say|slowly) /.test(t)) ?? texts.join("\n")
  return { text, results: parts.filter((p) => p.type === "tool_result") }
}

function reply(body) {
  const { text, results } = lastTurn(body.messages)
  const tool = (name, input) => ({ type: "tool_use", id: `toolu_${++count}`, name, input })
  if (results.length && !text) return [{ type: "text", text: "Finished **the task**." }]
  const use = text.match(/^\s*use (\S+) ([\s\S]+)$/)
  if (use) return [{ type: "thinking", thinking: "This needs a tool.", signature: "c2ln" }, tool(use[1], JSON.parse(use[2]))]
  const say = text.match(/^\s*(say|slowly) ([\s\S]+)$/)
  if (say) return [{ type: "text", text: say[2], slow: say[1] === "slowly" }]
  return [{ type: "text", text: "Noted." }]
}

const server = http.createServer(async (request, response) => {
  let raw = ""
  for await (const chunk of request) raw += chunk
  let body = {}
  try { body = JSON.parse(raw) } catch {}
  if (log) fs.appendFileSync(log, JSON.stringify({ url: request.url, model: body.model, tools: body.tools, system: body.system, last: body.messages?.at(-1), pictures: JSON.stringify(body.messages ?? "").match(/"type":"image"/g)?.length ?? 0 }) + "\n")
  const json = (status, value) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(value)) }
  if (request.url.includes("count_tokens")) return json(200, { input_tokens: 1200 })
  if (!request.url.startsWith("/v1/messages")) return json(404, { type: "error", error: { type: "not_found_error", message: "not part of the mock" } })

  const id = `msg_${++count}`
  const blocks = reply(body)
  const stop = blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn"
  const usage = { input_tokens: 12000, cache_creation_input_tokens: 0, cache_read_input_tokens: 30000, output_tokens: 40 }
  const message = { id, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage }
  if (!body.stream) return json(200, { ...message, content: blocks.filter((b) => b.type === "text").map(({ text }) => ({ type: "text", text })), stop_reason: "end_turn" })

  response.writeHead(200, { "content-type": "text/event-stream" })
  const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  const delta = (index, value) => send("content_block_delta", { index, delta: value })
  send("message_start", { message })
  for (const [index, block] of blocks.entries()) {
    if (block.type === "text") {
      send("content_block_start", { index, content_block: { type: "text", text: "" } })
      for (const piece of block.text.match(/[\s\S]{1,12}/g) ?? []) { delta(index, { type: "text_delta", text: piece }); if (block.slow) await sleep(40) }
    } else if (block.type === "thinking") {
      send("content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } })
      delta(index, { type: "thinking_delta", thinking: block.thinking }); delta(index, { type: "signature_delta", signature: block.signature })
    } else {
      send("content_block_start", { index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } })
      delta(index, { type: "input_json_delta", partial_json: JSON.stringify(block.input) })
    }
    send("content_block_stop", { index })
  }
  send("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 40 } })
  send("message_stop", {})
  response.end()
})
server.listen(0, "127.0.0.1", () => console.log(server.address().port))
