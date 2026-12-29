#!/usr/bin/env node
import { capturedEntry } from "../blueprint/captured-entry.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { design } from "../../skills/init/scripts/design.mjs";
import { reportProblem, steps } from "../../skills/verify/scripts/report.mjs";
import { packet } from "./packet.mjs";
import { projects, read, submission } from "./projects.mjs";
import { bind } from "./bind.mjs";
import { probes } from "./probes.mjs";
import { diagnose, expected, faults, upstreamSummary } from "./diagnostics.mjs";

const [, , option, path] = process.argv;
if (option && (!path || !["--input", "--live", "--collect"].includes(option))) {
  throw new Error("usage: check.mjs [--input record | --live OUT | --collect OUT]");
}
const live = option === "--live" || option === "--collect";
const sha = s => createHash("sha256").update(s).digest("hex");
const digest = item => sha(JSON.stringify(item, null, 2) + "\n");
const load = (...parts) => readFileSync(join(path, ...parts), "utf8");
const sources = ["protocol.md", "followup.md", "holdout.md", "service.md", "shipping_test.go", "frozen.json", "projects.mjs", "packet.mjs",
  "bind.mjs", "probes.mjs", "run.mjs", "replay.mjs", "diagnostics.mjs", "initial-contracts.json", "check.mjs"];
// The saved run pins the checker and generated commands from the original experiment.
// Pin today's checker and previews independently, without rewriting those observations.
const previews = JSON.parse(read("verification-previews.json"));
const historicalStudy = digest(sources.map(name => [name, name === "check.mjs" ? previews.originalChecker : sha(read(name))]));
const currentStudy = digest(sources.map(name => [name, sha(read(name))]));
assert.equal(sha(read("check.mjs")), previews.checker, "checker changed");
const saved = new URL("../../docs/evals/2026-12-27-blind.json", import.meta.url);
const frozen = JSON.parse(read("frozen.json"));
assert.deepEqual(Object.keys(frozen), Object.keys(faults));

// Check all original bytes, including the submitted assertions. Restore
// only the runner templates from the time of capture for this comparison.
// Never execute these historical files. Current plans are checked separately.
function historicalScanner(plan) {
  const original = structuredClone(plan);
  assert.deepEqual(original.commands["secret-scan"], ["gmstack_scan"]);
  original.commands["secret-scan"] = ["gitleaks", "detect", "--no-banner", "--redact"];
  original.tools = original.tools.filter(tool => !["git", "tar", "xargs"].includes(tool));
  original.files["scripts/verify.sh"] = capturedEntry(original.project, original.commands);
  return original;
}

function atCapture(plan) {
  const original = historicalScanner(plan);
  if (plan.files[".gmstack/require-tests.sh"]) {
    delete original.files[".gmstack/require-tests.sh"];
    original.commands.test = plan.project.stack === "go" ? ["go", "test", "./..."] : ["node", "--test"];
    if (plan.project.stack !== "go" || !plan.rules.length) original.tools = original.tools.filter(t => t !== "awk");
    original.files["scripts/verify.sh"] = capturedEntry(original.project, original.commands);
  }
  const initial = JSON.parse(read("initial-contracts.json"));
  for (const [path, source] of Object.entries(original.files)) {
    if (!path.startsWith(".gmstack/contracts/") || path === plan.design.testApi) continue;
    if (path.endsWith("/run.sh")) original.files[path] = initial.sh;
    else if (path.endsWith("/gm_runner.go")) original.files[path] = initial.go;
    else if (!path.endsWith(".go")) {
      const ext = path.split(".").at(-1);
      const runner = read("../../skills/init/scripts/templates/contract." + ext);
      assert.ok(source.endsWith(runner), path);
      original.files[path] = source.slice(0, -runner.length) + initial[ext];
    }
  }
  return digest(original);
}

