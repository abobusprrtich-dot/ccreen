import type { Json } from "./types.ts"

export interface Rule { toolName: string; ruleContent?: string }

/** "Bash(npm test *)" and back. */
export const ruleText = (r: Rule) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)
export function parseRule(text: string): Rule | null {
  const m = text.trim().match(/^([A-Za-z_][\w-]*|mcp__[\w.*-]+)(?:\(([\s\S]+)\))?$/)
  return m ? { toolName: m[1], ...(m[2]?.trim() ? { ruleContent: m[2].trim() } : {}) } : null
}

/** What could be allowed from now on. The CLI usually proposes something. Without a proposal, start from exactly this request. */
export function proposedRule(body: Json): Rule {
  const offered = (body.permission_suggestions ?? []).find((s: Json) => s.type === "addRules" && s.behavior !== "deny" && s.rules?.length)
  if (offered) return offered.rules[0]
  const { tool_name: toolName, input } = body
  if (toolName === "Bash" || toolName === "PowerShell") return { toolName, ruleContent: String(input?.command ?? "").trim() || undefined }
  if (toolName === "WebFetch") try { return { toolName, ruleContent: `domain:${new URL(input.url).hostname}` } } catch { return { toolName } }
  return { toolName }
}

export const destinations = [
  { id: "session", name: "This session", note: "Until you close it" },
  { id: "localSettings", name: "This folder, only for me", note: ".claude/settings.local.json" },
  { id: "projectSettings", name: "This folder, for everyone", note: ".claude/settings.json" },
  { id: "userSettings", name: "All my folders", note: "~/.claude/settings.json" },
] as const
export type Destination = (typeof destinations)[number]["id"]
