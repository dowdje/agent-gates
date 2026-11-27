#!/usr/bin/env node
// finish: close a dispatched task. A task cannot be marked done without evidence that someone other than the
// worker re-ran something, and the evidence must show that run passing.
//
//   node finish.mjs <task> --status done|failed|blocked --verdict trusted|corrected|rejected|unverified \
//        --verify <evidence-file> [--log runs.jsonl]
//
// Evidence is either JSON, {"rerun": "what was re-run, in a sentence", "command": "...", "exit_code": 0},
// or the plain text output of a test run (TAP, as `node --test` prints it).
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const STATUSES = ["done", "failed", "blocked"];
export const VERDICTS = ["trusted", "corrected", "rejected", "unverified"];
export const NO_VERIFY = "--verify is required. A worker's own green is not evidence.";

export function parseArgs(argv) {
  const out = { task: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) out[a.slice(2)] = argv[++i];
    else if (!out.task) out.task = a;
  }
  return out;
}

// Returns "" when the evidence holds, or the reason it does not.
export function checkEvidence(text) {
  let j = null;
  try { j = JSON.parse(text); } catch {}
  if (j && typeof j === "object") {
    if (String(j.rerun || "").trim().length < 10) return "evidence must say in a sentence what was re-run (rerun)";
    if (!String(j.command || "").trim()) return "evidence must name the command that was re-run (command)";
    if (j.exit_code !== 0) return `the re-run did not pass (exit_code ${j.exit_code})`;
    return "";
  }
  const fail = text.match(/^# fail (\d+)/m);
  const pass = text.match(/^# pass (\d+)/m);
  if (/^not ok\b/m.test(text) || (fail && Number(fail[1]) > 0)) return "the evidence shows a failing run";
  if (!pass || Number(pass[1]) === 0) return "the evidence shows no passing tests (no '# pass N' line)";
  return "";
}

export function finish(args, { now = new Date() } = {}) {
  const { task, status, verdict, verify } = args;
  if (!task) return { ok: false, why: "name the task" };
  if (!STATUSES.includes(status)) return { ok: false, why: `--status must be one of: ${STATUSES.join(", ")}` };
  if (!VERDICTS.includes(verdict)) return { ok: false, why: `--verdict must be one of: ${VERDICTS.join(", ")}` };
  if (status === "done") {
    if (!verify) return { ok: false, why: NO_VERIFY };
    if (!fs.existsSync(verify)) return { ok: false, why: `evidence file not found: ${verify}. ${NO_VERIFY}` };
    const bad = checkEvidence(fs.readFileSync(verify, "utf8"));
    if (bad) return { ok: false, why: `${bad}. ${NO_VERIFY}` };
  }
  const row = { task, status, verdict, verify: verify || null, at: now.toISOString() };
  if (args.log) fs.appendFileSync(args.log, JSON.stringify(row) + "\n");
  return { ok: true, row };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv[0] === "finish") argv.shift();
  const r = finish(parseArgs(argv));
  if (!r.ok) { console.error(`finish: ${r.why}`); process.exit(1); }
  console.log(`finished ${r.row.task}: ${r.row.status}, verdict ${r.row.verdict}`);
}
