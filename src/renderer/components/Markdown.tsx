import { memo, type MouseEvent, useEffect, useRef, useState } from "react"
import { call } from "../bridge.ts"
import { attempt, type Chat, isDark, openTarget, useApp } from "../app.ts"
import { type Block, codeBlock, tableText, toBlocks } from "../markdown.ts"
import { Chart, readChart } from "./Chart.tsx"
import { Drawing } from "./Drawing.tsx"
import { IconButton } from "./basics.tsx"

async function formulas(root: HTMLElement) {
  const places = root.querySelectorAll<HTMLElement>(".formula:not([data-done])")
  if (!places.length) return
  const { default: katex } = await import("katex")
  for (const el of places) {
    el.dataset.done = "1"
    try { katex.render(el.dataset.tex!, el, { displayMode: el.classList.contains("block"), throwOnError: true, trust: false, strict: false }) } catch { el.classList.add("plain") }
  }
}

/** Local pictures are read from disk. Pictures on the web are not loaded, because a link in an answer should not tell anyone that you read it. */
async function pictures(root: HTMLElement, chat: Chat) {
  for (const el of root.querySelectorAll<HTMLElement>(".picture:not([data-done])")) {
    el.dataset.done = "1"
    const target = el.dataset.image!
    if (/^data:image\/(png|jpeg|gif|webp);base64,/.test(target)) { const img = new Image(); img.src = target; img.alt = el.textContent ?? ""; el.replaceChildren(img); continue }
    if (/^https?:/i.test(target)) { el.classList.add("away"); el.title = target; continue }
    const file = await call("files:resolve", chat.cwd, target).catch(() => null)
    if (!file?.inside || file.folder) continue
    const image = await call("files:image", file.path).catch(() => null)
    if (!image) continue
    const img = new Image()
    img.alt = el.textContent ?? ""
    img.src = `data:${image.media};base64,${image.data}`
    el.replaceChildren(img)
  }
}

const Html = memo(function Html({ html, chat }: { html: string; chat: Chat }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (html.includes("formula")) void formulas(box.current!); if (html.includes("picture")) void pictures(box.current!, chat) }, [html, chat])
  return <div ref={box} className="md" dangerouslySetInnerHTML={{ __html: html }} />
})

const Code = memo(function Code({ text, language }: { text: string; language: string }) {
  return <div className="md" dangerouslySetInnerHTML={{ __html: codeBlock(text, language) }} />
})

/** A mermaid diagram, with its source one click away. */
function Diagram({ text }: { text: string }) {
  const [svg, setSvg] = useState<string | null>(null)
  const [source, setSource] = useState(false)
  const dark = (useApp(), isDark())
  useEffect(() => {
    let current = true
    void (async () => {
      const { default: mermaid } = await import("mermaid")
      const css = getComputedStyle(document.documentElement), color = (name: string) => css.getPropertyValue(name).trim()
      mermaid.initialize({
        startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, theme: "base", fontFamily: css.getPropertyValue("--sans"), htmlLabels: false,
        themeVariables: { darkMode: dark, background: color("--page"), primaryColor: color("--raised"), primaryTextColor: color("--ink"), primaryBorderColor: color("--muted"), lineColor: color("--muted"), secondaryColor: color("--sunken"), tertiaryColor: color("--sunken"), noteBkgColor: color("--sunken"), noteTextColor: color("--ink"), textColor: color("--ink"), fontSize: "14px", pie1: "#338ced", pie2: "#e76624", pie3: "#00a888", pie4: "#d28e05", pie5: "#e24d8b", pie6: "#0aac23", pie7: "#9887ef", pie8: "#eb6263" },
      } as Parameters<typeof mermaid.initialize>[0])
      try { const drawn = await mermaid.render(`d${crypto.randomUUID()}`, text); if (current) setSvg(drawn.svg) } catch { if (current) setSvg("") }
    })()
    return () => { current = false }
  }, [text, dark])
  if (svg === "" || source) return <div className="figure-box">{source && <IconButton icon="Image" label="Show the diagram" className="small corner" size={15} onClick={() => setSource(false)} />}<Code text={text} language="mermaid" /></div>
  return <figure className="diagram">{svg === null ? <div className="drawing-wait">Drawing…</div> : <div dangerouslySetInnerHTML={{ __html: svg }} />}<IconButton icon="Code" label="Show the source" className="small corner" size={15} onClick={() => setSource(true)} /></figure>
}

function Fence({ code }: { code: NonNullable<Block["code"]> }) {
  const { text, language, closed } = code
  if (closed && language === "mermaid") return <Diagram text={text} />
  if (closed && language === "chart") { const spec = readChart(text); if (spec) return <Chart spec={spec} /> }
  if (closed && language === "svg" && /^\s*<svg[\s\S]*<\/svg>\s*$/.test(text)) return <Drawing title="Drawing" html={text} source={text} />
  return <Code text={text} language={language} />
}

export const Markdown = memo(function Markdown({ text, live = false, chat }: { text: string; live?: boolean; chat: Chat }) {
  const click = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    const link = target.closest<HTMLElement>("[data-target]")
    if (link) { e.preventDefault(); void attempt(() => openTarget(chat, link.dataset.target!)); return }
    const picture = target.closest<HTMLElement>(".picture")
    if (picture) return void attempt(() => openTarget(chat, picture.dataset.image!))
    const copy = target.closest<HTMLElement>("[data-copy]")
    if (!copy) return
    const box = copy.closest(".code, .table")!
    void navigator.clipboard.writeText(copy.dataset.copy === "code" ? box.querySelector("code")!.textContent! : tableText(box.querySelector("table")!))
    copy.classList.add("copied")
    setTimeout(() => copy.classList.remove("copied"), 1400)
  }
  return <div className={`reading ${live ? "live" : ""}`} onClick={click}>{toBlocks(text, live).map((b, i) => (b.code ? <Fence key={i} code={b.code} /> : <Html key={i} html={b.html} chat={chat} />))}</div>
})
