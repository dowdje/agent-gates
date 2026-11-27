#!/usr/bin/env node
// paired: ship a change to an agent on a measured difference. The pass line is fixed before the first run, and a
// pass only stands after a confirmation run at least twice the size.
//
//   node paired.mjs <plan.json> <runs.json>
//
// plan.json: { "change": "...", "pass_line": 0.6, "n": 24, "written_at": "2026-01-01T09:00:00Z" }
//   pass_line: the share of decided pairs the new version (B) must win. Ties are not counted either way.
// runs.json: [{ "run": "first", "started_at": "...", "outcomes": "BBAB..." }, { "run": "confirm", ... }]
//   one letter per pair: A (old version better), B (new version better), T (tie).
// Prints one of: pass, fail, rolled-back, pending (a first pass waiting for its confirmation).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function tally(outcomes) {
  const s = String(outcomes || "").toUpperCase().replace(/\s/g, "");
  if (!/^[ABT]*$/.test(s)) throw new Error("outcomes are letters A, B or T only");
  const a = [...s].filter((c) => c === "A").length, b = [...s].filter((c) => c === "B").length;
  return { pairs: s.length, a, b, ties: s.length - a - b, share: a + b ? b / (a + b) : 0 };
}

export function decide(plan, runs) {
  if (!(plan.pass_line > 0 && plan.pass_line < 1)) throw new Error("plan.pass_line must be between 0 and 1");
  if (!(plan.n >= 1)) throw new Error("plan.n must be 1 or more");
  const first = runs.find((r) => r.run === "first"), confirm = runs.find((r) => r.run === "confirm");
  if (!first) throw new Error("no first run");
  // The line is only fixed if it was written down before any outcome was seen.
  if (!(Date.parse(plan.written_at) < Date.parse(first.started_at))) throw new Error("the pass line must be written before the first run starts");
  const f = tally(first.outcomes);
  if (f.pairs < plan.n) throw new Error(`the first run has ${f.pairs} pairs; the plan said ${plan.n}`);
  const line = (t) => `${t.b} of ${t.a + t.b} decided pairs to B, ${(t.share * 100).toFixed(1)}% against a line of ${(plan.pass_line * 100).toFixed(1)}%`;
  if (f.share < plan.pass_line) return { result: "fail", why: `first run: ${line(f)}` };
  if (!confirm) return { result: "pending", why: `first run passed: ${line(f)}. A confirmation run of ${2 * plan.n} pairs is required before it ships.` };
  const c = tally(confirm.outcomes);
  if (c.pairs < 2 * plan.n) throw new Error(`the confirmation run has ${c.pairs} pairs; it must have at least ${2 * plan.n}`);
  if (c.share < plan.pass_line) return { result: "rolled-back", why: `passed at ${f.pairs} (${line(f)}), failed confirmation at ${c.pairs} (${line(c)})` };
  return { result: "pass", why: `passed at ${f.pairs} and confirmed at ${c.pairs} (${line(c)})` };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [planFile, runsFile] = process.argv.slice(2);
  if (!planFile || !runsFile) { console.error("usage: paired.mjs <plan.json> <runs.json>"); process.exit(2); }
  try {
    const r = decide(JSON.parse(fs.readFileSync(planFile, "utf8")), JSON.parse(fs.readFileSync(runsFile, "utf8")));
    console.log(`${r.result}: ${r.why}`);
    process.exit(r.result === "pass" ? 0 : 1);
  } catch (e) { console.error(`paired: ${e.message}`); process.exit(2); }
}