function metadata(id, dir) {
  const source = submission(id), bound = bind(id);
  const { repo, revision } = projects[id[0]];
  const original = design(source), adapted = design(bound);
  assert.equal(sha(packet(id)), frozen[id].packet, id + " packet changed");
  assert.equal(sha(read("answers/" + id + ".json")), frozen[id].answer, id + " submission changed");
  // The offline checker needs only Node. G used the native Go formatter
  // before freezing, so compare those exact emitted bytes on a live run.
  if (id !== "G") assert.equal(atCapture(original), frozen[id].preview, id + " preview changed");
  const current = { inputPlan: digest(original), boundPlan: digest(adapted) };
  assert.deepEqual(current, previews.cases[id], id + " current preview changed");
  const info = {
    repo, revision, stack: original.project.stack,
    ...(historical ? {
      inputPlan: digest(historicalScanner(original)), boundPlan: digest(historicalScanner(adapted)),
    } : current),
    templates: original.selection?.matches.map(m => m.template) ?? [],
    custom: source.decisions.filter(d => d.custom).map(d => d.name),
    manual: source.decisions.filter(d => d.manual).map(d => d.name),
  };
  if (id === "F" || id === "G") {
    assert.deepEqual(source.decisions, bound.decisions);
    const names = plan => Object.keys(plan.files).filter(f => f.startsWith(".gmstack/contracts/") && f !== plan.design.testApi);
    assert.deepEqual(names(original), names(adapted));
    for (const file of names(original)) {
      const content = file === ".gmstack/contracts/run.sh" && id === "F"
        ? original.files[file].replaceAll(source.source, bound.source) : original.files[file];
      assert.equal(content, adapted.files[file], file);
    }
    info.sharedApi = original.design.testApi;
  }
  if (live) {
    for (const [phase, input] of [["raw", source], ["bound", bound]]) {
      const format = id === "G" || (phase === "bound" && ["E2", "A2"].includes(id));
      const actual = JSON.parse(load(dir, phase, "preview.log"));
      assert.equal(digest(actual), digest(design(input, undefined, format)), id + " " + phase + " preview");
      if (phase === "raw") assert.equal(atCapture(actual), frozen[id].preview, id + " frozen preview");
      assert.equal(load(dir, phase, "pin.log").trim(), revision);
      assert.deepEqual(JSON.parse(load(dir, phase, "drift.log")), { missing: [], changed: [] });
    }
  }
  return info;
}

function pipeline(dir, phase, label, plan, result, probe) {
  const { stages, exit, report } = result;
  assert.deepEqual(Object.keys(stages), steps);
  for (const step of steps) {
    const code = stages[step];
    if (plan.commands[step] === null) assert.equal(code, null);
    else assert.ok(Number.isInteger(code) && code >= 0 && code <= 255, step);
  }
  assert.equal(exit, +Object.values(stages).some(Boolean), label);
  assert.equal(report, exit, label + " report");
  if (!live) return;
  const raw = load(dir, phase, label + "-stages.log");
  const output = load(dir, phase, label + ".log");
  const policy = plan.files["scripts/verify.sh"].match(/^policy='([^']+)'$/m)[1];
  const issue = reportProblem(policy, raw);
  assert.equal(+Boolean(issue), exit, label);
  assert.equal(load(dir, phase, label + "-report.log").trim(), issue ?? "PASS: verification stages match project policy");
  for (const [step, code] of Object.entries(stages)) {
    const expected = code === null ? "SKIPPED | -" : (code ? "FAIL" : "PASS") + " | " + code;
    const row = "| " + step + " | " + expected + " | ";
    for (const log of [raw, output]) assert.equal(log.split("\n").filter(s => s.startsWith(row)).length, 1, label + " " + step);
  }
  const arch = raw.split("\n===== arch: sh scripts/architecture.sh\n")[1]?.split("\n===== secret-scan:")[0];
  assert.ok(arch, label + " architecture log");
  if (probe) diagnose(plan, dir.split("/").at(-1), probe, arch);
  else assert.match(arch, /Missing Go package|Missing local package|ERR_MODULE_NOT_FOUND|cannot find module|does not provide an export/);
}

