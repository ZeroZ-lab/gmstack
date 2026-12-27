#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { adapt } from "../../skills/init/scripts/adapt.mjs";
import { design } from "../../skills/init/scripts/design.mjs";
import { reportProblem, steps } from "../../skills/verify/scripts/report.mjs";
import { diagnose, faults as historical } from "../blind/diagnostics.mjs";
import { cases } from "./cases.mjs";

const file = path => fileURLToPath(new URL(path, import.meta.url));
const read = path => readFileSync(file(path), "utf8");
const sha = text => createHash("sha256").update(text).digest("hex");
const saved = file("../../docs/evals/2026-12-27-adapt.json");
const trials = ["js", "ts", "py", "go", "compat/go", "compat/py-tools", "compat/F", "compat/G"];

function stageLog(text, step) {
  const start = "\n===== " + step + ": ";
  const parts = text.split(start);
  assert.equal(parts.length, 2, "missing or duplicate " + step);
  return parts[1].split("\n===== ")[0].split("\ngmstack-verify/")[0].split("\n").slice(1).join("\n");
}

// Only score the arch log. A native test failure or a compiler diagnostic
// elsewhere in the report must never earn credit for an injected fault.
export function checkArchitecture(plan, id, label, text) {
  const probe = label === "clean" ? "baseline" : label;
  if (cases[id].input) return diagnose(plan, id, probe, text);
  assert.doesNotMatch(text, /Incomplete Go graph|Missing Go package|No assertions|Missing contract completion|command not found|SyntaxError:|ModuleNotFoundError:|TypeError:|ERR_MODULE_NOT_FOUND/);
  const fault = label === "additional" ? cases[id].additional : cases[id].faults[label];
  const [graph, ...policies] = text.split(/^Policy /m);
  const expected = plan.policies.filter(p => p.type === "check").map(p => p.id);
  assert.deepEqual(policies.map(s => s.split("\n")[0]), expected);
  const edge = fault?.edge && fault.rule + " " + fault.edge;
  assert.equal(graph.trim(), edge || (id === "go" ? "Architecture: 58 packages, 1 rules" : ""));
  let matched = Boolean(edge);
  for (const policy of policies) {
    const [name, ...lines] = policy.trimEnd().split("\n");
    if (fault?.rule === name) {
      assert.equal(lines.at(-1), name + " failed");
      assert.ok(!lines.includes("gmstack contract complete"));
      assert.ok(lines.some(line => /^(?:(?:Assertion)?Error: )?Contract failed: /.test(line) && line.includes(fault.message)), label);
      matched = true;
    } else assert.deepEqual(lines, ["", "gmstack contract complete"]);
  }
  assert.equal(matched, Boolean(fault), label);
  return fault ? { [fault.rule]: fault.edge ?? fault.message } : {};
}

function native(id, text) {
  if (id === "js") assert.match(text, /^ +7 tests passed$/m);
  if (id === "ts") assert.match(text, /^ +15 tests passed$/m);
  if (id === "py") assert.match(text, /^Ran 14 tests in [\d.]+s\s+OK$/m);
  if (id === "F") assert.match(text, /^=+ 25 passed in [\d.]+s =+$/m);
  if (id === "G") assert.match(text, /^ok\s+github\.com\/looplab\/fsm\s/m);
  if (id === "go") {
    const events = text.split("\n").filter(line => line.startsWith("{")).map(line => JSON.parse(line));
    assert.ok(events.some(e => e.Action === "pass" && e.Package === "github.com/emirpasic/gods/queues/linkedlistqueue" && e.Test));
  }
}

function baseline(trial, load) {
  const failed = { js: "lint", py: "format", go: "format", "compat/G": "lint" }[trial];
  if (load && failed) {
    const before = load("baseline-" + failed);
    const after = stageLog(load("clean-stages"), failed);
    const diagnostics = {
      js: ["no-trailing-spaces", "Parsing error: Unexpected token", "Missing semicolon.", "3 errors"],
      go: ["containers/iterator.go", "utils/comparator.go"],
      py: ["Would reformat: src/tomli/_parser.py"],
      "compat/G": ["12 issues:", "errcheck: 1", "staticcheck: 11"],
    };
    for (const part of diagnostics[trial]) assert.ok(before.includes(part) && after.includes(part), part);
    if (trial === "go") {
      assert.equal(before.trim().split("\n").length, 8);
      assert.equal(before.trim(), after.trim());
    }
  }
  return { format: +(failed === "format"), lint: +(failed === "lint"), test: 0 };
}

