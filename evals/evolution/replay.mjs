#!/usr/bin/env node
// Only for reviewed local revisions in a disposable offline environment.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scenario, scenarios } from "./cases.mjs";

const [, , id, checkout, output, modules] = process.argv;
if (!Object.hasOwn(scenarios, id) || !output || Boolean(modules) !== ["ts", "js"].includes(id)) {
  throw new Error("usage: node replay.mjs ID LOCAL_CLONE FRESH_DIRECTORY [NODE_MODULES]");
}
const trial = scenario(id);
const out = resolve(output);
const local = path => fileURLToPath(new URL(path, import.meta.url));
const git = ["git", "-c", "core.hooksPath=/dev/null"];
const cli = [process.execPath, local("../../skills/init/scripts/blueprint.mjs"), "--design",
  "--bind", local("../adapt/bindings/" + (id === "py" ? "py-tools" : id) + ".json")];
if (id === "go") cli.push("--gofmt");
mkdirSync(out, { mode: 0o700 });
const env = {
  HOME: out, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, CI: "true", LANG: "en_US.UTF-8",
  GOPATH: process.env.GOPATH, GOCACHE: process.env.GOCACHE, GOWORK: "off", GOFLAGS: "-mod=readonly",
  GOENV: "off", GOPROXY: "off", GOTOOLCHAIN: "local", PYTHONDONTWRITEBYTECODE: "1",
  NO_COLOR: "1", npm_config_offline: "true", NO_UPDATE_NOTIFIER: "1",
};
function save(name, text) {
  writeFileSync(join(out, name), text, { flag: "wx" });
}
function run(cwd, label, args, input, expected = [0]) {
  const r = spawnSync(args[0], args.slice(1), { cwd, env, input, timeout: 180000, encoding: "utf8", maxBuffer: 32 << 20 });
  save(label + ".log", r.stdout + r.stderr);
  if (r.error) throw r.error;
  assert.ok(expected.includes(r.status), label + " exit " + r.status + "\n" + r.stderr.slice(-500));
  return r;
}

function change(tree, edits) {
  const originals = new Map();
  for (const [path, from, to] of edits) {
    const file = join(tree, path);
    if (from === null) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, to, { flag: "wx" });
      originals.set(file, null);
    } else {
      const source = readFileSync(file, "utf8");
      assert.equal(source.split(from).length, 2, path);
      originals.set(file, source);
      writeFileSync(file, source.replace(from, () => to));
    }
  }
  return () => {
    for (const [file, text] of originals) {
      if (text === null) unlinkSync(file);
      else writeFileSync(file, text);
    }
  };
}

const results = { id, pin: trial.pin, runs: {} };
for (const generation of ["approved", "proposed"]) {
  const tree = join(out, generation);
  run(out, generation + "-clone", [...git, "clone", "--no-hardlinks", "--no-checkout", realpathSync(checkout), tree]);
  run(tree, generation + "-checkout", [...git, "checkout", "--detach", trial.pin]);
  assert.equal(run(tree, generation + "-pin", [...git, "rev-parse", "HEAD"]).stdout.trim(), trial.pin);
  if (modules) symlinkSync(realpathSync(modules), join(tree, "node_modules"), "dir");
  const args = [...cli, "--root", tree];
  const input = JSON.stringify(trial[generation]);
  const preview = JSON.parse(run(out, generation + "-preview", args, input).stdout);
  assert.deepEqual(preview.conflicts, []);
  const evolve = [...args, "--evolve", join(out, "approved-preview.log")];
  if (generation === "approved") {
    const draft = JSON.parse(run(out, "draft", evolve, JSON.stringify(trial.draft), [1]).stdout);
    assert.ok(draft.gaps.some(g => g.reason === "unchanged-checks" && g.requirement === trial.requirement));
  }
  for (const [path, body] of Object.entries(preview.files)) {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), body, { flag: "wx" });
  }
  const steps = generation === "approved" ? ["clean", "new", "old"] : ["clean", "legal", "new", "old", "restored"];
  for (const step of steps) {
    const label = generation + "-" + step;
    const edits = { legal: trial.legal, new: trial.edits, old: trial.oldFault.edits }[step] ?? [];
    const restore = change(tree, edits);
    const verify = run(tree, label, ["sh", "scripts/verify.sh"], undefined, [0, 1]);
    const log = verify.stdout.match(/^Log: (\.gmstack\/reports\/verify-[\w-]+\.log)$/m)?.[1];
    assert.ok(log, label);
    const detail = readFileSync(join(tree, log), "utf8");
    save(label + "-stages.log", detail);
    const checker = run(tree, label + "-report", [process.execPath, local("../../skills/verify/scripts/check-report.mjs"), log],
      undefined, [verify.status]);
    const changed = edits.flatMap(([path]) => ["--changed", path]);
    const result = run(out, label + "-impact", [...evolve, ...changed, "--check", tree, "--log", join(tree, log)], input, [0, 1]);
    const { previous, current, affected, gaps, evidence, adoption } = JSON.parse(result.stdout);
    assert.deepEqual(adoption, { pending: [], retired: [], conflicts: [] });
    assert.deepEqual(gaps, id === "go" ? [{ requirement: "singly-linked", reason: "manual-only" }] : []);
    assert.equal(previous === current, generation === "approved");
    assert.equal(affected.some(effect => effect.id === trial.rule), generation === "proposed");
    assert.equal(evidence.unattributedArch, false);
    assert.equal(result.status, gaps.length || verify.status ? 1 : 0);
    results[generation] ??= current;
    assert.equal(current, results[generation]);
    assert.equal(previous, results.approved);
    const { failedStages, failures } = evidence;
    const fault = step === "old" ? trial.oldFault : generation === "proposed" && step === "new" ? trial : null;
    const expected = fault ? [[fault.rule, id === "go" ? "dependency" : "assertion",
      step === "old" ? "retained" : id === "ts" ? "changed" : "added"]] : [];
    const detected = failures.map(f => [f.diagnostic, f.kind, f.rules[0].relation]);
    console.log(label, verify.status, failedStages.join(","), JSON.stringify(detected));
    assert.deepEqual(detected, expected, label);
    assert.equal(failedStages.includes("arch"), Boolean(fault));
    if (fault) assert.ok(detail.split("\n")[failures[0].line - 1].includes(fault.edge ?? fault.message), label);
    if (step !== "old") {
      assert.ok(detail.includes(trial.count), "Native tests must run in " + label);
      assert.deepEqual(failedStages.filter(stage => stage !== "arch"), id === "js" ? ["lint"] : []);
    }
    results.runs[label] = { exit: verify.status, report: checker.status, failedStages, detected };
    restore();
  }
  assert.equal(run(tree, generation + "-tracked", [...git, "diff", "HEAD", "--"]).stdout.trim(), "");
}
save("results.json", JSON.stringify(results, null, 2) + "\n");
