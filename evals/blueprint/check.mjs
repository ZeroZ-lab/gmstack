// Verify saved summaries without a network connection or executing upstream code.
import assert from "node:assert/strict";
import { capturedEntry } from "./captured-entry.mjs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blueprint } from "../../skills/init/scripts/project.mjs";
import { steps } from "../../skills/verify/scripts/report.mjs";
import { cases, studyDigest } from "./cases.mjs";

const saved = new URL("../../docs/evals/2026-12-26-blueprint.json", import.meta.url);
const [, , option, dir] = process.argv;
if (option !== undefined && (option !== "--collect" || !dir)) throw new Error("usage: check.mjs [--collect LAB]");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const digest = value => createHash("sha256").update(value).digest("hex");
const results = dir ? Object.fromEntries(Object.keys(cases).map(id => [id, read(join(dir, id, "evidence.json"))])) : read(saved);
assert.deepEqual(Object.keys(results).sort(), Object.keys(cases).sort());

const study = studyDigest();
let passed = 0;
for (const [id, spec] of Object.entries(cases)) {
  const r = results[id];
  assert.equal(r.repo, spec.repo);
  assert.equal(r.revision, spec.revision);
  assert.equal(r.study, study, id + " changed replay inputs. Collect a new run.");
  const plan = blueprint({ ...spec.brief, stack: spec.stack, source: spec.source, ...spec.planned });
  // Compare archived files with the scanner and log setup used at capture.
  if (!dir) {
    assert.deepEqual(plan.commands["secret-scan"], ["gmstack_scan"]);
    plan.commands["secret-scan"] = ["gitleaks", "detect", "--no-banner", "--redact"];
    plan.files["scripts/verify.sh"] = capturedEntry(plan.project, plan.commands);
  }
  assert.equal(r.sameFiles, true);
  assert.deepEqual(r.project, plan.project);
  assert.deepEqual(r.rules, plan.rules);
  assert.deepEqual(r.commands, plan.commands);
  assert.equal(r.planDigest, digest(JSON.stringify(plan.files)), id + " changed preview");
  const expected = { original: [], legal: [], direct: ["boundary-1"], indirect: ["boundary-1"],
    through: [], bypass: ["public-entry"], helper: ["public-entry"], ...(id === "click" ? { factory: [] } : {}), restored: [] };
  assert.deepEqual(Object.keys(r.observations), Object.keys(expected));
  for (const [label, violations] of Object.entries(expected)) {
    const exit = Number(violations.length > 0 || label === "factory");
    const item = r.observations[label];
    assert.equal(item.exit, exit, id + " " + label);
    assert.deepEqual(item.violations, violations, id + " " + label + " wrong diagnosis");
    if (id === "click") assert.equal(item.factory, label === "factory" ? "failed" : "pass");
    assert.equal(item.incomplete, id === "chi" && ["direct", "indirect"].includes(label));
    assert.match(item.digest, /^[a-f0-9]{64}$/);
    if (dir) assert.equal(digest(readFileSync(join(dir, id, label + ".log"))), item.digest, id + " changed " + label + " log");
  }
  const { stages, logDigest, check, exit } = r.pipeline;
  assert.match(logDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(stages), steps);
  const failed = [];
  for (const stage of steps) {
    const [status, code] = stages[stage];
    if (plan.commands[stage] === null) assert.deepEqual(stages[stage], ["SKIPPED", "-"]);
    else if (status === "FAIL") {
      assert.match(code, /^[1-9]\d*$/);
      failed.push(stage);
    } else assert.deepEqual(stages[stage], ["PASS", "0"]);
  }
  assert.deepEqual(stages.arch, ["PASS", "0"]);
  assert.equal(exit, Number(failed.length > 0));
  assert.equal(check, exit);
  if (dir) {
    const folder = join(dir, id);
    const consoleLog = readFileSync(join(folder, "pipeline.log"), "utf8");
    const log = consoleLog.match(/^Log: (\.gmstack\/reports\/verify-[\w-]+\.log)$/m)?.[1];
    assert.ok(log, id + " missing pipeline log path");
    const body = readFileSync(join(folder, "project", log));
    assert.equal(digest(body), logDigest, id + " changed pipeline log");
    assert.deepEqual(read(join(folder, "before.log")).files, plan.files);
    assert.deepEqual(read(join(folder, "inspect.log")).files, plan.files);
    for (const name of steps) {
      const [status, code] = stages[name];
      const row = "| " + name + " | " + status + " | " + code + " |";
      assert.ok(consoleLog.includes(row) && body.includes(row), id + " inconsistent " + name + " result");
    }
  }
  if (!exit) passed++;
  console.error(id, "controls matched, pipeline", exit ? "FAIL " + failed.join(", ") : "PASS");
}
if (dir) console.log(JSON.stringify(results, null, 2));
console.error("Evidence consistent. Full pipelines passed:", passed, "/", Object.keys(cases).length);
