import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildPack, score, scoreJudge, median, agreement } from "./blind.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => JSON.parse(fs.readFileSync(path.join(HERE, "fixtures", f), "utf8"));
const items = fx("items.json"), key = fx("key.json"), answers = fx("answers.json");

test("median of odd and even lists", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("a pack is shuffled the same way for the same seed, and hides kinds and ids", () => {
  const a = buildPack(items, 7), b = buildPack(items, 7), c = buildPack(items, 8);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.pack.map((x) => x.file), c.pack.map((x) => x.file));
  assert.equal(a.pack.length, items.length);
  assert.deepEqual(Object.keys(a.pack[0]).sort(), ["file", "n"]);
  assert.equal(JSON.stringify(a.pack).includes("control"), false);
  assert.deepEqual(Object.values(a.key).map((k) => k.id).sort(), items.map((i) => i.id).sort());
});

test("a pack without a control group is refused", () => {
  assert.throws(() => buildPack(items.filter((i) => i.kind !== "control")), /control/);
  assert.throws(() => buildPack([...items, { id: "x", kind: "mystery" }]), /unknown kind/);
});

test("a judge who separates the control counts", () => {
  const j = scoreJudge(key, answers[0]);
  assert.equal(j.valid, true);
  assert.equal(j.realMedian, 8.5);
  assert.equal(j.gap, 61.5);
  assert.deepEqual(j.candidates.map((c) => [c.id, c.passes]), [["ours-a", true], ["ours-b", false]]);
});

test("a judge who cannot tell the control from real work is void, whatever it says about ours", () => {
  const j = scoreJudge(key, answers[1]);
  assert.equal(j.valid, false);
  assert.equal(j.gap, 4.5);
  assert.match(j.why, /cannot tell/);
});

test("the round report counts only valid judges", () => {
  const r = score(key, answers);
  assert.equal(r.counted, 2);
  assert.equal(r.voided, 1);
  assert.deepEqual(r.candidates, [
    { id: "ours-a", judges: 2, passed: 2, scores: [6, 4] },
    { id: "ours-b", judges: 2, passed: 1, scores: [15, 3] },
  ]);
});

test("a higher threshold voids more judges", () => {
  assert.equal(score(key, answers, 50).counted, 1);
});

test("the command line writes a pack and a private key, then scores", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "blind-"));
  const B = path.join(HERE, "blind.mjs");
  assert.equal(spawnSync(process.execPath, [B, "pack", path.join(HERE, "fixtures", "items.json"), out, "3"]).status, 0);
  assert.ok(fs.existsSync(path.join(out, "pack.json")) && fs.existsSync(path.join(out, "key.json")));
  const r = spawnSync(process.execPath, [B, "score", path.join(HERE, "fixtures", "key.json"), path.join(HERE, "fixtures", "answers.json")], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /judge-b: VOID/);
  assert.match(r.stdout, /ours-a: at or under the real median with 2 of 2/);
});

test("agreement: 1 when every control is above every real item, 0.5 for a coin, ties count half", () => {
  const k = { "01": { kind: "real" }, "02": { kind: "real" }, "03": { kind: "control" } };
  assert.equal(agreement(k, { judge: "a", scores: { "01": 10, "02": 20, "03": 90 } }).agreement, 1);
  assert.equal(agreement(k, { judge: "b", scores: { "01": 10, "02": 90, "03": 50 } }).agreement, 0.5);
  assert.equal(agreement(k, { judge: "c", scores: { "01": 50, "02": 50, "03": 50 } }).agreement, 0.5);
  assert.equal(agreement(k, { judge: "d", scores: { "01": 10 } }), null);
});
