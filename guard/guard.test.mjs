import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide, loadRules } from "./guard.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RULES = path.join(HERE, "rules.json");
const rules = loadRules(RULES);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
const d = (tool_name, tool_input) => decide({ tool_name, tool_input }, rules, root);
const bash = (command) => d("Bash", { command });

test("git commit and push are blocked without an approval file", () => {
  assert.match(bash("git add -A && git commit -m x"), /Blocked/);
  assert.match(bash("cd repo; git push origin main"), /Blocked/);
  assert.match(bash("git -C /a/b commit -m x"), /Blocked/);
  assert.match(bash("cd repo\n  git commit -m x"), /Blocked/);
  assert.match(bash("GIT_AUTHOR_NAME=x git commit -m x"), /Blocked/);
});

test("other git commands and prose that mentions commit pass", () => {
  assert.equal(bash("git status && git log --oneline | head"), "");
  assert.equal(bash("grep -n 'git commit' NOTES.md"), "");
  assert.equal(bash("echo 'no git commit without his word' >> NOTES.md"), "");
});

test("an approval file with the owner's words lets a commit through; an empty one does not", () => {
  const ok = path.join(root, ".approvals", "commit-ok");
  fs.mkdirSync(path.dirname(ok), { recursive: true });
  fs.writeFileSync(ok, "");
  assert.match(bash("git commit -m x"), /Blocked/);
  fs.writeFileSync(ok, "Owner, in chat: commit the guard changes.");
  assert.equal(bash("git commit -m x"), "");
  fs.rmSync(ok);
  assert.match(bash("git commit -m x"), /Blocked/);
});

test("the cost ledger cannot be written by hand", () => {
  assert.match(bash("echo '{}' >> costs/ledger.jsonl"), /ledger/);
  assert.match(d("Edit", { file_path: "/p/costs/ledger.jsonl" }), /ledger/);
  assert.match(d("Write", { file_path: "costs/ledger.jsonl" }), /ledger/);
  assert.equal(bash("cat costs/ledger.jsonl | tail -3"), "");
  assert.equal(d("Write", { file_path: "/p/costs/notes.md" }), "");
});

test("paid generation only through the runner", () => {
  assert.match(bash("curl -s https://api.paid-model.example/v1/video -d '{}'"), /run_paid/);
  assert.equal(bash("node tools/run_paid.mjs --job v1 prompt=x"), "");
  assert.equal(bash("curl -s https://example.com"), "");
});

test("tools no rule names are untouched", () => {
  assert.equal(d("Read", { file_path: "costs/ledger.jsonl" }), "");
});

test("a malformed rule is refused when the rules load", () => {
  const f = path.join(root, "bad.json");
  fs.writeFileSync(f, JSON.stringify([{ tools: ["Bash"], match: ["x"] }]));
  assert.throws(() => loadRules(f), /bad rule/);
});

test("the program exits 0 to allow, 2 to block, 2 on unreadable input", () => {
  const G = path.join(HERE, "guard.mjs");
  const run = (input) => spawnSync(process.execPath, [G, RULES], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  assert.equal(run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "ls" } })).status, 0);
  const blocked = run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push" } }));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /nothing is committed or pushed/);
  assert.equal(run("not json").status, 2);
});
