import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkArchitecture, verify } from "../evals/adapt/check.mjs";
import { design } from "../skills/init/scripts/design.mjs";

const json = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const stored = json("docs/evals/2026-12-27-adapt.json");
const primary = ["js", "ts", "py", "go"];

test("frozen designs keep all twelve checks, prior failures and independent outcomes across four stacks", () => {
  const record = verify(stored);
  assert.equal(primary.reduce((n, key) => n + record[key].result.tests.length, 0), 12);
  assert.deepEqual(primary.map(key => record[key].result.runs.clean.exit), [1, 0, 1, 1]);
  assert.deepEqual(primary.map(key => record[key].result.runs.clean.stages.arch), [0, 0, 0, 0]);
  assert.equal(record.go.binding, record["compat/go"].binding);
  assert.notEqual(record.py.binding, record["compat/py-tools"].binding);
  for (const key of ["compat/go", "compat/py-tools", "compat/F"]) assert.equal(record[key].result.runs.clean.exit, 0);
  assert.equal(record["compat/G"].result.runs.clean.stages.lint, 1);
  assert.equal(record.ts.result.runs.additional.stages.test, 0);
  assert.equal(record.ts.result.runs.additional.stages.arch, 1);
});

test("a revised assertion, a missing control and a failure in the wrong stage cannot replace observations", () => {
  for (const change of [
    r => { r.go.checks = "different"; },
    r => { r.py.binding = r["compat/py-tools"].binding; },
    r => { r.js.result.pin = "other"; },
    r => { r.go.result.baseline.format = 0; },
    r => { r.go.result.runs.clean.stages.format = 0; },
    r => { r.ts.result.runs.falsey.stages = { ...r.ts.result.runs.falsey.stages, arch: 0, test: 1 }; },
    r => { r.ts.result.runs.legal.report = 1; },
    r => { r.py.result.runs.overwrite.exit = 0; },
    r => { delete r.js.result.runs.restored; },
    r => { r.go.result.runs.indirect.changed = []; },
    r => { r.js.diagnostics.tail = { "read-front": "missing package" }; },
    r => { r["compat/F"].result.runs.sender.stages.arch = 0; },
  ]) {
    const altered = structuredClone(stored);
    change(altered);
    assert.throws(() => verify(altered), assert.AssertionError);
  }
});

test("only the expected rule can claim an assertion or a directed edge", () => {
  const plan = design(json("evals/adapt/designs/ts.json"));
  const log = "Policy value-presence\nError: Contract failed: 布尔值 false 应算已提供\nContract assertion failed\n" +
    "value-presence failed\nPolicy own-property\n\ngmstack contract complete\n";
  assert.deepEqual(checkArchitecture(plan, "ts", "falsey", log), stored.ts.diagnostics.falsey);
  for (const text of [
    log.replace("Contract failed:", "TypeError:"),
    log.replace("布尔值 false 应算已提供", "missing module"),
    log.replace("value-presence failed", "own-property failed"),
    log.replace("Policy own-property", "Policy value-presence"),
    log.replace("gmstack contract complete", "test runner exited 0"),
  ]) assert.throws(() => checkArchitecture(plan, "ts", "falsey", text));
  const go = design(json("evals/adapt/designs/go.json"));
  const [from, to] = stored.go.diagnostics.indirect["linked-independence"].split(" -> ");
  const policies = go.policies.filter(p => p.type === "check").map(p => "Policy " + p.id + "\n\ngmstack contract complete\n").join("");
  const check = edge => checkArchitecture(go, "go", "indirect", edge + "\n" + policies);
  assert.deepEqual(check("linked-independence " + from + " -> " + to), stored.go.diagnostics.indirect);
  assert.throws(() => check("linked-independence " + to + " -> " + from));
  assert.throws(() => check("Incomplete Go graph: " + to));
});
