import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { finish, checkEvidence, parseArgs, NO_VERIFY } from "./finish.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
const put = (name, body) => { const f = path.join(dir, name); fs.writeFileSync(f, typeof body === "string" ? body : JSON.stringify(body)); return f; };
const green = put("green.json", { rerun: "Re-ran the queue tests on a clean checkout.", command: "node --test queue/", exit_code: 0 });
const red = put("red.json", { rerun: "Re-ran the queue tests on a clean checkout.", command: "node --test queue/", exit_code: 1 });
const done = (extra) => ({ task: "r0006", status: "done", verdict: "trusted", ...extra });

test("done without --verify is refused with the exact line", () => {
  const r = finish(done());
  assert.equal(r.ok, false);
  assert.equal(r.why, NO_VERIFY);
});

test("a missing evidence file is refused", () => {
  const r = finish(done({ verify: path.join(dir, "nope.json") }));
  assert.equal(r.ok, false);
  assert.match(r.why, /not found/);
});

test("evidence of a failing run is refused", () => {
  assert.match(finish(done({ verify: red })).why, /did not pass/);
  const tap = put("red.tap", "ok 1 - a\nnot ok 2 - b\n# tests 2\n# pass 1\n# fail 1\n");
  assert.match(finish(done({ verify: tap })).why, /failing run/);
});

test("evidence must say what was re-run, and must show tests passing", () => {
  assert.match(checkEvidence(JSON.stringify({ rerun: "", command: "x", exit_code: 0 })), /re-run/);
  assert.match(checkEvidence(JSON.stringify({ rerun: "Re-ran everything again.", exit_code: 0 })), /command/);
  assert.match(checkEvidence("all good, trust me"), /no passing tests/);
  assert.match(checkEvidence("# tests 0\n# pass 0\n# fail 0\n"), /no passing tests/);
});

test("passing evidence closes the task and writes one log line", () => {
  const log = path.join(dir, "runs.jsonl");
  const tap = put("green.tap", "ok 1 - a\n# tests 1\n# pass 1\n# fail 0\n");
  assert.equal(finish(done({ verify: green, log })).ok, true);
  assert.equal(finish(done({ verify: tap, log })).ok, true);
  const rows = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].verdict, "trusted");
});

test("a task closed as failed or blocked needs no evidence; bad status or verdict is refused", () => {
  assert.equal(finish({ task: "r7", status: "failed", verdict: "rejected" }).ok, true);
  assert.match(finish({ task: "r7", status: "finished", verdict: "trusted" }).why, /--status/);
  assert.match(finish({ task: "r7", status: "done", verdict: "great" }).why, /--verdict/);
});

test("the command line prints the refusal and exits 1", () => {
  const F = path.join(HERE, "finish.mjs");
  const r = spawnSync(process.execPath, [F, "finish", "r0006", "--status", "done", "--verdict", "trusted"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--verify is required\. A worker's own green is not evidence\./);
  const ok = spawnSync(process.execPath, [F, "finish", "r0006", "--status", "done", "--verdict", "trusted", "--verify", green], { encoding: "utf8" });
  assert.equal(ok.status, 0);
  assert.deepEqual(parseArgs(["t1", "--status", "done"]), { task: "t1", status: "done" });
});
