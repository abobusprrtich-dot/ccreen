import { type PointerEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react"
import { amount, chartTable, type ChartSpec, readChart, ticks } from "../../shared/chart.ts"
import { notify } from "../app.ts"
import { CopyButton, IconButton } from "./basics.tsx"

export { readChart }
const color = (i: number) => `var(--s${i + 1})`

/** A bar with a rounded end, square where it starts. */
function bar(x: number, y: number, w: number, h: number, side: "up" | "down" | "right" | "left") {
  const r = Math.min(4, w / 2, h / 2)
  if (h < 0.5 || w < 0.5) return `M${x},${y}h${w}v${h}h${-w}z`
  if (side === "up") return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
  if (side === "down") return `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`
  if (side === "right") return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`
  return `M${x + w},${y}H${x + r}Q${x},${y} ${x},${y + r}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w}Z`
}

let ruler: CanvasRenderingContext2D | null = null
const widthOf = (text: string, size = 12.5) => { ruler ??= document.createElement("canvas").getContext("2d")!; ruler.font = `${size}px ${getComputedStyle(document.documentElement).getPropertyValue("--sans") || "sans-serif"}`; return ruler.measureText(text).width }
const fit = (text: string, width: number) => { if (widthOf(text) <= width) return text; let end = text.length; while (end > 1 && widthOf(text.slice(0, end) + "…") > width) end--; return text.slice(0, end) + "…" }

interface Tip { x: number; y: number; title: string; rows: { color: string; name: string; value: string }[] }

export function Chart({ spec, height = 268, plain = false }: { spec: ChartSpec; height?: number; plain?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [table, setTable] = useState(false)
  const [tip, setTip] = useState<Tip | null>(null)
  const title = useId()
  useEffect(() => {
    const el = box.current!
    const watch = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const rows = useMemo(() => chartTable(spec), [spec])
  const legend = spec.type !== "donut" && spec.series.length > 1
  const body = width > 0 && !table ? (spec.type === "donut" ? <Donut spec={spec} width={width} setTip={setTip} /> : spec.type === "scatter" ? <Scatter spec={spec} width={width} height={height} setTip={setTip} /> : spec.type === "bar" ? <Bars spec={spec} width={width} setTip={setTip} /> : <Columns spec={spec} width={width} height={height} setTip={setTip} />) : null
  return (
    <figure className={`chart ${plain ? "plain" : ""}`} aria-labelledby={spec.title ? title : undefined}>
      <header>
        <div><figcaption id={title}>{spec.title}</figcaption>{spec.note && <p>{spec.note}</p>}</div>
        <div className="chart-tools">
          <IconButton icon={table ? "BarChart3" : "Table"} label={table ? "Show as a chart" : "Show as a table"} className="small" size={15} onClick={() => { setTable(!table); setTip(null) }} />
          <CopyButton text={() => rows.map((r) => r.join("\t")).join("\n")} label="Copy the data" className="small" size={15} />
          {!plain && <IconButton icon="Download" label="Save as a picture" className="small" size={15} disabled={table} onClick={() => void savePicture(box.current!.querySelector("svg")!, spec.title)} />}
        </div>
      </header>
      {legend && <ul className="legend">{spec.series.map((s, i) => <li key={i}><i style={{ background: color(i) }} className={["line", "area"].includes(spec.type) ? "stroke" : ""} />{s.name}</li>)}</ul>}
      <div ref={box} className="chart-body" onPointerLeave={() => setTip(null)}>
        {table ? <div className="table-scroll" tabIndex={0}><table><thead><tr>{rows[0].map((c, i) => <th key={i} className={i ? "right" : ""}>{c}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? "right" : ""}>{c}</td>)}</tr>)}</tbody></table></div> : body}
        {tip && !table && <div className="tip" style={{ left: Math.min(Math.max(tip.x, 90), width - 90), top: tip.y }} data-under={tip.y < 70 || undefined}><strong>{tip.title}</strong>{tip.rows.map((r, i) => <div key={i}><i style={{ background: r.color }} /><span>{r.name}</span><b>{r.value}</b></div>)}</div>}
      </div>
    </figure>
  )
}

type Part = { spec: ChartSpec; width: number; setTip: (tip: Tip | null) => void }

function Columns({ spec, width, height, setTip }: Part & { height: number }) {
  const { type, labels, series, unit, reference } = spec, line = type === "line" || type === "area", stacked = type === "stacked"
  const [at, setAt] = useState<number | null>(null)
  const sums = labels.map((_, i) => series.reduce((a, s) => { const v = s.values[i] ?? 0; return v >= 0 ? [a[0] + v, a[1]] : [a[0], a[1] + v] }, [0, 0]))
  const all = stacked ? sums.flat() : series.flatMap((s) => s.values.filter((v) => v !== null))
  if (reference) all.push(reference.value)
  const low = Math.min(...all), high = Math.max(...all), span = high - low
  // Lengths have to start at zero. A line shows change, so it may start near its lowest value.
  const scale = ticks(line && type !== "area" && low > 0 && low > span * 1.5 ? low : Math.min(0, low), Math.max(line ? high : 0, high), 5, all.every((v) => Number.isInteger(v)))
  const bottom = 26 + (spec.xTitle ? 18 : 0), top = spec.yTitle ? 26 : 14
  const left = Math.max(...scale.map((t) => widthOf(amount(t, unit, true)))) + 12
  const ends = line && series.length <= 4 && width > 380
  const endLabels = ends ? series.map((s) => { const v = s.values.findLast((x) => x !== null); return v == null ? "" : amount(v, unit, true) }) : []
  const right = ends ? Math.max(...endLabels.map((t) => widthOf(t))) + 16 : 8
  const w = Math.max(40, width - left - right), h = height - top - bottom
  const y = (v: number) => top + h - ((v - scale[0]) / (scale.at(-1)! - scale[0])) * h
  const slot = line ? w / Math.max(1, labels.length - 1) : w / labels.length
  const x = (i: number) => (line ? left + (labels.length === 1 ? w / 2 : i * slot) : left + (i + 0.5) * slot)
  const every = Math.max(1, Math.ceil((Math.max(...labels.map((l) => Math.min(110, widthOf(l)))) + 14) / slot)), room = Math.min(150, slot * every - 8)
  const thick = Math.max(2, Math.min(24, (slot * 0.72) / (stacked ? 1 : series.length) - 2)), zero = y(Math.min(Math.max(0, scale[0]), scale.at(-1)!))
  const values = !line && !stacked && series.length === 1 && labels.length <= 14 && series[0].values.every((v) => v === null || widthOf(amount(v, unit, true)) < slot - 2)
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left - left
    const i = Math.min(labels.length - 1, Math.max(0, line ? Math.round(px / slot) : Math.floor(px / slot)))
    setAt(i)
    const shown = series.map((s, n) => ({ color: color(n), name: s.name, value: s.values[i] })).filter((r) => r.value !== null)
    const peak = stacked ? sums[i][0] : Math.max(...shown.map((r) => r.value!), scale[0])
    setTip({ x: x(i), y: y(peak) - 10, title: labels[i], rows: [...shown.map((r) => ({ ...r, value: amount(r.value!, unit) })), ...(stacked && series.length > 1 ? [{ color: "transparent", name: "Total", value: amount(sums[i][0] + sums[i][1], unit) }] : []), ...(reference ? [{ color: "var(--muted)", name: reference.label, value: amount(reference.value, unit) }] : [])] })
  }
  // The name of the dashed line goes where no bar is in the way.
  const over = (i: number) => Math.max(...series.map((s) => s.values[i] ?? 0), stacked ? sums[i][0] : 0) > (reference?.value ?? 0)
  const atEnd = !over(labels.length - 1) || over(0)
  // Labels at the ends of lines are left out where they would sit on top of each other.
  const taken: number[] = []
  return (
    <svg width={width} height={height} role="img" aria-label={`${spec.title}. ${labels.length} values.`} onPointerMove={point} onPointerLeave={() => setAt(null)}>
      {scale.map((t) => <g key={t}><line x1={left} x2={left + w} y1={y(t)} y2={y(t)} className={t === 0 ? "axis" : "grid"} /><text x={left - 8} y={y(t) + 4} textAnchor="end">{amount(t, unit, true)}</text></g>)}
      {spec.yTitle && <text x={0} y={12}>{spec.yTitle}</text>}
      {spec.xTitle && <text x={left + w / 2} y={height - 4} textAnchor="middle">{spec.xTitle}</text>}
      {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={top + h + 19} textAnchor={line && i === 0 && labels.length > 1 && widthOf(l) / 2 > left ? "start" : line && i === labels.length - 1 && labels.length > 1 ? "end" : "middle"}>{fit(l, room)}</text>)}
      {at !== null && (line ? <line x1={x(at)} x2={x(at)} y1={top} y2={top + h} className="cross" /> : <rect x={left + at * slot} y={top} width={slot} height={h} className="band" />)}
      {!line && !stacked && series.map((s, n) => s.values.map((v, i) => {
        if (v === null) return null
        const bx = x(i) - (series.length * (thick + 2) - 2) / 2 + n * (thick + 2), by = Math.min(y(v), zero)
        return <g key={`${n}-${i}`}><path d={bar(bx, by, thick, Math.abs(y(v) - zero), v >= 0 ? "up" : "down")} fill={color(n)} />{values && <text x={bx + thick / 2} y={v >= 0 ? by - 6 : y(v) + 15} textAnchor="middle" className="value">{amount(v, unit, true)}</text>}</g>
      }))}
      {stacked && labels.map((_, i) => {
        let up = 0, down = 0
        const last = { up: series.findLastIndex((s) => (s.values[i] ?? 0) > 0), down: series.findLastIndex((s) => (s.values[i] ?? 0) < 0) }
        return series.map((s, n) => {
          const v = s.values[i] ?? 0
          if (!v) return null
          const from = v > 0 ? up : down
          v > 0 ? (up += v) : (down += v)
          const a = Math.min(y(from), y(from + v)), size = Math.max(0.5, Math.abs(y(from + v) - y(from)) - (n === (v > 0 ? last.up : last.down) ? 0 : 2)), end = n === (v > 0 ? last.up : last.down)
          return <path key={`${n}-${i}`} d={end ? bar(x(i) - thick / 2, a, thick, size, v > 0 ? "up" : "down") : `M${x(i) - thick / 2},${v > 0 ? a + 2 : a}h${thick}v${size}h${-thick}z`} fill={color(n)} />
        })
      })}
      {line && series.map((s, n) => {
        const runs: number[][] = [[]]
        s.values.forEach((v, i) => (v === null ? runs.push([]) : runs.at(-1)!.push(i)))
        return runs.filter((r) => r.length).map((r, k) => {
          const d = r.map((i, j) => `${j ? "L" : "M"}${x(i).toFixed(1)},${y(s.values[i]!).toFixed(1)}`).join("")
          return <g key={`${n}-${k}`}>{type === "area" && <path d={`${d}L${x(r.at(-1)!)},${zero}L${x(r[0])},${zero}Z`} fill={color(n)} opacity={0.12} />}<path d={d} fill="none" stroke={color(n)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />{r.length === 1 && <circle cx={x(r[0])} cy={y(s.values[r[0]]!)} r={4} fill={color(n)} />}</g>
        })
      })}
      {reference && <g><line x1={left} x2={left + w} y1={y(reference.value)} y2={y(reference.value)} className="reference" /><text x={atEnd ? left + w : left + 4} y={y(reference.value) - 6} textAnchor={atEnd ? "end" : "start"} className="halo">{reference.label} {amount(reference.value, unit, true)}</text></g>}
      {ends && series.map((s, n) => {
        const i = s.values.findLastIndex((v) => v !== null)
        if (i < 0) return null
        const cy = y(s.values[i]!), free = taken.every((t) => Math.abs(t - cy) > 15)
        if (free) taken.push(cy)
        return <g key={n}><circle cx={x(i)} cy={cy} r={4} fill={color(n)} className="ring" />{free && <text x={x(i) + 10} y={cy + 4} className="value">{endLabels[n]}</text>}</g>
      })}
      {line && at !== null && series.map((s, n) => s.values[at] !== null && <circle key={n} cx={x(at)} cy={y(s.values[at]!)} r={4.5} fill={color(n)} className="ring" />)}
    </svg>
  )
}

function Bars({ spec, width, setTip }: Part) {
  const { labels, series, unit, reference } = spec
  const all = series.flatMap((s) => s.values.filter((v) => v !== null)), high = Math.max(0, ...all, reference?.value ?? 0), low = Math.min(0, ...all)
  const thick = series.length > 2 ? 10 : series.length > 1 ? 13 : 18, slot = series.length * (thick + 2) + 14, height = labels.length * slot + (reference ? 22 : 6)
  const left = Math.min(width * 0.36, Math.max(...labels.map((l) => widthOf(l, 13))) + 14), right = Math.max(...all.map((v) => widthOf(amount(v, unit, true)))) + 14
  const w = Math.max(30, width - left - right), x = (v: number) => left + ((v - low) / (high - low || 1)) * w
  return (
    <svg width={width} height={height} role="img" aria-label={`${spec.title}. ${labels.length} values.`}>
      {labels.map((l, i) => (
        <g key={i} onPointerEnter={() => setTip({ x: x(Math.max(...series.map((s) => s.values[i] ?? 0))) / 2 + left / 2, y: i * slot, title: l, rows: series.map((s, n) => ({ color: color(n), name: s.name, value: s.values[i] === null ? "–" : amount(s.values[i]!, unit) })) })}>
          <rect x={0} y={i * slot} width={width} height={slot} className="hit" />
          <text x={left - 10} y={i * slot + slot / 2 + 1} textAnchor="end" className="name">{fit(l, left - 14)}</text>
          {series.map((s, n) => { const v = s.values[i]; if (v === null) return null; const by = i * slot + 6 + n * (thick + 2); return <g key={n}><path d={bar(Math.min(x(0), x(v)), by, Math.abs(x(v) - x(0)), thick, v >= 0 ? "right" : "left")} fill={color(n)} /><text x={Math.max(x(v), x(0)) + 7} y={by + thick / 2 + 4.5} className="value">{amount(v, unit, true)}</text></g> })}
        </g>
      ))}
      <line x1={x(0)} x2={x(0)} y1={0} y2={labels.length * slot} className="axis" />
      {reference && <g><line x1={x(reference.value)} x2={x(reference.value)} y1={0} y2={labels.length * slot + 4} className="reference" /><text x={Math.min(x(reference.value), width - 60)} y={height - 3} textAnchor="middle">{reference.label} {amount(reference.value, unit, true)}</text></g>}
    </svg>
  )
}

function Scatter({ spec, width, height, setTip }: Part & { height: number }) {
  const points = spec.series.flatMap((s, n) => s.points.map((p) => ({ ...p, n, name: s.name })))
  const xs = ticks(Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x)), Math.max(3, Math.round(width / 120))), ys = ticks(Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.y)))
  const top = spec.yTitle ? 26 : 12, bottom = 26 + (spec.xTitle ? 18 : 0), left = Math.max(...ys.map((t) => widthOf(amount(t, "", true)))) + 12, w = width - left - 14, h = height - top - bottom
  const x = (v: number) => left + ((v - xs[0]) / (xs.at(-1)! - xs[0])) * w, y = (v: number) => top + h - ((v - ys[0]) / (ys.at(-1)! - ys[0])) * h
  const [near, setNear] = useState<number | null>(null)
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top
    let best = -1, distance = 28
    points.forEach((p, i) => { const d = Math.hypot(x(p.x) - px, y(p.y) - py); if (d < distance) { best = i; distance = d } })
    if (best < 0) { setNear(null); return setTip(null) }
    const p = points[best]
    setNear(best)
    setTip({ x: x(p.x), y: y(p.y) - 10, title: p.label ?? p.name, rows: [{ color: "transparent", name: spec.xTitle || "x", value: amount(p.x) }, { color: color(p.n), name: spec.yTitle || "y", value: amount(p.y, spec.unit) }] })
  }
  return (
    <svg width={width} height={height} role="img" aria-label={`${spec.title}. ${points.length} points.`} onPointerMove={point} onPointerLeave={() => setNear(null)}>
      {ys.map((t) => <g key={t}><line x1={left} x2={left + w} y1={y(t)} y2={y(t)} className="grid" /><text x={left - 8} y={y(t) + 4} textAnchor="end">{amount(t, "", true)}</text></g>)}
      {xs.map((t) => <text key={t} x={x(t)} y={top + h + 19} textAnchor="middle">{amount(t, "", true)}</text>)}
      {spec.yTitle && <text x={0} y={12}>{spec.yTitle}</text>}{spec.xTitle && <text x={left + w / 2} y={height - 4} textAnchor="middle">{spec.xTitle}</text>}
      {points.map((p, i) => <circle key={i} cx={x(p.x)} cy={y(p.y)} r={i === near ? 6 : 4.5} fill={color(p.n)} className="ring" />)}
    </svg>
  )
}

function Donut({ spec, width, setTip }: Part) {
  const values = spec.series[0].values.map((v) => Math.max(0, v ?? 0)), total = values.reduce((a, b) => a + b, 0)
  // Past seven shares the smallest ones are told together.
  const order = values.map((v, i) => ({ v, name: spec.labels[i] })).sort((a, b) => b.v - a.v), head = order.length > 7 ? [...order.slice(0, 6), { v: order.slice(6).reduce((a, b) => a + b.v, 0), name: "Other" }] : order
  const size = Math.min(210, width), r = size / 2, hole = r * 0.64
  let turn = 0
  const at = (a: number, d: number) => `${(r + Math.sin(a) * d).toFixed(2)},${(r - Math.cos(a) * d).toFixed(2)}`
  if (!total) return <p className="empty">There is nothing to divide.</p>
  return (
    <div className="donut">
      <svg width={size} height={size} role="img" aria-label={spec.title}>
        {head.map((part, i) => {
          const from = turn, share = part.v / total, to = (turn += share * Math.PI * 2), gap = head.length > 1 ? Math.min(0.012, (to - from) / 4) : 0
          const d = share > 0.9999 ? `M${r},0A${r},${r} 0 1 1 ${r - 0.01},0M${r},${r - hole}A${hole},${hole} 0 1 0 ${r - 0.01},${r - hole}` : `M${at(from + gap, r)}A${r},${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to - gap, r)}L${at(to - gap * (r / hole), hole)}A${hole},${hole} 0 ${to - from > Math.PI ? 1 : 0} 0 ${at(from + gap * (r / hole), hole)}Z`
          return <path key={i} d={d} fill={color(i)} onPointerEnter={() => setTip({ x: r + Math.sin((from + to) / 2) * r * 0.8, y: r - Math.cos((from + to) / 2) * r * 0.8, title: part.name, rows: [{ color: color(i), name: `${(share * 100).toFixed(1)}%`, value: amount(part.v, spec.unit) }] })} />
        })}
        <text x={r} y={r + 1} textAnchor="middle" className="total">{amount(total, spec.unit, true)}</text><text x={r} y={r + 19} textAnchor="middle">Total</text>
      </svg>
      <ul>{head.map((part, i) => <li key={i}><i style={{ background: color(i) }} /><span>{part.name}</span><b>{((part.v / total) * 100).toFixed(part.v / total < 0.1 ? 1 : 0)}%</b><em>{amount(part.v, spec.unit, true)}</em></li>)}</ul>
    </div>
  )
}

/** The chart as a PNG at twice its size, with the colors of the current theme. */
async function savePicture(svg: SVGSVGElement, title: string) {
  const copy = svg.cloneNode(true) as SVGSVGElement, from = svg.querySelectorAll("*"), to = copy.querySelectorAll("*")
  from.forEach((el, i) => { const css = getComputedStyle(el); to[i].setAttribute("style", ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "font", "paint-order"].map((p) => `${p}:${css.getPropertyValue(p)}`).join(";")) })
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg")
  const { width, height } = svg.getBoundingClientRect(), image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
  try {
    await image.decode()
    const canvas = document.createElement("canvas"), pad = 20
    canvas.width = (width + pad * 2) * 2; canvas.height = (height + pad * 2 + 26) * 2
    const g = canvas.getContext("2d")!, css = getComputedStyle(document.documentElement)
    g.scale(2, 2)
    g.fillStyle = css.getPropertyValue("--page"); g.fillRect(0, 0, canvas.width, canvas.height)
    g.fillStyle = css.getPropertyValue("--ink"); g.font = `600 15px ${css.getPropertyValue("--sans")}`; g.fillText(title, pad, pad + 10)
    g.drawImage(image, pad, pad + 26, width, height)
    const link = document.createElement("a")
    link.href = canvas.toDataURL("image/png"); link.download = `${title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "chart"}.png`
    link.click()
  } catch { notify("The picture could not be saved.") }
}
export const ChartFrame = ({ children }: { children: ReactNode }) => <div className="chart-frame">{children}</div>
