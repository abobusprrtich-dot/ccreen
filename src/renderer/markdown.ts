import DOMPurify from "dompurify"
import hljs from "highlight.js/lib/common"
import dockerfile from "highlight.js/lib/languages/dockerfile"
import elixir from "highlight.js/lib/languages/elixir"
import powershell from "highlight.js/lib/languages/powershell"
import scala from "highlight.js/lib/languages/scala"
import dart from "highlight.js/lib/languages/dart"
import { Marked, type Token, type Tokens, type TokensList } from "marked"

for (const [name, language] of Object.entries({ dockerfile, elixir, powershell, scala, dart })) hljs.registerLanguage(name, language)

export const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const named: Record<string, string> = { tsx: "typescript", jsx: "javascript", mjs: "javascript", cjs: "javascript", ps1: "powershell", sh: "bash", zsh: "bash", console: "bash", shell: "bash", yml: "yaml", md: "markdown", h: "c", hpp: "cpp", kts: "kotlin", rs: "rust", py: "python", rb: "ruby", cs: "csharp", fs: "fsharp", htm: "xml", html: "xml", svg: "xml", vue: "xml", xaml: "xml", csproj: "xml", jsonc: "json", json5: "json", toml: "ini", ino: "cpp", text: "", txt: "", plaintext: "" }
export const languageOf = (name: string) => { const known = named[name.toLowerCase()] ?? name.toLowerCase(); return known && hljs.getLanguage(known) ? known : "" }

/** Colored code as safe HTML. Unknown languages stay plain, because guessing is often wrong. */
export function highlight(code: string, language: string): string {
  const known = languageOf(language)
  if (!known || code.length > 120_000) return escape(code)
  try { return hljs.highlight(code, { language: known, ignoreIllegals: true }).value } catch { return escape(code) }
}

const copyIcon = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>'
export const codeBlock = (code: string, language: string) =>
  `<div class="code"><div class="code-head"><span>${escape(language || "text")}</span><button type="button" class="icon small" data-copy="code" title="Copy code" aria-label="Copy code">${copyIcon}</button></div><pre tabindex="0"><code>${highlight(code, language)}</code></pre></div>`

// ---- Formulas. A dollar sign only opens one when it hugs its content, so "$5 and $10" stays text. ----
interface Formula extends Tokens.Generic { type: "formula"; tex: string; block: boolean }
const formulaHtml = (tex: string, block: boolean) => `<${block ? "div" : "span"} class="formula${block ? " block" : ""}" data-tex="${escape(tex)}">${escape(tex)}</${block ? "div" : "span"}>`
const formula = {
  block: {
    name: "formulaBlock", level: "block" as const,
    start: (src: string) => src.match(/(^|\n)(\$\$|\\\[)/)?.index,
    tokenizer(src: string): Formula | undefined { const m = src.match(/^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])(?:\n+|$)/); return m ? { type: "formula", raw: m[0], tex: (m[1] ?? m[2]).trim(), block: true } : undefined },
  },
  inline: {
    name: "formulaInline", level: "inline" as const,
    start: (src: string) => src.match(/\$|\\\(/)?.index,
    tokenizer(src: string): Formula | undefined { const m = src.match(/^(?:\$\$([^\n$]+?)\$\$|\$(?!\s)((?:\\.|[^\\\n$])+?)(?<!\s)\$(?!\d)|\\\(([^\n]+?)\\\))/); return m ? { type: "formula", raw: m[0], tex: (m[1] ?? m[2] ?? m[3]).trim(), block: false } : undefined },
  },
}

