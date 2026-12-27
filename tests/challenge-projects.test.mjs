import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkTrial, verify } from "../evals/challenge/check.mjs";
import { controls } from "../evals/challenge/cases.mjs";
import { sample, variants } from "../evals/challenge/experiments.mjs";
import { design } from "../skills/init/scripts/design.mjs";

const saved = JSON.parse(readFileSync(new URL("../docs/evals/2026-12-27-challenge.json", import.meta.url)));

test("the pinned projects preserve inputs and controls for every generated test, without claiming manual checks", () => {
  verify(saved);
  let count = 0;
  for (const [id, spec] of Object.entries(controls)) {
    const original = design(sample(id, "original"));
    const programs = original.design.decisions.flatMap(d => d.rules.filter(r => r.file).map(r => r.id));
    assert.deepEqual(spec.probes.map(p => p.rule).sort(), programs.sort());
    count += programs.length;
    for (const variant of variants.slice(1)) {
      const alternative = design(sample(id, variant));
      assert.deepEqual(alternative.design, original.design);
      assert.deepEqual(alternative.commands, original.commands);
      assert.equal(alternative.files[original.design.testApi], original.files[original.design.testApi]);
      for (const decision of original.design.decisions) for (const rule of decision.rules) {
        if (rule.file) assert.notEqual(alternative.files[rule.file], original.files[rule.file]);
      }
    }
  }
  assert.equal(count, 14);
  for (const mutate of [
    data => { data.projects.js.results.original.outcomes["read-front"] = "blocked"; },
    data => { data.projects.ts.results.constant.outcomes["own-property"] = "detected"; },
    data => { data.projects.go.results.empty.outcomes["peek-and-drain"] = "survived"; },
    data => { data.projects.py.results.coupled.outcomes["duplicate-keys"] = "detected"; },
    data => { data.graph.python.input = "changed"; },
  ]) {
    const altered = structuredClone(saved);
    mutate(altered);
    assert.throws(() => verify(altered));
  }
});

test("a missing assertion, unrelated failure, identical mutation or different recovery cannot replace the expected evidence", () => {
  const pass = { signal: "pass", exit: 0, assertions: { total: 1, failed: 0, completed: true },
    inputSha256: "a".repeat(64), outputSha256: "b".repeat(64) };
  const trial = { id: "one", file: "a.mjs", outcome: "detected",
    stages: { baseline: pass, alternative: { ...pass, inputSha256: "b".repeat(64) },
      violation: { ...pass, signal: "assertion", exit: 1, inputSha256: "c".repeat(64),
        assertions: { total: 1, failed: 1, completed: true, firstFailureMatched: true } }, recovery: { ...pass } } };
  checkTrial(trial, "original");
  for (const change of [
    { assertions: { total: 0, failed: 0, completed: true } },
    { assertions: { total: 2, failed: 1, completed: true, firstFailureMatched: false } },
    { assertions: { total: 1, failed: 1, completed: false, firstFailureMatched: true } },
    { signal: "execution" }, { exit: 0 }, { inputSha256: pass.inputSha256 }, { outputSha256: "" },
  ]) {
    const changed = structuredClone(trial);
    Object.assign(changed.stages.violation, change);
    assert.throws(() => checkTrial(changed, "original"));
  }
  const changed = structuredClone(trial);
  changed.stages.recovery.inputSha256 = "d".repeat(64);
  assert.throws(() => checkTrial(changed, "original"));
});