function checkPipelines(id, dir, data) {
  const target = id[0];
  if (target === "E") {
    assert.deepEqual(data.raw, { arch: 1 });
    assert.deepEqual(data.bound, { domain: 0 });
    if (live) {
      assert.match(load(dir, "raw/first.log"), /Missing Go package/);
      assert.match(load(dir, "bound/domain.log"), /ok\s+.*\/domain\/hour\s/);
    }
    return;
  }
  const plan = design(bind(id));
  pipeline(dir, "raw", "first", design(submission(id)), data.raw);
  const python = { format: 2, lint: 1, typecheck: 2 };
  const setup = {
    A2: { format: 1 }, B: python, C: { typecheck: 2, build: 2, test: 1 },
    D: { format: 2, lint: 2, typecheck: 2, test: 1 }, F: python, H: { lint: 1, test: 1 },
  };
  const failuresOf = stages => Object.fromEntries(Object.entries(stages).filter(([, code]) => code));
  assert.deepEqual(failuresOf(data.raw.stages), { ...setup[id], arch: 1 }, id + " first attempt");
  const check = (label, result, probe, failures) => {
    pipeline(dir, "bound", label, plan, result, probe);
    assert.deepEqual(failuresOf(result.stages), Object.fromEntries(failures.map(s => [s, 1])), dir + " " + label);
    if (!live) return;
    const tests = load(dir, "bound", label + "-stages.log").split("\n===== test:")[1]?.split("\n===== arch:")[0];
    if (failures.includes("test")) {
      if (id === "C") {
        assert.match(tests, /npm-run-all --silent typecheck lint mocha test-types/);
        assert.match(tests, /\/node_modules\/esm\/esm\.js:1/);
      } else if (id === "F") {
        for (const failed of ["test_signal_signals_any_sender", "test_signal_signals_strong_sender", "test_signal_weak_receiver_vanishes"]) {
          assert.ok(tests.includes("FAILED tests/test_signals.py::" + failed + " - "), failed);
        }
        assert.match(tests, /^=+ 3 failed, 22 passed in [\d.]+s =+$/m);
      } else {
        assert.equal(id, "H");
        const lines = tests.trim().split("\n").slice(1).filter(Boolean);
        assert.equal(lines.pop(), "No passing tests reported by the native runner");
        const events = lines.map(s => JSON.parse(s));
        const skipped = events.filter(e => e.Action === "skip" && !e.Test);
        assert.equal(new Set(skipped.map(e => e.Package)).size, 10);
        assert.equal(events.filter(e => e.Output?.includes("[no test files]")).length, 10);
      }
      return;
    }
    if (id === "G" || id === "H") {
      const events = tests.split("\n").filter(s => s.startsWith("{")).map(s => JSON.parse(s));
      const pkg = id === "H" ? "github.com/go-kit/examples/shipping/tracking" : "github.com/looplab/fsm";
      assert.ok(events.some(e => e.Action === "pass" && e.Package === pkg && e.Test &&
        (id === "G" || e.Test === "TestTrackingReadsStoredRoute")), label + " Go tests");
      return;
    }
    upstreamSummary(target, tests);
  };
  if (id === "B") {
    check("original", data.bound, "eager", ["format", "lint", "arch"]);
    check("lazy-exports", data.variant, "baseline", ["format", "lint"]);
    return;
  }
  if (id === "H") {
    check("original", data.bound, "baseline", ["lint", "test"]);
    if (live) {
      const log = load(dir, "bound/original-stages.log");
      assert.match(log, /misuse of unbuffered os.Signal channel/);
    }
    check("tested", data.variant, "baseline", []);
    check("fault-indirect", data.fault, "indirect", ["arch"]);
    check("recovery", data.recovery, "restored", []);
    return;
  }
  const known = dir === "C" ? ["test"] : [];
  check("original", data.bound, "baseline", known);
  const fault = { A: "expiry", C: "payload", D: "index", F: "payload", G: "corrupt" }[target];
  check("fault-" + fault, data.fault, fault, [...(id === "F" ? ["test"] : known), "arch"]);
  check("recovery", data.recovery, "restored", known);
}

function observations(id, dir, result) {
  const { trials, ...pipelines } = result;
  const plan = design(bind(id));
  checkPipelines(id, dir, pipelines);
  const changes = probes[id[0]];
  assert.deepEqual(Object.keys(changes).filter(k => k !== "legal"), Object.keys(faults[id]));
  const controls = ["baseline", ...Object.keys(changes), "restored"];
  if (id === "B") controls.push("eager", "eager-again");
  assert.deepEqual(Object.keys(trials).sort(), controls.sort());
  const evidence = {};
  for (const label of controls) {
    const { exit, changed } = trials[label];
    assert.deepEqual(changed, Object.keys(changes[label] ?? {}).sort(), label);
    const diagnostics = expected(id, label);
    assert.equal(exit, +Boolean(Object.keys(diagnostics).length), id + "/" + label);
    if (live) {
      const text = load(dir, "bound", label + ".log");
      const header = JSON.stringify({ id, label, changed }) + "\n";
      assert.ok(text.startsWith(header), label + " control label");
      if (id === "H") assert.equal(load(dir, "bound", label + "-compile.log").trim(), "");
      diagnose(plan, id, label, text.slice(header.length));
    }
    evidence[label] = { changed, exit, diagnostics };
  }
  return { ...pipelines, trials: evidence };
}

const record = option === "--collect" ? null : JSON.parse(readFileSync(option === "--input" ? path : saved, "utf8"));
const historical = record?.study === historicalStudy;
const study = historical ? historicalStudy : currentStudy;
const cases = {};
for (const id of Object.keys(faults)) {
  const info = metadata(id, id);
  const run = (dir, stored) => observations(id, dir, live ? JSON.parse(load(dir, "results.json")) : stored);
  const result = run(id, record?.cases[id].result);
  cases[id] = { ...info, result };
  if (id === "C") {
    if (live) metadata(id, "compat/C");
    cases[id].legacyTestRuntime = run("compat/C", record?.cases[id].legacyTestRuntime);
  }
}
const report = { study, cases };
if (!record) console.log(JSON.stringify(report, null, 2));
else {
  assert.deepEqual(report, record);
  for (const ids of ["ABCD", "E", ["A2", "E2"], "FG", "H"]) {
    const checks = [...ids].flatMap(id => Object.keys(faults[id]).map(k => cases[id].result.trials[k]));
    const hits = checks.filter(c => c.exit === 1).length;
    console.log([...ids].join(" ") + " detected " + hits + "/" + checks.length + " after binding");
  }
  console.log(live ? "Verified live blind logs" : "Verified saved blind evidence");
}
