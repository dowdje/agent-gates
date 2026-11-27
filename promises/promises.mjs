#!/usr/bin/env node
// promises: every promise an agent makes (a reading on a date, a follow-up, a yes to carry out) is a row with a due
// time and who carries it. A program, not a session's memory, says what is overdue.
//
//   node promises.mjs [--file promises.jsonl] add '<json>'   {id, kind, what, carrier, source, due}
//   node promises.mjs [--file promises.jsonl] close <id> <proof...>
//   node promises.mjs [--file promises.jsonl] overdue | list
//
// The file is append only. Nothing is edited or removed; a close is a new line.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const KINDS = ["reading", "yes", "send", "publish", "verdict", "research", "upkeep", "other"];
export const CARRIERS = ["program", "worker", "session", "owner"];
const ID = /^[a-z0-9][a-z0-9._-]{2,80}$/;
const isTime = (s) => typeof s === "string" && !Number.isNaN(Date.parse(s));

const read = (file) => {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
};
const append = (file, row) => { fs.appendFileSync(file, JSON.stringify(row) + "\n"); return row; };

export function faults(p) {
  const f = [];
  if (!ID.test(String(p?.id || ""))) f.push("id: lower-case letters, digits, dots and dashes, 3 to 81 long");
  if (!KINDS.includes(p?.kind)) f.push(`kind: one of ${KINDS.join(", ")}`);
  if (String(p?.what || "").trim().length < 10) f.push("what: say in plain words what is promised");
  if (!CARRIERS.includes(p?.carrier)) f.push(`carrier: one of ${CARRIERS.join(", ")}`);
  if (String(p?.source || "").trim().length < 3) f.push("source: the file, message or words the promise comes from");
  if (!isTime(p?.due)) f.push("due: a date and time");
  return f;
}

// load() -> Map(id -> promise with state "open" or "closed")
export function load(file) {
  const m = new Map();
  for (const e of read(file)) {
    if (e.t === "open") m.set(e.id, { ...e, state: "open" });
    const p = m.get(e.id);
    if (p && e.t === "close") Object.assign(p, { state: "closed", closed_at: e.at, proof: e.proof, late: Date.parse(e.at) > Date.parse(p.due) });
  }
  return m;
}

export function add(file, p, now = new Date()) {
  const f = faults(p);
  if (f.length) throw new Error(`not a promise the list can hold:\n- ${f.join("\n- ")}`);
  if (load(file).has(p.id)) throw new Error(`"${p.id}" is already on the list`);
  const { id, kind, what, carrier, source } = p;
  return append(file, { t: "open", id, kind, what: what.trim(), carrier, source, due: new Date(p.due).toISOString(), at: now.toISOString() });
}

export function close(file, id, proof, now = new Date()) {
  const p = load(file).get(id);
  if (!p) throw new Error(`no promise "${id}"`);
  if (p.state !== "open") throw new Error(`"${id}" is already ${p.state}`);
  if (String(proof || "").trim().length < 8) throw new Error("say where the result is (a file, a link, one plain line), 8 letters at least");
  return append(file, { t: "close", id, at: now.toISOString(), proof: String(proof).trim() });
}

export function overdue(file, now = new Date()) {
  return [...load(file).values()].filter((p) => p.state === "open" && Date.parse(p.due) < now.getTime()).sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  let file = "promises.jsonl";
  if (argv[0] === "--file") { file = argv[1]; argv.splice(0, 2); }
  const [cmd, ...rest] = argv;
  try {
    if (cmd === "add") console.log(`opened ${add(file, JSON.parse(rest[0] || "{}")).id}`);
    else if (cmd === "close") console.log(`closed ${close(file, rest[0], rest.slice(1).join(" ")).id}`);
    else if (cmd === "overdue" || cmd === "list") {
      const rows = cmd === "overdue" ? overdue(file) : [...load(file).values()];
      for (const p of rows) console.log(`${p.state.padEnd(6)} ${p.due}  ${p.id}  (${p.carrier}) ${p.what}`);
      if (cmd === "overdue" && rows.length) process.exit(1);
    } else { console.error("usage: promises.mjs [--file f] add '<json>' | close <id> <proof> | overdue | list"); process.exit(2); }
  } catch (e) { console.error(e.message); process.exit(2); }
}
