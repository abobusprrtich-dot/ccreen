import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { changeRule, personalFolders, readRules } from "../../src/main/files.ts"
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

test("personal rules are kept where the CLI of each system keeps them", () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "ccreen-rules-")), at = (...parts: string[]) => path.join(top, ...parts)
  try {
    for (const folder of ["repo/.git/worktrees/tree", "repo/packages/app", "tree/packages", "module", "plain"]) fs.mkdirSync(at(folder), { recursive: true })
    fs.writeFileSync(at("tree/.git"), `gitdir: ${at("repo/.git/worktrees/tree")}\n`)
    fs.writeFileSync(at("repo/.git/worktrees/tree/commondir"), "../..\n")
    fs.writeFileSync(at("module/.git"), "gitdir: ../repo/.git/modules/module\n")
    assert.deepEqual(personalFolders(at("repo/packages/app"), true), [at("repo/packages/app")])
    assert.deepEqual(personalFolders(at("repo/packages/app"), false), [at("repo"), at("repo/packages/app")])
    assert.deepEqual(personalFolders(at("repo"), false), [at("repo")])
    assert.deepEqual(personalFolders(at("tree/packages"), false), [at("repo"), at("tree/packages")], "a worktree shares the rules of its repository")
    assert.deepEqual(personalFolders(at("module"), false), [at("module")], "a submodule is a repository of its own")
  } finally { fs.rmSync(top, { recursive: true }) }
})
test("changing one rule leaves the rest of the settings alone", () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "ccreen-rules-")), file = path.join(top, ".claude/settings.json")
  try {
    fs.mkdirSync(path.dirname(file))
    fs.writeFileSync(file, JSON.stringify({ model: "opus", permissions: { allow: ["Read"], defaultMode: "plan" } }))
    changeRule(top, "project", "deny", "Bash(rm *)", true)
    changeRule(top, "project", "allow", "Read", false)
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { model: "opus", permissions: { defaultMode: "plan", deny: ["Bash(rm *)"] } })
    assert.deepEqual(readRules(top).project, { allow: [], ask: [], deny: ["Bash(rm *)"] })
    fs.writeFileSync(file, "{ broken")
    assert.throws(() => changeRule(top, "project", "allow", "Read", true), /not valid JSON/)
    assert.equal(fs.readFileSync(file, "utf8"), "{ broken")
  } finally { fs.rmSync(top, { recursive: true }) }
})
