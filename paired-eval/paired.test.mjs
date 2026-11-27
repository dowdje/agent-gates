import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide, tally } from "./paired.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => path.join(HERE, "fixtures", f);
const plan = JSON.parse(fs.readFileSync(fx("plan.json"), "utf8"));
const runs = JSON.parse(fs.readFileSync(fx("rolled-back.json"), "utf8"));
const first = runs[0];
const run = (name, outcomes) => ({ run: name, started_at: "2026-01-12T12:00:00Z", outcomes });

test("tally counts wins and leaves ties out of the share", () => {
  assert.deepEqual(tally("BBAT"), { pairs: 4, a: 1, b: 2, ties: 1, share: 2 / 3 });
  assert.throws(() => tally("BBX"), /letters/);
});

test("the fixture: passed at 24, failed confirmation at 48, rolled back", () => {
  const r = decide(plan, runs);
  assert.equal(r.result, "rolled-back");
  assert.match(r.why, /passed at 24.*failed confirmation at 48/);
});

test("a first pass alone is not a pass", () => {
  assert.equal(decide(plan, [first]).result, "pending");
});

test("a pass confirmed at twice the size is a pass", () => {
  assert.equal(decide(plan, [first, run("confirm", "BBAB".repeat(12))]).result, "pass");
});

test("a first run under the line fails without a confirmation", () => {
  assert.equal(decide(plan, [run("first", "BA".repeat(12))]).result, "fail");
});

test("a confirmation smaller than twice the first is refused", () => {
  assert.throws(() => decide(plan, [first, run("confirm", "B".repeat(40))]), /at least 48/);
});

test("a pass line written after the run started is refused", () => {
  assert.throws(() => decide({ ...plan, written_at: "2026-01-12T11:00:00Z" }, runs), /before the first run/);
});

test("a first run smaller than the plan is refused", () => {
  assert.throws(() => decide(plan, [{ ...first, outcomes: "B".repeat(20) }]), /plan said 24/);
});

test("the command line prints the result and exits 0 only on pass", () => {
  const r = spawnSync(process.execPath, [path.join(HERE, "paired.mjs"), fx("plan.json"), fx("rolled-back.json")], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^rolled-back: /);
});