function verifyRun(id, name, result, initial, plan, load) {
  const project = cases[id];
  const fault = name === "additional" ? project.additional : project.faults[name];
  const edits = name === "legal" ? project.legal : fault?.edits ?? [];
  assert.deepEqual(result.changed, edits.map(([path]) => path));
  const stages = { format: initial.format, lint: initial.lint, typecheck: 0, build: id === "js" ? null : 0,
    test: 0, arch: +Boolean(fault), "secret-scan": 0 };
  if (fault && (id === "js" || id === "py" || id === "F" || id === "go" && name === "consume" ||
      id === "G" && name !== "corrupt" || id === "ts" && name === "inherited")) stages.test = 1;
  if (name === "inherited" || name === "detach") stages.lint = 1;
  assert.deepEqual(result.stages, stages, id + "/" + name);
  const exit = +Object.values(stages).some(Boolean);
  assert.equal(result.exit, exit);
  assert.equal(result.report, exit);
  const signals = project.input ? historical[id][name] ?? {} : fault ? { [fault.rule]: fault.edge ?? fault.message } : {};
  if (!load) return signals;

  const text = load(name + "-stages");
  const policy = plan.files["scripts/verify.sh"].split("\n")[1].split("'")[1];
  const problem = reportProblem(policy, text);
  assert.equal(+Boolean(problem), exit);
  assert.equal(load(name + "-report").trim(), problem ?? "PASS: verification stages match project policy");
  const rows = [...text.matchAll(/^\| (\S+) \| (PASS|FAIL|SKIPPED) \| (\d+|-) \| (?:\d+s|-) \|$/gm)];
  assert.deepEqual(rows.map(row => row[1]), steps);
  for (const [, key, status, code] of rows) {
    assert.equal(status, stages[key] === null ? "SKIPPED" : stages[key] ? "FAIL" : "PASS");
    assert.equal(code, String(stages[key] ?? "-"));
  }
  const test = stageLog(text, "test");
  if (!stages.test) native(id, test);
  if (id === "G" && ["destination", "disallowed"].includes(name)) assert.match(test, /test timed out after 20s/);
  const seen = checkArchitecture(plan, id, name, stageLog(text, "arch"));
  assert.deepEqual(seen, signals);
  return seen;
}

export function verify(record, directory) {
  const sources = ["requests.json", "protocol.md", "cases.mjs", "replay.mjs", "../blind/probes.mjs", "../blind/diagnostics.mjs"];
  const data = { study: sha(JSON.stringify(sources.map(source => [source, sha(read(source))]))) };
  for (const trial of trials) {
    const binding = trial.split("/").at(-1);
    const id = binding === "py-tools" ? "py" : binding;
    const project = cases[id];
    const input = read(project.input ?? "designs/" + id + ".json");
    const original = design(JSON.parse(input));
    const tests = original.design.decisions.flatMap(d => d.rules).map(r => r.file).filter(Boolean);
    const bind = file("bindings/" + binding + ".json");
    const load = directory && (label => readFileSync(join(directory, trial, label + ".log"), "utf8"));
    const result = load ? JSON.parse(readFileSync(join(directory, trial, "runs.json"), "utf8")) : record[trial].result;
    assert.equal(result.pin, project.pin);
    assert.deepEqual(result.tests, tests);
    assert.deepEqual(result.baseline, baseline(trial, load));
    assert.deepEqual(Object.keys(result.runs), ["clean", "legal", ...Object.keys(project.faults),
      ...(project.additional ? ["additional"] : []), "restored"]);
    let plan;
    if (load) {
      assert.equal(load("pin").trim(), project.pin);
      assert.equal(load("tracked").trim(), "");
      for (const label of ["adopted", "final"]) assert.deepEqual(JSON.parse(load(label)), { missing: [], changed: [] });
      const root = join(directory, trial, "tree");
      plan = JSON.parse(load("preview"));
      const rendered = adapt(JSON.parse(input), { root, bind, gofmt: id === "go" || id === "G" });
      for (const key of ["files", "commands", "policies", "rules", "design"]) {
        assert.deepEqual(JSON.parse(JSON.stringify(rendered[key])), plan[key], trial + " " + key);
      }
      assert.deepEqual(JSON.parse(load("original")).files, original.files);
      const before = load("baseline-test");
      if (id === "go") assert.match(before, /^ok\s+github\.com\/emirpasic\/gods\/queues\/linkedlistqueue\s/m);
      else native(id, before);
      for (const path of tests) assert.equal(plan.files[path], original.files[path], path);
      for (const [path, bytes] of Object.entries(plan.files)) assert.equal(readFileSync(join(root, path), "utf8"), bytes, path);
    }
    const diagnostics = {};
    for (const [label, run] of Object.entries(result.runs)) {
      const signals = verifyRun(id, label, run, result.baseline, plan, load);
      if (Object.keys(signals).length) diagnostics[label] = signals;
    }
    const checks = sha(JSON.stringify(tests.map(path => [path, original.files[path]])));
    data[trial] = { repo: project.repo, design: sha(input), binding: sha(readFileSync(bind)), checks, result, diagnostics };
  }
  if (record) assert.deepEqual(data, record);
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , mode, dir] = process.argv;
  if (mode && (!["--live", "--collect"].includes(mode) || !dir)) throw new Error("Use --live DIR or --collect DIR");
  const record = mode === "--collect" ? null : JSON.parse(readFileSync(saved, "utf8"));
  const data = verify(record, dir);
  if (!record) console.log(JSON.stringify(data, null, 2));
  else console.log("Verified " + (dir ? "live" : "saved") + " adaptation results: four fresh projects and separate follow-ups.");
}
