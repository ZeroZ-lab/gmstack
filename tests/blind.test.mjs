import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { bind } from "../evals/blind/bind.mjs";
import { diagnose, upstreamSummary } from "../evals/blind/diagnostics.mjs";
import { packet } from "../evals/blind/packet.mjs";
import { projects, read, submission } from "../evals/blind/projects.mjs";
import { design } from "../skills/init/scripts/design.mjs";

const script = fileURLToPath(new URL("../evals/blind/check.mjs", import.meta.url));
const saved = new URL("../docs/evals/2026-12-27-blind.json", import.meta.url);
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 15000 });

test("upstream result counts require a complete native summary", () => {
  for (const [target, summary] of [
    ["B", "=== 350 passed, 52 warnings in 0.71s ==="], ["C", "  19 passing (22ms)"],
    ["D", "  49 tests passed"], ["F", "=== 25 passed in 0.03s ==="],
  ]) {
    upstreamSummary(target, summary);
    assert.throws(() => upstreamSummary(target, summary.replace(/\d+/, "1$&")));
    assert.throws(() => upstreamSummary(target, "expected " + summary));
  }
});

test("anonymous tasks expose one request with the generic skill and no project or evaluation key", () => {
  const requests = { ...JSON.parse(read("requests.json")), ...JSON.parse(read("holdout.json")), ...JSON.parse(read("service.json")) };
  for (const id of [...Object.keys(requests), "A2", "E2"]) {
    const text = packet(id);
    assert.deepEqual(Object.keys(requests).filter(k => text.includes(requests[k])), [id[0]]);
    for (const project of Object.values(projects)) {
      assert.ok(!text.includes(project.repo));
      assert.ok(!text.includes(project.revision));
    }
    assert.ok(!text.includes("evals/blind"));
    assert.ok(!text.includes(submission(id).decisions[0].why));
  }
  assert.throws(() => packet("A3"));
  assert.throws(() => packet("toString"));
});

test("the saved evidence distinguishes misses and follow-up measurements from first trials", () => {
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /A B C D detected 17\/17 after binding/);
  assert.match(r.stdout, /\nE detected 3\/6 after binding/);
  assert.match(r.stdout, /A2 E2 detected 10\/10 after binding/);
  assert.match(r.stdout, /F G detected 8\/8 after binding/);
  assert.match(r.stdout, /H detected 6\/6 after binding/);
  assert.match(r.stdout, /Verified saved blind evidence/);
});

test("an incorrect revision, erased miss or successful upstream stage cannot replace a controlled failure", t => {
  const root = mkdtempSync(join(tmpdir(), "gm-evidence-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const file = join(root, "copy.json");
  for (const mutate of [
    cases => { cases.A.revision = "other"; },
    cases => { cases.A.result.raw.stages.test = 127; },
    cases => { cases.H.result.bound.stages.test = 0; },
    cases => { cases.H.result.trials.indirect.changed = ["shipping/tracking/gm_probe.go"]; },
    cases => { cases.B.result.trials.eager.exit = 0; },
    cases => { cases.C.result.bound.stages.test = 0; },
    cases => { cases.D.result.fault.report = 0; },
    cases => { cases.E.result.trials.cancel.exit = 1; },
    cases => { cases.E2.result.trials.partial.diagnostics = {}; },
    cases => { cases.G.result.trials.disallowed = cases.G.result.trials.unknown; },
    cases => { delete cases.F.result.trials.legal; },
    cases => { cases.F.result.fault.stages.arch = 0; },
    cases => { cases.A2.boundPlan = cases.A2.inputPlan; },
  ]) {
    const report = JSON.parse(readFileSync(saved, "utf8"));
    mutate(report.cases);
    writeFileSync(file, JSON.stringify(report));
    const r = run("--input", file);
    assert.equal(r.status, 1, String(mutate));
    assert.match(r.stderr, /AssertionError/);
  }
});

test("the holdout contract bodies survive real API binding and require the actual assertion", () => {
  for (const id of ["F", "G"]) {
    const unbound = submission(id);
    const bound = bind(id);
    assert.notEqual(unbound.testApi, bound.testApi);
    assert.deepEqual(unbound.decisions, bound.decisions);
    assert.deepEqual(Object.keys(bound).filter(k => JSON.stringify(bound[k]) !== JSON.stringify(unbound[k])).sort(),
      id === "F" ? ["source", "testApi"] : ["testApi"]);
  }
  const plan = design(bind("G"));
  const log = [
    "Policy event-routing-state", "Contract failed: unknown event changed review state",
    "exit status 1", "event-routing-state failed", "Policy instance-independence-builder", "", "gmstack contract complete",
  ].join("\n");
  diagnose(plan, "G", "corrupt", log);
  for (const changed of [
    log.replace("Contract failed:", "TypeError:"),
    log.replace("unknown event changed review state", "compile error"),
    log.replace("event-routing-state failed", "wrong-rule failed"),
    log + "\ngmstack contract complete",
    log.replace("Policy instance-independence-builder", "Policy event-routing-state"),
  ]) assert.throws(() => diagnose(plan, "G", "corrupt", changed));
});
