import "./git-env.mjs";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const skills = fileURLToPath(new URL("../skills/", import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm-json-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (skill, script, args, input) => spawnSync(process.execPath,
    [join(skills, skill, "scripts", script + ".mjs"), ...args], { cwd, input, encoding: "utf8" });
  return { cwd, run };
}

test("invalid JSON identifies the input without copying private text into CLI diagnostics", t => {
  const { cwd, run } = fixture(t);
  const privateInput = "PRIVATE_SAMPLE invalid";
  for (const [skill, script, args] of [
    ["init", "blueprint", []], ["init", "blueprint", ["--suggest"]],
    ["init", "render-verify", []], ["verify", "challenge", []],
    ["init", "doctor", ["--plan", "-", "--json"]],
  ]) {
    const result = run(skill, script, args, privateInput);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Invalid JSON/i);
    assert.doesNotMatch(result.stderr, /PRIVATE/);
  }
  writeFileSync(join(cwd, "library.json"), privateInput);
  const catalog = run("init", "blueprint", ["--catalog", "--library", "library.json"], "");
  assert.equal(catalog.status, 2, catalog.stderr);
  assert.match(catalog.stderr, /Invalid JSON.*library/i);
  assert.doesNotMatch(catalog.stderr, /PRIVATE/);
  const at = run("init", "render-verify", [], '{"a" 1}');
  assert.match(at.stderr, /Invalid JSON.*position 5/);
});

test("bad task input and damaged journals cannot leak their contents or advance the checkpoint", t => {
  const { cwd, run } = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd });
  git("init", "-q");
  git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-qm", "base");
  const tasks = join(cwd, ".gmstack/tasks");
  const privateInput = "PRIVATE_SAMPLE invalid";
  const invalid = (script, args, input, reason) => {
    const result = run("gm", script, args, input);
    assert.equal(result.status, 2, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE/);
    assert.match(JSON.parse(result.stdout).message, reason);
  };
  const start = ["start", "bad"];
  invalid("task", start, privateInput, /Invalid JSON.*plan/);
  const plan = '{"goal":"aXb","constraints":[],"nonGoals":[],"scope":["src"],"steps":[{"id":"s","acceptance":"ok"}]}';
  const corrupt = Buffer.from(plan);
  corrupt[plan.indexOf("X")] = 0xff;
  invalid("task", start, corrupt, /UTF-8/);
  assert.equal(existsSync(tasks), false);
  assert.equal(run("gm", "task", start, plan).status, 0);
  for (const action of ["save", "reconcile"]) {
    invalid("task", [action, "bad", "0"], privateInput, /Invalid JSON/);
    assert.equal(existsSync(join(tasks, "0000000001.json")), false);
  }
  writeFileSync(join(tasks, "0000000000.json"), privateInput);
  invalid("task", ["check"], "", /Invalid JSON.*checkpoint/);
  const dir = join(tasks, "flow", "bad");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "0000000000.json"), privateInput);
  invalid("flow", ["feature", "check", "bad"], "", /Invalid JSON.*feature/);
});