const alerts: Record<string, string> = { NOTE: "Note", TIP: "Tip", IMPORTANT: "Important", WARNING: "Warning", CAUTION: "Caution" }
const marked = new Marked({ gfm: true, breaks: false })
marked.use({
  extensions: [formula.block, formula.inline, { name: "formula", renderer: (token) => formulaHtml((token as Formula).tex, (token as Formula).block) }],
  renderer: {
    code: ({ text, lang }) => codeBlock(text, (lang ?? "").split(/\s/)[0]),
    // Where a link leads is decided when you click it: a web page, or a file on this computer.
    link({ href, title, tokens }) { return `<a href="#" data-target="${escape(href)}"${title ? ` title="${escape(title)}"` : ""}>${this.parser.parseInline(tokens)}</a>` },
    image: ({ href, text }) => `<span class="picture" data-image="${escape(href)}">${escape(text || href)}</span>`,
    table(token) {
      const cell = (c: Tokens.TableCell, name: string) => `<${name}${c.align ? ` class="${c.align}"` : ""}>${this.parser.parseInline(c.tokens)}</${name}>`
      return `<div class="table"><div class="table-scroll" tabindex="0"><table><thead><tr>${token.header.map((c) => cell(c, "th")).join("")}</tr></thead><tbody>${token.rows.map((r) => `<tr>${r.map((c) => cell(c, "td")).join("")}</tr>`).join("")}</tbody></table></div><button type="button" class="icon small" data-copy="table" title="Copy table" aria-label="Copy table">${copyIcon}</button></div>`
    },
    listitem(item) {
      const body = this.parser.parse(item.tokens)
      return item.task ? `<li class="task"><span class="box${item.checked ? " done" : ""}" role="img" aria-label="${item.checked ? "Done" : "Not done"}"></span><div>${body}</div></li>` : `<li>${body}</li>`
    },
    checkbox: () => "",
    blockquote({ tokens }) {
      const body = this.parser.parse(tokens), kind = body.match(/^\s*<p>\[!(\w+)\]\s*/)
      return kind && alerts[kind[1].toUpperCase()] ? `<div class="alert ${kind[1].toLowerCase()}"><strong>${alerts[kind[1].toUpperCase()]}</strong>${body.replace(kind[0], "<p>")}</div>` : `<blockquote>${body}</blockquote>`
    },
    // Raw HTML in an answer is shown the way it was written. Drawings have their own tool.
    html: ({ text }) => (/^<\/?(br|kbd|sub|sup|details|summary|b|i|em|strong|u|s|p|div|span|mark|small|hr|ul|ol|li|table|thead|tbody|tr|td|th)\b[^>]*>/i.test(text.trim()) || /^\s*<!--/.test(text) ? text : escape(text)),
  },
})

const clean = (html: string) => DOMPurify.sanitize(html, { FORBID_TAGS: ["style", "form", "input", "textarea", "select", "iframe", "img", "video", "audio", "object", "embed", "link", "meta"], FORBID_ATTR: ["style", "id", "name", "srcset", "src", "action"], ALLOW_DATA_ATTR: true })

export type Block = { raw: string; code?: { language: string; text: string; closed: boolean }; html: string }

const cache = new Map<string, string>()
function render(token: Token, links: TokensList["links"]): string {
  const key = Object.keys(links).length ? "" : token.raw
  const known = key && cache.get(key)
  if (known) return known
  const list = Object.assign([token], { links }) as unknown as TokensList
  const html = clean(marked.parser(list))
  if (key) { cache.set(key, html); if (cache.size > 3000) cache.delete(cache.keys().next().value!) }
  return html
}

/** Marks that are still open while an answer is being written are closed, so text does not flicker between plain and bold. */
export function mend(text: string): string {
  const fences = text.match(/^\s*(```|~~~)/gm)?.length ?? 0
  if (fences % 2) return text
  const last = text.slice(text.lastIndexOf("\n\n") + 1), plain = last.replace(/`[^`]*`/g, "")
  let end = ""
  if ((last.match(/`/g)?.length ?? 0) % 2) end = "`"
  else if ((plain.match(/\*\*/g)?.length ?? 0) % 2) end = /\*\*\s*$/.test(plain) ? "" : "**"
  // A link that is only half there shows its words.
  return end ? text.trimEnd() + end : text.replace(/\[([^\]\n]*)\]\([^)\n]*$/, "$1").replace(/(^|\n)\*\*\s*$/, "$1")
}

/** An answer as separate blocks. While it grows, only the last block changes. */
export function toBlocks(text: string, live = false): Block[] {
  const source = live ? mend(text) : text
  let list: TokensList
  try { list = marked.lexer(source) } catch { return [{ raw: source, html: `<p>${escape(source)}</p>` }] }
  return list.filter((t) => t.type !== "space" && t.type !== "def").map((token) => {
    if (token.type === "code" && (token as Tokens.Code).codeBlockStyle !== "indented") {
      const { text: code, lang, raw } = token as Tokens.Code
      return { raw, html: "", code: { text: code, language: (lang ?? "").split(/\s/)[0], closed: /\n\s*(```|~~~)\s*$/.test(raw) } }
    }
    return { raw: token.raw, html: render(token, list.links) }
  })
}

/** The rows of a table as tab-separated text, which spreadsheets understand. */
export const tableText = (table: HTMLTableElement) => [...table.rows].map((r) => [...r.cells].map((c) => c.innerText.replace(/\s+/g, " ").trim()).join("\t")).join("\n")
