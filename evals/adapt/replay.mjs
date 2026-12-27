#!/usr/bin/env node
// Run only reviewed checkouts and submissions in an isolated, offline environment.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cases } from "./cases.mjs";

const [, , trial, checkout, directory, modules] = process.argv;
const id = trial === "py-tools" ? "py" : trial;
if (!Object.hasOwn(cases, id) || !directory || Boolean(modules) !== ["ts", "js"].includes(id)) {
  throw new Error("usage: node replay.mjs ID LOCAL_CLONE FRESH_DIRECTORY [NODE_MODULES]");
}
const project = cases[id];
const local = file => fileURLToPath(new URL(file, import.meta.url));
const skills = local("../../skills");
const out = resolve(directory);
const root = join(out, "tree");
mkdirSync(out, { mode: 0o700 });
const env = {
  HOME: out, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, CI: "true", LANG: "en_US.UTF-8",
  GOPATH: process.env.GOPATH, GOCACHE: process.env.GOCACHE, GOWORK: "off",
  // A wrong destination in G can strand an upstream test waiting for a callback.
  GOFLAGS: id === "G" ? "-mod=readonly -timeout=20s" : "-mod=readonly",
  GOENV: "off", GOPROXY: "off", GOTOOLCHAIN: "local", PYTHONDONTWRITEBYTECODE: "1",
  NO_COLOR: "1", npm_config_offline: "true", NO_UPDATE_NOTIFIER: "1",
};
function save(name, value) {
  writeFileSync(join(out, name), value, { flag: "wx" });
}
function run(label, args, cwd = root, input) {
  const r = spawnSync(args[0], args.slice(1), { cwd, env, input, encoding: "utf8", timeout: 180000, maxBuffer: 32 << 20 });
  const text = r.stdout + "\n" + r.stderr;
  save(label + ".log", text);
  if (r.error) throw r.error;
  assert.equal(r.signal, null, label);
  return { exit: r.status, text };
}
function must(...args) {
  const { exit, text } = run(...args);
  assert.equal(exit, 0, args[0] + "\n" + text.slice(-500));
  return text;
}

const git = ["git", "-c", "core.hooksPath=/dev/null"];
must("clone", [...git, "clone", "--no-hardlinks", "--no-checkout", realpathSync(checkout), root], out);
must("checkout", [...git, "checkout", "--detach", project.pin]);
assert.equal(must("pin", [...git, "rev-parse", "HEAD"]).trim(), project.pin);
if (modules) symlinkSync(realpathSync(modules), join(root, "node_modules"), "dir");
const cli = [process.execPath, join(skills, "init/scripts/blueprint.mjs"), "--design"];
const input = readFileSync(local(project.input ?? "designs/" + id + ".json"), "utf8");
const bind = [...cli, "--root", root, "--bind", local("bindings/" + trial + ".json")];
if (id === "go" || id === "G") bind.push("--gofmt");
const preview = JSON.parse(must("preview", bind, out, input));
assert.deepEqual(preview.conflicts, []);
const raw = JSON.parse(must("original", cli, out, input));
const tests = raw.design.decisions.flatMap(d => d.rules).map(r => r.file).filter(Boolean);
assert.ok(tests.length);
for (const path of tests) assert.equal(preview.files[path], raw.files[path], path);
const results = { pin: project.pin, tests, baseline: {}, runs: {} };

// Execute the same format and lint probes on untouched code. Run the upstream
// suite before installing any generated files, including the Go test wrapper.
for (const stage of ["format", "lint", "test"]) {
  const args = stage === "test" ? project.native : preview.commands[stage];
  const { exit, text } = run("baseline-" + stage, args);
  results.baseline[stage] = exit;
  if (stage === "test") assert.ok(!exit && text.includes(project.count), text.slice(-600));
}
for (const [path, text] of Object.entries(preview.files)) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { flag: "wx" });
}
function drift(label) {
  assert.deepEqual(JSON.parse(must(label, [...bind, "--check", root], out, input)), { missing: [], changed: [] });
}
drift("adopted");

function pipeline(label, edits = []) {
  const originals = new Map();
  for (const [path, before, after] of edits) {
    const file = join(root, path);
    if (before === null) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, after, { flag: "wx" });
      originals.set(file, null);
    } else {
      const source = readFileSync(file, "utf8");
      originals.set(file, source);
      if (typeof before === "function") writeFileSync(file, before(source));
      else {
        assert.equal(source.split(before).length, 2, path);
        writeFileSync(file, source.replace(before, () => after));
      }
    }
  }
  const { exit, text } = run(label, ["sh", "scripts/verify.sh"]);
  const log = text.match(/^Log: (\.gmstack\/reports\/verify-[\w-]+\.log)$/m)?.[1];
  assert.ok(log, text.slice(-500));
  const report = run(label + "-report", [process.execPath, join(skills, "verify/scripts/check-report.mjs"), log]);
  const saved = readFileSync(join(root, log), "utf8");
  save(label + "-stages.log", saved);
  const rows = [...text.matchAll(/^\| (\S+) \| (PASS|FAIL|SKIPPED) \| (\d+|-) \| (?:\d+s|-) \|$/gm)];
  const stages = Object.fromEntries(rows.map(([, stage, result, code]) => [stage, result === "SKIPPED" ? null : +code]));
  results.runs[label] = { changed: edits.map(([file]) => file), exit, report: report.exit, stages };
  console.log(id, label, exit, report.exit, JSON.stringify(stages));
  for (const [file, original] of originals) {
    if (original === null) unlinkSync(file);
    else writeFileSync(file, original);
  }
}
pipeline("clean");
pipeline("legal", project.legal);
for (const [label, fault] of Object.entries(project.faults)) pipeline(label, fault.edits);
if (project.additional) pipeline("additional", project.additional.edits);
pipeline("restored");
drift("final");
assert.equal(must("tracked", [...git, "diff", "HEAD", "--"]).trim(), "");
save("runs.json", JSON.stringify(results, null, 2) + "\n");
