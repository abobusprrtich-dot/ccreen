import assert from "node:assert/strict"
import test from "node:test"
import { parseRule, proposedRule, ruleText } from "../../src/shared/rules.ts"

test("rules survive being written and read", () => {
  for (const text of ["Bash(npm test *)", "Read", "mcp__github__create_issue", "WebFetch(domain:example.com)", "Bash(echo (x))"]) assert.equal(ruleText(parseRule(text)!), text)
  assert.deepEqual([parseRule(""), parseRule("two words"), parseRule("Bash(")], [null, null, null])
})
test("a proposal from the CLI wins, and otherwise the rule covers only this request", () => {
  assert.equal(ruleText(proposedRule({ tool_name: "Bash", input: { command: "npm test" }, permission_suggestions: [{ type: "addRules", behavior: "allow", rules: [{ toolName: "Bash", ruleContent: "npm test *" }] }] })), "Bash(npm test *)")
  assert.equal(ruleText(proposedRule({ tool_name: "Bash", input: { command: "ls -la" } })), "Bash(ls -la)")
  assert.equal(ruleText(proposedRule({ tool_name: "WebFetch", input: { url: "https://example.com/a" } })), "WebFetch(domain:example.com)")
  assert.equal(ruleText(proposedRule({ tool_name: "Edit", input: {} })), "Edit")
})
