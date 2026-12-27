#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { prepare } from "../../skills/verify/scripts/challenge-plan.mjs";
import { scenario } from "../evolution/cases.mjs";
import { controls } from "./cases.mjs";
import { matrix, sample, stacks, variants } from "./experiments.mjs";

const local = path => fileURLToPath(new URL(path, import.meta.url));
const saved = local("../../docs/evals/2026-12-27-challenge.json");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const outcomes = { original: "detected", constant: "survived", empty: "empty", coupled: "rejected-alternative" };
const hash = /^[a-f0-9]{64}$/;

export function checkTrial(trial, variant) {
  const graph = !trial.file;
  const expected = graph ? "detected" : outcomes[variant];
  assert.equal(trial.outcome, expected, trial.id);
  const signals = graph ? { baseline: "pass", alternative: "pass", direct: "dependency", indirect: "dependency", recovery: "pass" }
    : variant === "empty" ? { baseline: "empty" }
    : { baseline: "pass", alternative: variant === "coupled" ? "assertion" : "pass",
      violation: variant === "original" ? "assertion" : variant === "constant" ? "pass" : null, recovery: "pass" };
  const { stages } = trial;
  assert.deepEqual(Object.keys(stages), Object.keys(signals));
  for (const [stage, { signal, exit, assertions, inputSha256, outputSha256 }] of Object.entries(stages)) {
    if (signals[stage]) assert.equal(signal, signals[stage], trial.id + "/" + stage);
    else assert.ok(["pass", "wrong-assertion"].includes(signal));
    assert.equal(exit, signal === "pass" ? 0 : 1);
    assert.match(inputSha256, hash);
    assert.match(outputSha256, hash);
    if (graph) assert.equal(assertions, undefined);
    else {
      assert.equal(assertions.completed, true);
      assert.ok(Number.isInteger(assertions.total) && Number.isInteger(assertions.failed));
      assert.ok(assertions.total >= assertions.failed && assertions.failed >= 0);
      assert.equal(assertions.total === 0, variant === "empty");
      assert.equal(assertions.failed > 0, ["assertion", "wrong-assertion"].includes(signal));
      if (stage === "violation" && signal === "assertion") assert.equal(assertions.firstFailureMatched, true);
    }
  }
  if (stages.recovery) {
    assert.equal(stages.recovery.inputSha256, stages.baseline.inputSha256);
    assert.equal(new Set(Object.values(stages).map(s => s.inputSha256)).size, Object.keys(stages).length - 1);
  }
}

function live(directory, name, input, options, variant) {
  const path = join(directory, name);
  const plan = read(path + "-plan.json"), run = read(path + ".json");
  const { trials, summary } = prepare(input, options);
  const planned = trials.map(({ probe, rule, ...info }) => ({ ...info, outcome: "planned" }));
  assert.deepEqual(plan, { ...summary, mode: "plan", trials: planned });
  const { mode, needsAttention, trials: executed, ...inventory } = run;
  assert.deepEqual(inventory, summary);
  assert.equal(mode, "run");
  assert.equal(needsAttention, Boolean((variant && variant !== "original") || summary.manual.length));
  assert.deepEqual(run.unprobed, []);
  assert.deepEqual(executed.map(({ stages, ...rest }) => ({ ...rest, outcome: "planned" })), planned);
  if (["empty", "constant"].includes(variant)) {
    assert.equal(run.duplicates.length, 1);
    assert.deepEqual(run.duplicates[0].ids, executed.filter(t => t.file).map(t => t.id).sort());
  }
  for (const trial of executed) checkTrial(trial, variant);
  return {
    evidence: digest(executed.map(t => [t.id, t.fingerprint,
      Object.values(t.stages).map(s => [s.inputSha256, s.signal, s.exit, s.assertions])])),
    outcomes: Object.fromEntries(executed.map(t => [t.id, t.outcome])),
  };
}

export function verify(record, directory, projects) {
  const data = { graph: {}, projects: {} };
  for (const stack of stacks) {
    const design = matrix(stack);
    const item = directory ? live(join(directory, "graph"), stack, design, {}) : record.graph[stack].result;
    const ids = design.decisions.map(d => d.name + "-" + d.use[0]);
    assert.equal(ids.length, 14);
    assert.deepEqual(item.outcomes, Object.fromEntries(ids.map(id => [id, "detected"])));
    assert.match(item.evidence, hash);
    data.graph[stack] = { input: digest(design), result: item };
  }
  for (const [id, cases] of Object.entries(controls)) {
    const bind = local("../adapt/bindings/" + (id === "py" ? "py-tools" : id) + ".json");
    const inputs = variants.map(variant => sample(id, variant));
    const project = { pin: scenario(id).pin, input: digest([cases, read(bind), inputs]), results: {} };
    for (const [i, variant] of variants.entries()) {
      let item;
      if (directory) {
        const root = join(projects, id, "proposed"), dir = join(directory, "projects");
        const path = join(dir, id + "-controls.json");
        assert.deepEqual(read(path), cases);
        item = live(dir, id + "-" + variant, inputs[i], { root, bind, cases: path }, variant);
      } else item = record.projects[id].results[variant];
      const expected = Object.fromEntries(cases.probes.map(p => [p.rule, outcomes[variant]]));
      if (id === "go") Object.assign(expected, { "linked-independence": "detected", "ring-free": "detected" });
      assert.deepEqual(item.outcomes, expected);
      assert.match(item.evidence, hash);
      project.results[variant] = item;
    }
    data.projects[id] = project;
  }
  if (record) assert.deepEqual(data, record);
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , mode, directory, projects] = process.argv;
  if (mode && (!["--live", "--collect"].includes(mode) || !directory || !projects)) {
    throw new Error("Use --live RESULTS EVOLUTION_RUNS or --collect RESULTS EVOLUTION_RUNS");
  }
  const data = verify(mode === "--collect" ? null : read(saved), directory, projects);
  if (mode === "--collect") console.log(JSON.stringify(data, null, 2));
  else console.log("Verified " + (directory ? "live" : "saved") + " rule trials across four stacks.");
}
