import { memo, useMemo, useState } from "react"
import { highlight } from "../markdown.ts"

interface Row { kind: "same" | "add" | "drop" | "gap"; text: string; before: number | null; after: number | null }

/** Line numbers come from the "@@" headers. Changes shown before they happen have none, so they are counted from one. */
export function readRows(rows: string[]): Row[] {
  let before = 1, after = 1
  return rows.map((row): Row => {
    const head = row.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
    if (head) { before = Number(head[1]); after = Number(head[2]); return { kind: "gap", text: row.replace(/^@@[^@]*@@ ?/, ""), before: null, after: null } }
    const text = row.slice(1)
    if (row[0] === "+") return { kind: "add", text, before: null, after: after++ }
    if (row[0] === "-") return { kind: "drop", text, before: before++, after: null }
    if (row[0] === " " || row === "") return { kind: "same", text, before: before++, after: after++ }
    return { kind: "gap", text: row, before: null, after: null }
  })
}

export const Diff = memo(function Diff({ rows, path, limit = 600 }: { rows: string[]; path: string; limit?: number }) {
  const [all, setAll] = useState(false)
  const read = useMemo(() => readRows(rows), [rows]), language = path.split(".").pop() ?? ""
  const shown = all ? read : read.slice(0, limit)
  const firstGap = shown.findIndex((r) => r.kind === "gap")
  return (
    <div className="diff" role="table" aria-label={`Changes in ${path}`}>
      <div className="diff-rows">
        {shown.map((r, i) => r.kind === "gap" ? (i === firstGap && i === 0 && !r.text ? null : <div key={i} className="gap" role="row"><span role="cell">{r.text || "⋯"}</span></div>) : (
          <div key={i} className={r.kind} role="row">
            <span className="n" role="cell">{r.after ?? r.before}</span><span className="sign" role="cell" aria-label={r.kind === "add" ? "added" : r.kind === "drop" ? "removed" : undefined}>{r.kind === "add" ? "+" : r.kind === "drop" ? "−" : ""}</span>
            <code role="cell" dangerouslySetInnerHTML={{ __html: highlight(r.text, language) || " " }} />
          </div>
        ))}
      </div>
      {!all && read.length > limit && <button type="button" className="quiet" onClick={() => setAll(true)}>Show {(read.length - limit).toLocaleString("en-US")} more lines</button>}
    </div>
  )
})
