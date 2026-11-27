#!/usr/bin/env node
// blind: test whether your work reads as model-made, with a control group that proves the judges can tell.
//
//   node blind.mjs pack <items.json> <out-dir> [seed]   shuffle items, write pack.json (for judges) and key.json (private)
//   node blind.mjs score <key.json> <answers.json> [threshold]
//
// items.json: [{ "id": "...", "kind": "real" | "control" | "candidate", "file": "..." }]
//   real: work by people, from the market. control: items known to be model-made. candidate: yours.
// answers.json: [{ "judge": "...", "scores": { "01": 12, "02": 80, ... } }]
//   each score: how likely the judge thinks the item is model-made, 0 to 100.
// A judge counts only if the control median sits at least `threshold` points above the real median.
// A candidate passes with a judge when its score is at or under that judge's real median.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const KINDS = ["real", "control", "candidate"];

// A small seeded generator, so a pack can be rebuilt exactly from its seed.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function buildPack(items, seed = 1) {
  for (const k of ["real", "control"]) if (!items.some((i) => i.kind === k)) throw new Error(`a pack needs at least one ${k} item`);
  for (const i of items) if (!KINDS.includes(i.kind)) throw new Error(`unknown kind "${i.kind}" on ${i.id}`);
  const order = [...items], r = rng(seed);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const label = (n) => String(n + 1).padStart(2, "0");
  // The pack the judges see carries only numbers and files. Kinds and ids stay in the key.
  const pack = order.map((it, n) => ({ n: label(n), file: it.file }));
  const key = Object.fromEntries(order.map((it, n) => [label(n), { id: it.id, kind: it.kind }]));
  return { pack, key, seed };
}

export function scoreJudge(key, answer, threshold = 20) {
  const by = { real: [], control: [], candidate: [] };
  for (const [n, v] of Object.entries(answer.scores || {})) if (key[n] && Number.isFinite(v)) by[key[n].kind].push({ n, v });
  if (!by.real.length || !by.control.length) return { judge: answer.judge, valid: false, why: "no scores for the real or control items" };
  const realMedian = median(by.real.map((x) => x.v));
  const gap = median(by.control.map((x) => x.v)) - realMedian;
  if (gap < threshold) return { judge: answer.judge, valid: false, gap, why: `control gap ${gap} is under ${threshold}: this judge cannot tell, so its scores do not count` };
  const candidates = by.candidate.map(({ n, v }) => ({ id: key[n].id, score: v, realMedian, passes: v <= realMedian }));
  return { judge: answer.judge, valid: true, gap, realMedian, candidates };
}

// Agreement with known answers: over every (control, real) pair, the share where the judge scored the control
// higher (a tie counts half). 1 means it always told them apart, 0.5 is a coin. Same number as ROC AUC.
export function agreement(key, answer) {
  const control = [], real = [];
  for (const [n, v] of Object.entries(answer.scores || {})) {
    if (!key[n] || !Number.isFinite(v)) continue;
    if (key[n].kind === "control") control.push(v); else if (key[n].kind === "real") real.push(v);
  }
  if (!control.length || !real.length) return null;
  let sum = 0;
  for (const c of control) for (const r of real) sum += c > r ? 1 : c === r ? 0.5 : 0;
  return { judge: answer.judge, pairs: control.length * real.length, agreement: sum / (control.length * real.length) };
}

export function score(key, answers, threshold = 20) {
  const judges = answers.map((a) => scoreJudge(key, a, threshold));
  const valid = judges.filter((j) => j.valid);
  const ids = Object.values(key).filter((k) => k.kind === "candidate").map((k) => k.id);
  const candidates = ids.map((id) => {
    const rows = valid.flatMap((j) => j.candidates.filter((c) => c.id === id));
    return { id, judges: rows.length, passed: rows.filter((c) => c.passes).length, scores: rows.map((c) => c.score) };
  });
  return { judges, counted: valid.length, voided: judges.length - valid.length, candidates };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  if (cmd === "pack") {
    const { pack, key } = buildPack(json(a), Number(c || 1));
    fs.mkdirSync(b, { recursive: true });
    fs.writeFileSync(path.join(b, "pack.json"), JSON.stringify(pack, null, 1));
    fs.writeFileSync(path.join(b, "key.json"), JSON.stringify(key, null, 1));
    console.log(`${pack.length} items. Give judges pack.json only; keep key.json private.`);
  } else if (cmd === "score") {
    const answers_ = json(b);
    const r = score(json(a), answers_, Number(c || 20));
    const keyJ = json(a);
    for (const g of answers_.map((x) => agreement(keyJ, x)).filter(Boolean)) console.log(`${g.judge}: agrees with the known answers on ${(g.agreement * 100).toFixed(1)}% of ${g.pairs} pairs`);
    for (const j of r.judges) console.log(j.valid ? `${j.judge}: counted (control gap ${j.gap}, real median ${j.realMedian})` : `${j.judge}: VOID, ${j.why}`);
    for (const k of r.candidates) console.log(`${k.id}: at or under the real median with ${k.passed} of ${k.judges} counted judges (scores ${k.scores.join(", ")})`);
  } else { console.error("usage: blind.mjs pack <items.json> <out-dir> [seed] | score <key.json> <answers.json> [threshold]"); process.exit(2); }
}
