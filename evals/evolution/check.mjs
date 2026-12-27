#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { adapt } from "../../skills/init/scripts/adapt.mjs";
import { evolve } from "../../skills/init/scripts/evolution.mjs";
import { reportProblem } from "../../skills/verify/scripts/report.mjs";
import { scenario, scenarios } from "./cases.mjs";

const local = path => fileURLToPath(new URL(path, import.meta.url));
const read = path => readFileSync(path, "utf8");
const saved = local("../../docs/evals/2026-12-27-evolution.json");
const hash = data => createHash("sha256").update(data).digest("hex");

function expected(id, trial, label) {
  const old = label.endsWith("-old");
  const fault = old ? trial.oldFault : label === "proposed-new" ? trial : null;
  const failedStages = id === "js" ? ["lint"] : [];
  if (old && ["js", "py"].includes(id)) failedStages.push("test");
  if (fault) failedStages.push("arch");
  const exit = Number(failedStages.length > 0);
  const detected = fault ? [[fault.rule, id === "go" ? "dependency" : "assertion",
    old ? "retained" : id === "ts" ? "changed" : "added"]] : [];
  return { exit, report: exit, failedStages, detected };
}

function compareLogs(root, trial, generation, record, runs, bind) {
  const base = join(root, "approved-preview.log");
  const tree = join(root, generation);
  const load = label => read(join(root, label + ".log"));
  assert.equal(load(generation + "-pin").trim(), trial.pin);
  assert.equal(load(generation + "-tracked").trim(), "");
  const plan = adapt(trial[generation], { root: tree, bind, gofmt: record.id === "go" });
  assert.deepEqual(plan.files, JSON.parse(load(generation + "-preview")).files);
  for (const label of runs) {
    const log = join(root, label + "-stages.log");
    const detail = read(log);
    const step = label.split("-")[1];
    const edits = { legal: trial.legal, new: trial.edits, old: trial.oldFault.edits }[step];
    const changed = edits?.map(([path]) => path);
    const result = evolve(plan, { evolve: base, root: tree, check: tree, log, changed });
    if (changed) assert.deepEqual(result.paths.map(p => p.path), changed.sort());
    if (record.id === "go" && step === "new" && generation === "proposed") {
      const linked = result.paths.find(p => p.path.endsWith("ring_probe.go"));
      assert.deepEqual(linked.previous.map(r => r.rule), ["linked-independence"]);
      assert.deepEqual(linked.current.map(r => r.rule), ["linked-independence", "ring-free"]);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(result)), JSON.parse(load(label + "-impact")));
    assert.equal(result.current, record[generation]);
    assert.equal(result.previous, record.approved);
    const { failedStages, failures, unattributedArch } = result.evidence;
    assert.equal(unattributedArch, false);
    const run = record.runs[label];
    assert.deepEqual(failedStages, run.failedStages);
    assert.deepEqual(failures.map(f => [f.diagnostic, f.kind, f.rules[0].relation]), run.detected);
    const policy = plan.files["scripts/verify.sh"].split("'")[1];
    assert.equal(Number(Boolean(reportProblem(policy, detail))), run.report);
    const output = load(label);
    assert.ok(output.includes(detail.slice(detail.lastIndexOf(policy)).trim()));
    if (failures.length) {
      const fault = label.endsWith("-old") ? trial.oldFault : trial;
      assert.ok(detail.split("\n")[failures[0].line - 1].includes(fault.edge ?? fault.message), label);
    }
    if (record.id === "js") {
      for (const issue of ["no-trailing-spaces", "Parsing error: Unexpected token", "Missing semicolon.", "3 errors"]) {
        assert.ok(detail.includes(issue), label + ": " + issue);
      }
    }
    if (!failedStages.includes("test")) {
      const native = detail.split("\n===== test: ")[1].split("\n===== arch: ")[0];
      if (record.id === "go") {
        const events = native.split("\n").filter(line => line.startsWith("{")).map(line => JSON.parse(line));
        assert.ok(events.some(e => e.Action === "pass" && e.Package === trial.count && e.Test));
      } else assert.ok(native.includes(trial.count), label);
    }
  }
}

export function verify(directory) {
  const records = JSON.parse(read(saved));
  assert.deepEqual(Object.keys(records), Object.keys(scenarios));
  for (const [id, record] of Object.entries(records)) {
    const trial = scenario(id);
    const bind = local("../adapt/bindings/" + (id === "py" ? "py-tools" : id) + ".json");
    assert.equal(record.id, id);
    assert.equal(record.pin, trial.pin);
    assert.equal(record.inputs, inputDigest(id));
    assert.match(record.approved, /^[a-f0-9]{64}$/);
    assert.match(record.proposed, /^[a-f0-9]{64}$/);
    assert.notEqual(record.approved, record.proposed);
    const approved = ["approved-clean", "approved-new", "approved-old"];
    const proposed = ["proposed-clean", "proposed-legal", "proposed-new", "proposed-old", "proposed-restored"];
    assert.deepEqual(Object.keys(record.runs), [...approved, ...proposed]);
    for (const [label, run] of Object.entries(record.runs)) assert.deepEqual(run, expected(id, trial, label), id + "/" + label);
    if (directory) {
      const root = join(directory, id);
      const { inputs, ...actual } = record;
      assert.deepEqual(JSON.parse(read(join(root, "results.json"))), actual);
      const draft = JSON.parse(read(join(root, "draft.log")));
      assert.ok(draft.gaps.some(g => g.requirement === trial.requirement && g.reason === "unchanged-checks"));
      compareLogs(root, trial, "approved", record, approved, bind);
      compareLogs(root, trial, "proposed", record, proposed, bind);
    }
  }
}

export function inputDigest(id) {
  const trial = scenario(id);
  const bind = local("../adapt/bindings/" + (id === "py" ? "py-tools" : id) + ".json");
  return hash(JSON.stringify([trial.approved, trial.draft, trial.proposed, read(bind), trial.edits, trial.legal, trial.oldFault]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , mode, directory] = process.argv;
  if (mode && (mode !== "--live" || !directory)) throw new Error("Use --live DIR for local run logs");
  verify(directory);
  console.log("Checked " + (directory ? "live" : "saved") + " evolution results for 4 packages and 32 pipeline runs.");
}
