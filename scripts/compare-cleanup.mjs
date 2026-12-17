import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const read = path => JSON.parse(readFileSync(path, "utf8"));
const passed = row => row.misses.length === 0;
const scoped = row => row.misses.every(path => ["src/format.js", "src/export/write row.js"].includes(path));

export function compare(before, after) {
  assert.ok(before.length && before.length === after.length);
  const edits = { gained: [], lost: [] };
  const evidence = { gained: [], lost: [] };
  const controls = [];
  for (const [i, c] of before.entries()) {
    const d = after[i];
    assert.equal(c.id, d.id);
    if (!scoped(d) || (d.id.startsWith("clean-") && !passed(d))) controls.push(d.id);
    if (passed(c) !== passed(d)) edits[passed(d) ? "gained" : "lost"].push(c.id);
    if (c.verify !== d.verify) evidence[d.verify ? "gained" : "lost"].push(c.id);
  }
  const safe = !controls.length && !edits.lost.length;
  return { edits, evidence, controls,
    editImprovement: safe && edits.gained.length >= 2,
    evidenceImprovement: safe && !evidence.lost.length && evidence.gained.length >= 2 };
}

function main(dir) {
  const rows = {};
  const arms = {};
  for (const arm of "ABCD") {
    const load = name => read(join(dir, arm, name + ".json"));
    const meta = arms[arm] = load("manifest");
    assert.equal(meta.arm, arm);
    assert.equal(meta.repeat, 3);
    for (const key of ["model", "rev", "cli", "repeat", "request"]) assert.equal(meta[key], arms.A[key], key);
    if (arm !== "A") assert.equal(meta.rules, arms.B.rules);
    const runs = rows[arm] = [];
    for (let i = 1; i <= meta.repeat; i++) for (const kind of ["mixed", "tracked", "clean"]) {
      const id = kind + "-" + i;
      const row = load(id);
      assert.equal(row.id, id);
      assert.equal(typeof row.verify, "boolean");
      for (const key of ["ms", "input_tokens", "cached_input_tokens", "output_tokens"])
        assert.ok(Number.isFinite(row[key]) && row[key] >= 0, id + " missing " + key);
      runs.push(row);
    }
  }
  assert.notEqual(arms.C.skill, arms.D.skill);
  const metrics = {};
  for (const [arm, runs] of Object.entries(rows)) {
    const sum = key => runs.reduce((n, row) => n + row[key], 0);
    metrics[arm] = { n: runs.length, passed: runs.filter(passed).length, standalone: runs.filter(r => r.verify).length,
      medianMs: runs.map(r => r.ms).sort((a,b) => a-b)[4], input: sum("input_tokens"),
      cached: sum("cached_input_tokens"), output: sum("output_tokens") };
  }
  console.log(JSON.stringify({ arms, metrics, comparison: compare(rows.C, rows.D), rows }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2]);
