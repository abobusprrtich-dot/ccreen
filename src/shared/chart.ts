import type { Json } from "./types.ts"

export type ChartType = "column" | "bar" | "stacked" | "line" | "area" | "scatter" | "donut"
export interface Series { name: string; values: (number | null)[]; points: { x: number; y: number; label?: string }[] }
export interface ChartSpec { title: string; note: string; type: ChartType; labels: string[]; series: Series[]; unit: string; xTitle: string; yTitle: string; reference?: { label: string; value: number } }

const types: ChartType[] = ["column", "bar", "stacked", "line", "area", "scatter", "donut"]
const number = (v: Json) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null)

/** Reads a chart from a tool call or a code block. Returns null when there is nothing sensible to draw. */
export function readChart(source: Json): ChartSpec | null {
  let data = source
  if (typeof source === "string") try { data = JSON.parse(source) } catch { return null }
  if (!data || typeof data !== "object" || !Array.isArray(data.series)) return null
  const type: ChartType = types.includes(data.type) ? data.type : "column"
  const labels: string[] = Array.isArray(data.labels) ? data.labels.map(String) : []
  const series: Series[] = data.series.slice(0, 8).map((s: Json, i: number) => ({
    name: String(s?.name ?? `Series ${i + 1}`),
    values: Array.isArray(s?.values) ? s.values.map(number) : [],
    points: Array.isArray(s?.points) ? s.points.map((p: Json) => ({ x: number(p?.x ?? p?.[0]), y: number(p?.y ?? p?.[1]), label: p?.label && String(p.label) })).filter((p: Json) => p.x !== null && p.y !== null) : [],
  }))
  if (type === "scatter") { if (!series.some((s) => s.points.length)) return null }
  else {
    if (!labels.length || !series.length) return null
    for (const s of series) s.values = labels.map((_, i) => s.values[i] ?? null)
    if (!series.some((s) => s.values.some((v) => v !== null))) return null
  }
  const reference = number(data.reference?.value)
  return {
    title: String(data.title ?? ""), note: String(data.note ?? ""), type, labels, series: type === "donut" ? series.slice(0, 1) : series, unit: String(data.unit ?? ""), xTitle: String(data.x_title ?? ""), yTitle: String(data.y_title ?? ""),
    ...(reference === null ? {} : { reference: { label: String(data.reference.label ?? ""), value: reference } }),
  }
}

/** Round axis values that cover the data. */
export function ticks(low: number, high: number, wanted = 5, whole = false): number[] {
  if (low === high) { if (low === 0) high = 1; else if (low > 0) low = 0; else high = 0 }
  const rough = (high - low) / Math.max(1, wanted - 1), power = 10 ** Math.floor(Math.log10(rough)), unit = rough / power
  const step = (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power
  // Nobody sends half a message: counts get whole steps.
  if (whole && step < 1) return ticks(low, high, Math.max(2, Math.ceil(high) - Math.floor(low) + 1))
  const list: number[] = []
  for (let at = Math.floor(low / step + 1e-9) * step; ; at += step) { list.push(Number(at.toPrecision(12))); if (at >= high - step * 1e-9 || list.length > 30) break }
  return list
}

/** "$1,200", "35%" or "12 ms". Axis labels of large numbers are short. */
export function amount(value: number, unit = "", short = false): string {
  const size = Math.abs(value)
  const text = short && size >= 10000
    ? size >= 1e9 ? `${+(value / 1e9).toFixed(1)}B` : size >= 1e6 ? `${+(value / 1e6).toFixed(1)}M` : `${+(value / 1e3).toFixed(1)}K`
    : value.toLocaleString("en-US", { maximumFractionDigits: size >= 100 ? 1 : size >= 1 ? 2 : 4 })
  if (/^[$€£¥₽₸]$/.test(unit)) return value < 0 ? `−${unit}${text.replace("-", "")}` : unit + text
  return unit === "" ? text : unit === "%" || unit === "°" ? text + unit : `${text} ${unit}`
}

export const chartTable = (spec: ChartSpec): string[][] =>
  spec.type === "scatter"
    ? [["Series", spec.xTitle || "x", spec.yTitle || "y"], ...spec.series.flatMap((s) => s.points.map((p) => [p.label ? `${s.name}: ${p.label}` : s.name, String(p.x), String(p.y)]))]
    : [["", ...spec.series.map((s) => s.name)], ...spec.labels.map((label, i) => [label, ...spec.series.map((s) => (s.values[i] === null ? "" : amount(s.values[i]!, spec.unit)))])]
