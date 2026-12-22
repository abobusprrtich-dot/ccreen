import { modelName } from "./text.ts"
import type { Json } from "./types.ts"

/** "needed": the plan does not include the model. "maybe": it depends on the seat, and the CLI does not say. */
export type Credits = "" | "needed" | "maybe"
export interface ModelRow { value: string; id: string; name: string; standard: boolean; credits: Credits; efforts: string[] }

const family = (id: string) => id.match(/^claude-([a-z]+)/)?.[1] ?? id

/** Max and Ultra have a limit of their own for Fable. On Pro it is paid with usage credits, and Claude Code does not ask before it bills them here. */
export function creditsFor(id: string, plan = ""): Credits {
  if (family(id) !== "fable") return ""
  return /\bpro\b/i.test(plan) ? "needed" : /\b(team|enterprise)\b/i.test(plan) ? "maybe" : ""
}

/**
 * What the model menu shows. The CLI names a default and a flat list.
 * The newest model of each family and the default come first, older ones go under "More models".
 * A model that needs credits appears only when the account has them turned on.
 */
export function modelMenu(models: Json[], plan = "", creditsOn = false): { main: ModelRow[]; more: ModelRow[] } {
  const standard = models.find((m) => m.value === "default"), id = (m: Json): string => m.resolvedModel ?? m.value
  const rows: (ModelRow & { old: boolean })[] = []
  for (const m of [...models.filter((m) => m !== standard), ...(standard ? [standard] : [])]) {
    if (rows.some((r) => r.id === id(m))) continue
    const isStandard = standard !== undefined && id(m) === id(standard)
    // Choosing the default follows Claude Code when it changes its default later.
    rows.push({ value: isStandard ? "default" : m.value, id: id(m), name: m === standard || !m.displayName ? modelName(id(m)) : m.displayName, standard: isStandard, credits: creditsFor(id(m), plan), efforts: m.supportedEffortLevels ?? [], old: m.overflow === true })
  }
  const seen = new Set<string>(), main: ModelRow[] = [], more: ModelRow[] = []
  for (const { old, ...row } of rows) {
    if (row.credits === "needed" && !creditsOn) continue
    const newest = !old && !seen.has(family(row.id))
    if (newest) seen.add(family(row.id))
    ;(newest || row.standard ? main : more).push(row)
  }
  return { main, more }
}
