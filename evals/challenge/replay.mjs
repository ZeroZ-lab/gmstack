#!/usr/bin/env node
// Run only in an isolated environment, using reviewed inputs from the paired trials.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scenario } from "../evolution/cases.mjs";
import { controls } from "./cases.mjs";
import { matrix, sample, stacks, variants } from "./experiments.mjs";

const [, , group, destination, projects] = process.argv;
if (!destination || !["graph", "projects"].includes(group) || (group === "projects") !== Boolean(projects)) {
  throw new Error("usage: node replay.mjs graph NEW_DIR | projects NEW_DIR EVOLUTION_RUNS");
}
const local = path => fileURLToPath(new URL(path, import.meta.url));
const out = resolve(destination);
mkdirSync(out, { mode: 0o700 });
function save(name, data) {
  const path = join(out, name + ".json");
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  return path;
}
function replay(name, input, args, status) {
  const command = [local("../../skills/verify/scripts/challenge.mjs"), ...args];
  const invoke = (flags, code) => {
    const r = spawnSync(process.execPath, [...command, ...flags],
      { cwd: out, input: JSON.stringify(input), encoding: "utf8", timeout: 300000, maxBuffer: 4 << 20 });
    if (r.error) throw r.error;
    const result = JSON.parse(r.stdout || "null");
    if (result) save(name + (flags.length ? "" : "-plan"), result);
    assert.equal(r.status, code, name + " " + r.stderr);
    return result;
  };
  const preview = invoke([], 0);
  const report = invoke(["--run", "--timeout", "90000"], status);
  assert.equal(preview.mode, "plan");
  assert.deepEqual(preview.trials, report.trials.map(({ stages, ...rest }) => ({ ...rest, outcome: "planned" })));
  console.log(name, ...report.trials.map(t => t.outcome));
}

if (group === "graph") {
  for (const stack of stacks) replay(stack, matrix(stack), [], 0);
} else {
  for (const [id, cases] of Object.entries(controls)) {
    const root = resolve(projects, id, "proposed");
    const pin = spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
    assert.equal(pin.status, 0);
    assert.equal(pin.stdout.trim(), scenario(id).pin);
    const original = cases.files.map(path => readFileSync(join(root, path)));
    const args = ["--root", root, "--cases", save(id + "-controls", cases),
      "--bind", local("../adapt/bindings/" + (id === "py" ? "py-tools" : id) + ".json")];
    for (const variant of variants) {
      replay(id + "-" + variant, sample(id, variant), args, variant === "original" && id !== "go" ? 0 : 1);
      for (const [i, path] of cases.files.entries()) assert.deepEqual(readFileSync(join(root, path)), original[i], path);
    }
  }
}
