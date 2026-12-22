import type { Json } from "../shared/types.ts"

/**
 * Two tools that this app lends to Claude, so an answer can contain a real chart or a small interactive drawing.
 * The CLI talks to them with MCP messages over the same connection, and the interface draws them from the tool call itself.
 */
const text = { type: "string" }
const tools = [
  {
    name: "show_chart",
    description:
      "Draw a chart inside the conversation. Use it whenever numbers are easier to understand as a picture: comparisons, trends, shares, distributions. " +
      "Give real values, never made-up ones. The app adds axes, colors, a legend, tooltips and a table view, so send only the data. Prefer this over ASCII charts and over writing an image file.",
    inputSchema: {
      type: "object",
      properties: {
        title: { ...text, description: "What the chart shows, in a few words" },
        note: { ...text, description: "One short sentence under the title, such as the source or the period" },
        type: { type: "string", enum: ["column", "bar", "stacked", "line", "area", "scatter", "donut"], description: "column: compare a few categories. bar: long names or rankings. stacked: parts of totals. line or area: change over time. scatter: relation of two measures. donut: at most six shares of one whole" },
        labels: { type: "array", items: text, description: "One label for each value: categories or points in time. Not used by scatter" },
        series: {
          type: "array", minItems: 1, maxItems: 8,
          items: {
            type: "object",
            properties: { name: text, values: { type: "array", items: { type: ["number", "null"] }, description: "One value for each label" }, points: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, label: text }, required: ["x", "y"] }, description: "For scatter only" } },
            required: ["name"],
          },
        },
        unit: { ...text, description: "Written with each value, for example ms, % or $" },
        x_title: text,
        y_title: text,
        reference: { type: "object", properties: { label: text, value: { type: "number" } }, required: ["label", "value"], description: "A target or limit drawn as a dashed line" },
      },
      required: ["title", "type", "series"],
    },
    _meta: { "anthropic/alwaysLoad": true },
  },
  {
    name: "show_visual",
    description:
      "Show a small self-contained HTML or SVG piece inside the conversation: a diagram, a mockup, an explainer with controls, a calculator. For plain numbers use show_chart, and for flowcharts a mermaid code block is enough. " +
      "Send one fragment with inline <style> and <script>, without <html> or <body>. There is no network, so no external scripts, fonts or images. The background is transparent and the theme can be dark or light: " +
      "use the CSS variables --ink, --soft, --muted, --surface, --raised, --line, --accent, --good, --bad and --warn for color and let the width be fluid.",
    inputSchema: { type: "object", properties: { title: { ...text, description: "What it shows, in a few words" }, html: { ...text, description: "The HTML or SVG fragment" } }, required: ["title", "html"] },
    _meta: { "anthropic/alwaysLoad": true },
  },
]

export const visualServer = "ccreen"
const prefix = `mcp__${visualServer}__`

function problem(name: string, input: Json): string | null {
  if (name === "show_visual") return typeof input?.html === "string" && input.html.trim() ? null : "html is empty."
  if (name !== "show_chart") return `There is no tool named ${name}.`
  const series: Json[] = Array.isArray(input?.series) ? input.series : []
  if (!series.length) return "series is empty."
  if (input.type === "scatter") return series.every((s) => s.points?.length) ? null : "Each series of a scatter chart needs points."
  if (!Array.isArray(input.labels) || !input.labels.length) return "labels is empty."
  const wrong = series.find((s) => s.values?.length !== input.labels.length)
  if (wrong) return `"${wrong.name}" has ${wrong.values?.length ?? 0} values for ${input.labels.length} labels.`
  return input.type === "donut" && series.length > 1 ? "A donut shows one series." : null
}

/** Answers requests about the two tools. Returns null for everything else. */
export function answerVisuals(request: Json): Json | null {
  // They only draw in a closed-off frame, so there is nothing to approve.
  if (request?.subtype === "can_use_tool" && String(request.tool_name).startsWith(prefix)) return { behavior: "allow", updatedInput: request.input }
  if (request?.subtype !== "mcp_message" || request.server_name !== visualServer) return null
  const { id, method, params } = request.message ?? {}
  const result = (value: Json) => ({ mcp_response: { jsonrpc: "2.0", id: id ?? 0, result: value } })
  switch (method) {
    case "initialize": return result({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: visualServer, version: "1" } })
    case "tools/list": return result({ tools })
    case "tools/call": {
      const wrong = problem(params.name, params.arguments)
      return result({ content: [{ type: "text", text: wrong ?? "It is on the screen. Do not repeat its contents in text." }], isError: Boolean(wrong) })
    }
    default: return result({})
  }
}
