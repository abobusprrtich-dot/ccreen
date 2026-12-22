import { useEffect, useRef, useState } from "react"
import { isDark, useApp } from "../app.ts"
import { call } from "../bridge.ts"
import { codeBlock } from "../markdown.ts"
import { CopyButton, IconButton } from "./basics.tsx"

const roles = ["ink", "soft", "muted", "page", "surface", "raised", "line", "accent", "good", "bad", "warn", "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]

/** Puts a fragment into a page of its own that knows the colors of the app and tells how tall it is. */
function document_(html: string, dark: boolean) {
  const css = getComputedStyle(document.documentElement), colors = roles.map((r) => `--${r}:${css.getPropertyValue(`--${r}`).trim()}`).join(";")
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>:root{color-scheme:${dark ? "dark" : "light"};${colors};--sans:system-ui,"Segoe UI",sans-serif}
*{box-sizing:border-box}html{background:transparent}body{margin:0;padding:2px;color:var(--ink);font:14.5px/1.5 var(--sans);overflow-wrap:break-word}svg,img,canvas{max-width:100%;height:auto}
button,input,select,textarea{font:inherit;color:inherit;background:var(--raised);border:1px solid var(--line);border-radius:8px;padding:5px 11px;accent-color:var(--accent)}button{cursor:pointer}input[type=range]{padding:0}table{border-collapse:collapse}th,td{padding:6px 12px 6px 0;border-bottom:1px solid var(--line);text-align:left}a{color:var(--accent)}</style></head><body>${html}
<script>addEventListener("click",e=>{if(e.target.closest&&e.target.closest("a[href]"))e.preventDefault()},true);const tell=()=>parent.postMessage({height:Math.ceil(document.body.getBoundingClientRect().height)},"*");new ResizeObserver(tell).observe(document.body);addEventListener("load",tell);tell()</script></body></html>`
}

/** Something that Claude drew. It runs in a closed-off frame without access to the network, the app or your files. */
export function Drawing({ title, html, source }: { title: string; html: string; source: string }) {
  useApp()
  const dark = isDark(), frame = useRef<HTMLIFrameElement>(null)
  const [address, setAddress] = useState("")
  const [height, setHeight] = useState(120)
  const [code, setCode] = useState(false)
  useEffect(() => { let current = true; void call("visual:put", document_(html, dark)).then((url) => { if (current) setAddress(url) }); return () => { current = false } }, [html, dark])
  useEffect(() => {
    const hear = (e: MessageEvent) => { if (e.source === frame.current?.contentWindow && typeof e.data?.height === "number") setHeight(Math.min(1400, Math.max(24, e.data.height))) }
    addEventListener("message", hear)
    return () => removeEventListener("message", hear)
  }, [])
  return (
    <figure className="drawing">
      {title && <header><figcaption>{title}</figcaption><div className="chart-tools"><IconButton icon={code ? "Image" : "Code"} label={code ? "Show the drawing" : "Show the source"} className="small" size={15} onClick={() => setCode(!code)} /><CopyButton text={() => source} label="Copy the source" className="small" size={15} /></div></header>}
      {code ? <div className="md" dangerouslySetInnerHTML={{ __html: codeBlock(source, "html") }} /> : address && <iframe ref={frame} src={address} title={title || "Drawing"} sandbox="allow-scripts" style={{ height }} />}
    </figure>
  )
}
