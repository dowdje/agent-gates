#!/usr/bin/env node
// A Claude Code PreToolUse hook. It reads the hook's JSON on standard input and checks it against rules.json.
// Exit 0: the tool call goes ahead. Exit 2: it is blocked, and the message on standard error is shown to the model.
//
//   node guard.mjs [rules.json]
//
// A rule: { "tools": ["Bash"], "field": "command", "match": ["regex", ...], "message": "...", "unless_file": "path" }
// Every regex in "match" must match the field for the rule to fire. "unless_file" (relative to the project folder)
// lets the call through while that file exists and is not empty: an approval written down, not remembered.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function loadRules(file) {
  const rules = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(rules)) throw new Error("rules file must hold a list");
  for (const r of rules) {
    if (!Array.isArray(r.tools) || !r.field || !Array.isArray(r.match) || !r.message) throw new Error(`bad rule: ${JSON.stringify(r)}`);
    r.regexes = r.match.map((m) => new RegExp(m, r.flags || ""));
  }
  return rules;
}

const approved = (root, rel) => {
  const f = path.resolve(root, rel);
  return existsSync(f) && statSync(f).size > 0;
};

// Returns the message of the first rule that blocks this call, or "" when the call may go ahead.
export function decide(input, rules, root) {
  const tool = String(input?.tool_name || "");
  const ti = input?.tool_input || {};
  for (const r of rules) {
    if (!r.tools.includes(tool)) continue;
    const value = String(ti[r.field] ?? "");
    if (!r.regexes.every((re) => re.test(value))) continue;
    if (r.unless_file && approved(root, r.unless_file)) continue;
    return r.message;
  }
  return "";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input, rules;
  try {
    rules = loadRules(process.argv[2] || path.join(HERE, "rules.json"));
    input = JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch (e) {
    // Fail closed: a guard that cannot read its rules or its input does not wave the call through.
    console.error(`guard: ${e.message}`);
    process.exit(2);
  }
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const why = decide(input, rules, root);
  if (why) {
    console.error(why);
    process.exit(2);
  }
  process.exit(0);
}
