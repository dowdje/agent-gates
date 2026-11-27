import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { add, close, load, overdue, faults } from "./promises.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "promises-")), "promises.jsonl");
const p = (over = {}) => ({ id: "read-channel-numbers", kind: "reading", what: "Read the three new videos' numbers at 48 hours", carrier: "session", source: "plan for batch 2", due: "2026-11-28T12:00:00Z", ...over });

test("every field is required, and each fault is named", () => {
  assert.deepEqual(faults(p()), []);
  const f = faults({ id: "X", kind: "wish", what: "soon", carrier: "nobody", due: "tomorrow-ish" });
  assert.equal(f.length, 6);
  assert.throws(() => add(fresh(), p({ source: "" })), /source/);
});

test("the same id twice is refused", () => {
  const file = fresh();
  add(file, p());
  assert.throws(() => add(file, p()), /already on the list/);
});

test("close needs proof of where the result is", () => {
  const file = fresh();
  add(file, p());
  assert.throws(() => close(file, "read-channel-numbers", "done"), /where the result is/);
  assert.throws(() => close(file, "no-such-promise", "readings/batch-2.json"), /no promise/);
  close(file, "read-channel-numbers", "readings/batch-2.json, row 48h", new Date("2026-11-28T11:00:00Z"));
  const got = load(file).get("read-channel-numbers");
  assert.equal(got.state, "closed");
  assert.equal(got.late, false);
  assert.throws(() => close(file, "read-channel-numbers", "readings/batch-2.json"), /already closed/);
});

test("a close after the due time is recorded as late", () => {
  const file = fresh();
  add(file, p());
  close(file, "read-channel-numbers", "readings/batch-2.json", new Date("2026-11-29T09:00:00Z"));
  assert.equal(load(file).get("read-channel-numbers").late, true);
});

test("overdue lists open promises past due, oldest first, and nothing closed", () => {
  const file = fresh();
  add(file, p({ id: "later-one", due: "2026-11-30T00:00:00Z" }));
  add(file, p({ id: "old-one", due: "2026-11-20T00:00:00Z" }));
  add(file, p({ id: "older-one", due: "2026-11-10T00:00:00Z" }));
  add(file, p({ id: "kept-one", due: "2026-11-01T00:00:00Z" }));
  close(file, "kept-one", "notes/kept-one.md");
  const now = new Date("2026-11-25T00:00:00Z");
  assert.deepEqual(overdue(file, now).map((x) => x.id), ["older-one", "old-one"]);
});

test("the file is append only: a close adds a line and leaves the open line as it was", () => {
  const file = fresh();
  add(file, p());
  const before = fs.readFileSync(file, "utf8");
  close(file, "read-channel-numbers", "readings/batch-2.json");
  const after = fs.readFileSync(file, "utf8");
  assert.ok(after.startsWith(before));
  assert.equal(after.trim().split("\n").length, 2);
});

test("the command line: overdue exits 1 while anything is overdue", () => {
  const file = fresh();
  const P = path.join(HERE, "promises.mjs");
  const run = (...a) => spawnSync(process.execPath, [P, "--file", file, ...a], { encoding: "utf8" });
  assert.equal(run("add", JSON.stringify(p({ due: "2020-01-01T00:00:00Z" }))).status, 0);
  assert.equal(run("add", "{}").status, 2);
  assert.equal(run("overdue").status, 1);
  assert.equal(run("close", "read-channel-numbers", "readings/batch-2.json").status, 0);
  assert.equal(run("overdue").status, 0);
});
