import "./git-env.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../skills/gm/scripts/flow.mjs", import.meta.url));

function fixture(t, env = process.env) {
  const root = mkdtempSync(join(tmpdir(), "gm-feature-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const write = (path, data) => writeFileSync(join(root, path), data);
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  const flow = (status, ...args) => {
    const result = spawnSync(process.execPath, [script, "feature", ...args], { cwd: root, encoding: "utf8", env });
    assert.equal(result.status, status, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  };
  git("init", "-q");
  write("cli.js", 'console.log("old")\n');
  git("add", "cli.js");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "commit", "-qm", "initial");
  return { flow, git, root, write };
}

const node = (code) => [process.execPath, "-e", code];
const runArgs = (kind, revision, request, options, command) => [
  "run", "test-flow", kind, "--revision", String(revision), "--request", request, ...options, "--", ...command,
];
const reviewArgs = (revision, request, candidate, reviewer, verdict = "approve") => [
  "review", "test-flow", "--revision", String(revision), "--request", request,
  "--candidate", candidate, "--reviewer", reviewer, "--reference", `host:${request}`, "--verdict", verdict,
];

test("feature completion needs behavior evidence, an actual surface run, verify and independent review", (t) => {
  const { flow, write } = fixture(t);
  const start = flow(0, "start", "test-flow", "--author", "author-1", "--ac", "AC-1:tdd:CLI prints new");
  assert.equal(start.revision, 0);
  assert.deepEqual(flow(1, "check", "test-flow").blockers.map(({ code }) => code), [
    "verify_missing", "red_missing", "green_missing", "surface_missing", "review_missing",
  ]);

  const negativeCheck = node('const out = require("node:child_process").execFileSync(process.execPath, ["cli.js"], { encoding: "utf8" }).trim(); if (out !== "new") { console.error(`expected new, got ${out}`); process.exitCode = 1; }');
  const wrongFailure = flow(1, ...runArgs("red", 0, "wrong", ["--ac", "AC-1", "--expect", "expected new, got old"], node('require("absent-module")')));
  assert.equal(wrongFailure.evidence.accepted, false);
  const redArgs = runArgs("red", 1, "red", ["--ac", "AC-1", "--expect", "expected new, got old"], negativeCheck);
  const red = flow(0, ...redArgs);
  assert.equal(red.evidence.exitCode, 1);
  assert.equal(flow(0, ...redArgs).replayed, true);

  write("cli.js", 'console.log("new")\n');
  flow(0, ...runArgs("green", 2, "green", ["--ac", "AC-1"], negativeCheck));
  flow(0, ...runArgs("verify", 3, "verify", [], negativeCheck));
  const incomplete = flow(1, "check", "test-flow");
  assert.ok(incomplete.blockers.some(({ code }) => code === "surface_missing"));
  flow(1, ...reviewArgs(4, "preemptive", incomplete.candidate, "reviewer-1"));
  flow(0, ...runArgs("surface", 4, "surface", ["--ac", "AC-1", "--expect", "new"], [process.execPath, "cli.js"]));
  const ready = flow(1, "check", "test-flow");
  assert.deepEqual(ready.blockers.map(({ code }) => code), ["review_missing"]);
  flow(1, ...reviewArgs(5, "self-review", ready.candidate, "author-1"));
  flow(1, ...reviewArgs(5, "self-review-case", ready.candidate, "Author-1"));
  flow(0, ...reviewArgs(5, "review", ready.candidate, "reviewer-1"));
  const done = flow(0, "check", "test-flow");
  assert.equal(done.status, "complete");
  assert.equal(done.scope, "local");
  assert.equal(done.revision, 6);
  flow(0, ...reviewArgs(6, "block", ready.candidate, "reviewer-2", "block"));
  assert.equal(flow(1, "check", "test-flow").blockers.at(-1).code, "review_blocked");
});

test("adopted behavior needs a baseline and newly recorded evidence needs a new review", (t) => {
  const { flow, write } = fixture(t);
  const start = flow(0, "start", "test-flow", "--author", "author-1", "--ac", "AC-1:baseline:Original output stays available");
  const unchanged = [process.execPath, "cli.js"];
  flow(0, ...runArgs("baseline", 0, "before", ["--ac", "AC-1", "--expect", "old"], unchanged));
  write("notes.md", "New usage notes\n");
  flow(0, ...runArgs("green", 1, "regression", ["--ac", "AC-1", "--expect", "old"], unchanged));
  flow(0, ...runArgs("surface", 2, "surface", ["--ac", "AC-1", "--expect", "old"], unchanged));
  flow(0, ...runArgs("verify", 3, "verify", [], unchanged));
  const ready = flow(1, "check", "test-flow");
  assert.notEqual(ready.candidate, start.candidate);
  flow(0, ...reviewArgs(4, "review", ready.candidate, "reviewer-1"));
  flow(0, "check", "test-flow");
  flow(0, ...runArgs("surface", 5, "different-surface", ["--ac", "AC-1", "--expect", "old"], node('console.log("old")')));
  assert.equal(flow(1, "check", "test-flow").blockers.at(-1).code, "review_stale");
});

test("a feature resumes against the current candidate after untracked edits and branch drift", (t) => {
  const { flow, write, git } = fixture(t);
  flow(0, "start", "test-flow", "--author", "author-1", "--ac", "AC-1:probe:CLI prints the expected output");
  const command = [process.execPath, "cli.js"];
  flow(0, ...runArgs("verify", 0, "verify", [], command));
  flow(0, ...runArgs("surface", 1, "surface", ["--ac", "AC-1"], command));
  const ready = flow(1, "check", "test-flow");
  flow(0, ...reviewArgs(2, "review", ready.candidate, "reviewer-1"));
  flow(0, "check", "test-flow");

  write("new-input.json", '{}\n');
  const changed = flow(1, "check", "test-flow");
  assert.notEqual(changed.candidate, ready.candidate);
  assert.equal(changed.revision, 3);
  assert.deepEqual(changed.blockers.map(({ code }) => code), ["verify_stale", "surface_stale", "review_stale"]);
  flow(1, ...reviewArgs(3, "delayed-review", ready.candidate, "reviewer-2"));
  flow(0, ...runArgs("verify", 3, "new-verify", [], command));
  flow(0, ...runArgs("surface", 4, "new-surface", ["--ac", "AC-1"], command));
  flow(0, ...reviewArgs(5, "new-review", changed.candidate, "reviewer-2"));
  flow(0, "check", "test-flow");
  git("switch", "-c", "another-branch");
  assert.notEqual(flow(1, "check", "test-flow").candidate, changed.candidate);
});

test("a command that edits the candidate cannot supply passing evidence", (t) => {
  const { flow } = fixture(t);
  flow(0, "start", "test-flow", "--author", "author-1", "--ac", "AC-1:probe:CLI prints the expected output");
  const run = flow(1, ...runArgs("verify", 0, "changing", [], node('require("node:fs").writeFileSync("cli.js", "")')));
  assert.equal(run.evidence.exitCode, 0);
  assert.equal(run.evidence.stable, false);
  assert.equal(run.evidence.accepted, false);
  assert.ok(flow(1, "check", "test-flow").blockers.some(({ code }) => code === "verify_stale"));
});

test("changed or missing logs invalidate an otherwise complete feature", (t) => {
  const { flow } = fixture(t);
  flow(0, "start", "test-flow", "--author", "author-1", "--ac", "AC-1:probe:CLI prints the expected output");
  const verify = flow(0, ...runArgs("verify", 0, "verify", [], [process.execPath, "cli.js"]));
  const surface = flow(0, ...runArgs("surface", 1, "surface", ["--ac", "AC-1", "--expect", "boundary"], node(
    'process.stdout.write("a".repeat(65533) + "boundary")',
  )));
  const ready = flow(1, "check", "test-flow");
  flow(0, ...reviewArgs(2, "review", ready.candidate, "reviewer-1"));
  flow(0, "check", "test-flow");

  const original = readFileSync(verify.evidence.log);
  writeFileSync(verify.evidence.log, "tampered\n");
  assert.ok(flow(1, "check", "test-flow").blockers.some(({ code }) => code === "verify_log_invalid"));
  flow(1, ...reviewArgs(3, "new-review", ready.candidate, "reviewer-2"));
  writeFileSync(verify.evidence.log, original);
  flow(0, "check", "test-flow");

  rmSync(surface.evidence.log);
  assert.ok(flow(1, "check", "test-flow").blockers.some(({ code }) => code === "surface_log_invalid"));
});

test("a red run after green requires a new green, even after an interrupted journal write", (t) => {
  const { flow } = fixture(t);
  flow(0, "start", "test-flow", "--author", "author-1", "--ac", "AC-1:tdd:CLI prints new");
  const ac = ["--ac", "AC-1"];
  flow(0, ...runArgs("green", 0, "early-green", ac, node('console.log("new")')));
  const incomplete = flow(1, "check", "test-flow");
  writeFileSync(join(incomplete.journal, ".pending-interrupted"), '{"revision":');
  flow(0, ...runArgs("red", 1, "red", [...ac, "--expect", "expected new"], node(
    'console.error("expected new"); process.exitCode = 1;',
  )));
  const blocked = flow(1, "check", "test-flow");
  assert.equal(blocked.revision, 2);
  assert.ok(blocked.blockers.some(({ code }) => code === "green_before_red"));
  flow(0, ...runArgs("green", 2, "later-green", ac, node('console.log("new")')));
  assert.ok(!flow(1, "check", "test-flow").blockers.some(({ code }) => code === "green_before_red"));
});

test("concurrent writers cannot overwrite evidence and committed retries do not rerun a command", async (t) => {
  const { flow, root, write } = fixture(t);
  flow(0, "start", "test-flow", "--author", "author-1", "--ac", "AC-1:probe:CLI prints the expected output");
  const argumentsFor = (id) => runArgs("verify", 0, id, [], node(`
    const fs = require("node:fs");
    fs.appendFileSync(".git/${id}", "observed\\n");
    const deadline = Date.now() + 5000;
    const wait = new Int32Array(new SharedArrayBuffer(4));
    while (!fs.existsSync(".git/release") && Date.now() < deadline) Atomics.wait(wait, 0, 0, 20);
  `));
  const launch = (id) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, "feature", ...argumentsFor(id)], { cwd: root });
    let out = "";
    child.stdout.on("data", (data) => { out += data; });
    child.once("error", reject);
    child.once("close", (status) => resolve({ status, id, body: JSON.parse(out) }));
  });
  const pending = Promise.all([launch("first"), launch("second")]);
  const deadline = Date.now() + 4000;
  while ((!existsSync(join(root, ".git/first")) || !existsSync(join(root, ".git/second"))) && Date.now() < deadline) {
    await delay(20);
  }
  assert.ok(existsSync(join(root, ".git/first")) && existsSync(join(root, ".git/second")));
  write(".git/release", "go\n");
  const results = await pending;
  assert.deepEqual(results.map(({ status }) => status).sort(), [0, 1]);
  const winner = results.find(({ status }) => status === 0);
  const loser = results.find(({ status }) => status === 1);
  assert.match(loser.body.message, /revision conflict/);
  assert.equal(flow(1, "check", "test-flow").revision, 1);
  const replay = flow(0, ...argumentsFor(winner.id));
  assert.deepEqual(replay, { ...winner.body, replayed: true });
  assert.equal(readFileSync(join(root, `.git/${winner.id}`), "utf8"), "observed\n");
  const conflict = flow(1, ...runArgs("verify", 1, winner.id, [], [process.execPath, "cli.js"]));
  assert.match(conflict.message, /different payload/);
});

test("portable runs survive staging and commit, while review follows the task and commit", (t) => {
  const env = { ...process.env, GMSTACK_VERIFY_PROFILE: "fixture-conditions-v1" };
  const { root, flow, git, write } = fixture(t, env);
  flow(0, "start", "test-flow", "--profile", env.GMSTACK_VERIFY_PROFILE, "--author", "dev",
    "--ac", "AC-1:probe:CLI prints new");
  write("cli.js", 'console.log("new")\n');
  flow(0, ...runArgs("surface", 0, "surface", ["--ac", "AC-1", "--expect", "new"], [process.execPath, "cli.js"]));
  flow(0, ...runArgs("verify", 1, "verify", [], [process.execPath, "--check", "cli.js"]));
  const checked = flow(1, "check", "test-flow");
  const review = reviewArgs(2, "approve", checked.candidate, "reviewer");
  flow(2, ...review);
  flow(0, ...review, "--head", checked.reviewHead);
  git("add", ".");
  flow(0, "check", "test-flow");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "commit", "-qm", "feature");
  const committed = flow(1, "check", "test-flow");
  assert.equal(committed.candidate, checked.candidate);
  assert.deepEqual(committed.blockers, [{ code: "review_stale" }]);
  const updated = reviewArgs(3, "approve-commit", committed.candidate, "reviewer");
  flow(1, ...updated, "--head", checked.reviewHead);
  flow(0, ...updated, "--head", committed.reviewHead);
  git("checkout", "--detach", "-q", "HEAD");
  flow(0, "check", "test-flow");
  // Emulate a different Node worker without changing the delivered files.
  const runtimeOverride = join(root, ".git", "worker.cjs");
  writeFileSync(runtimeOverride, 'Object.defineProperty(process, "version", {value: "v0.0.1"})');
  env.NODE_OPTIONS = "--require " + JSON.stringify(runtimeOverride);
  assert.match(flow(1, "check", "test-flow").message, /runtime/i);
  delete env.NODE_OPTIONS;
  env.GMSTACK_VERIFY_PROFILE = "other-conditions";
  assert.match(flow(1, "check", "test-flow").message, /profile/i);
  delete env.GMSTACK_VERIFY_PROFILE;
  assert.match(flow(1, "check", "test-flow").message, /profile/i);
});

test("new feature journals stay local and legacy IDs resume in place", t => {
  const { root, flow, git } = fixture(t);
  const args = ["start", "sample", "--author", "dev", "--ac", "A:probe:output"];
  flow(0, ...args);
  const local = join(root, ".gmstack/tasks/flow/sample");
  assert.ok(existsSync(join(local, "0000000000.json")));
  git("check-ignore", "-q", ".gmstack/tasks/flow/sample/0000000000.json");
  const legacy = join(root, ".git/gmstack/flow/sample");
  mkdirSync(join(legacy, ".."), { recursive: true });
  renameSync(local, legacy);
  assert.equal(flow(0, ...args).replayed, true);
  assert.equal(existsSync(local), false);
});

test("reuse checks the latest verify without executing it or replacing other evidence", t => {
  const { flow, root, write } = fixture(t);
  flow(0, "start", "test-flow", "--author", "dev", "--ac", "A:probe:output");
  const command = node('require("node:fs").appendFileSync(".git/runs", "x"); console.log("pass")');
  const opts = ["--expect", "pass"];
  const reuse = ["reuse", "test-flow", "--request", "cleanup", ...opts, "--", ...command];
  assert.match(flow(1, ...reuse).message, /missing/i);
  const first = flow(0, ...runArgs("verify", 0, "cleanup", opts, command));
  const hit = flow(0, ...reuse);
  assert.equal(hit.log, first.evidence.log);
  assert.equal(hit.exitCode, 0);
  assert.deepEqual(hit.command, command);
  assert.equal(hit.candidate, first.evidence.candidate);
  assert.equal(hit.revision, 1);
  const check = flow(1, "check", "test-flow");
  assert.equal(check.revision, 1);
  assert.deepEqual(check.blockers.map(b => b.code), ["surface_missing", "review_missing"]);
  assert.match(flow(1, ...reuse, "extra").message, /command/i);
  assert.match(flow(1, "reuse", "test-flow", "--request", "cleanup", "--", ...command).message, /expect/i);
  write("untracked", "changed");
  assert.match(flow(1, ...reuse).message, /candidate/i);
  rmSync(join(root, "untracked"));
  writeFileSync(hit.log, "changed");
  assert.match(flow(1, ...reuse).message, /log/i);
  rmSync(hit.log);
  assert.match(flow(1, ...reuse).message, /log/i);
  assert.equal(readFileSync(join(root, ".git/runs"), "utf8"), "x");
});

test("reuse keeps the live revision and never falls back past a failed verify", t => {
  const env = { ...process.env, GMSTACK_VERIFY_PROFILE: "pinned" };
  const { flow } = fixture(t, env);
  flow(0, "start", "test-flow", "--profile", "pinned", "--author", "dev", "--ac", "A:probe:output");
  const cmd = [process.execPath, "cli.js"];
  const reuse = ["reuse", "test-flow", "--request", "cleanup", "--", ...cmd];
  flow(0, ...runArgs("verify", 0, "cleanup", [], cmd));
  flow(0, ...runArgs("surface", 1, "cli", ["--ac", "A"], cmd));
  const result = flow(0, ...reuse);
  assert.equal(result.revision, 2);
  assert.equal(result.evidenceRevision, 1);
  env.GMSTACK_VERIFY_PROFILE = "changed";
  assert.match(flow(1, ...reuse).message, /profile/i);
  env.GMSTACK_VERIFY_PROFILE = "pinned";
  const fail = node("process.exit(1)");
  flow(1, ...runArgs("verify", 2, "later", [], fail));
  assert.match(flow(1, ...reuse).message, /latest/i);
  assert.match(flow(1, "reuse", "test-flow", "--request", "later", "--", ...fail).message, /failed/i);
  flow(2, "reuse", "test-flow", "--request", "cleanup");
  flow(2, "reuse", "test-flow", "--ac", "A", "--request", "cli", "--", ...cmd);
});

test("feature verification cannot reuse a zero-exit wrapper that hid a required check", t => {
  const { flow, root, write } = fixture(t);
  const renderer = fileURLToPath(new URL("../skills/init/scripts/render-verify.mjs", import.meta.url));
  const ok = ["true"];
  const config = {
    tier: "S", format: ok, lint: ok, typecheck: ok, build: null, test: ok,
    arch: ["sh", "-c", 'exit "$ARCH_STATUS"'], "secret-scan": ok,
  };
  const preview = spawnSync(process.execPath, [renderer], { input: JSON.stringify(config), encoding: "utf8" });
  assert.equal(preview.status, 0, preview.stderr);
  mkdirSync(join(root, "scripts"));
  write("scripts/verify.sh", preview.stdout);
  flow(0, "start", "test-flow", "--author", "developer", "--ac", "AC:probe:cli");
  const wrapper = ["sh", "-c", "ARCH_STATUS=7 sh scripts/verify.sh; exit 0"];
  const hidden = flow(1, ...runArgs("verify", 0, "hidden", [], wrapper)).evidence;
  assert.equal(hidden.exitCode, 0);
  assert.equal(hidden.accepted, false);
  assert.match(hidden.reportProblem, /arch/);
  flow(1, "reuse", "test-flow", "--request", "hidden", "--", ...wrapper);
  assert.ok(flow(1, "check", "test-flow").blockers.some(b => b.code === "verify_failed"));
  const missing = flow(1, ...runArgs("verify", 1, "empty", [], node("process.exit(0)"))).evidence;
  assert.match(missing.reportProblem, /missing/i);
  const green = ["sh", "-c", "ARCH_STATUS=0 sh scripts/verify.sh"];
  flow(0, ...runArgs("verify", 2, "clean", [], green));
  flow(0, "reuse", "test-flow", "--request", "clean", "--", ...green);
});

test("feature rejects an otherwise green generated report after tier upgrade", t => {
  const { flow, root, write } = fixture(t);
  const renderer = fileURLToPath(new URL("../skills/init/scripts/render-verify.mjs", import.meta.url));
  const ok = ["true"];
  const spec = { tier: "M", format: ok, lint: ok, typecheck: ok, build: null, test: ok, arch: null, "secret-scan": ok };
  const preview = spawnSync(process.execPath, [renderer], { input: JSON.stringify(spec), encoding: "utf8" });
  assert.equal(preview.status, 0, preview.stderr);
  mkdirSync(join(root, "scripts"));
  write("scripts/verify.sh", preview.stdout);
  write("CHECKLIST.md", "- Tier: S\n");
  flow(0, "start", "test-flow", "--author", "developer", "--ac", "AC:probe:cli");
  const cmd = ["sh", "scripts/verify.sh"];
  const run = flow(1, ...runArgs("verify", 0, "old", [], cmd)).evidence;
  assert.equal(run.exitCode, 0);
  assert.match(run.reportProblem, /tier differs/);
  flow(1, "reuse", "test-flow", "--request", "old", "--", ...cmd);
});

test("large journals retain candidate evidence and replay the original request under a small heap", t => {
  const { flow, root } = fixture(t, { ...process.env, NODE_OPTIONS: "--max-old-space-size=32" });
  const start = ["start", "test-flow", "--author", "dev", "--ac", "A:probe:output"];
  flow(0, ...start);
  const command = node('require("node:fs").appendFileSync(".git/runs", "x"); console.log("ok")');
  const args = runArgs("verify", 0, "original", [], command);
  const original = flow(0, ...args);
  const surface = flow(0, ...runArgs("surface", 1, "surface", ["--ac", "A"], node('console.log("ok")')));
  const { journal, candidate } = flow(1, "check", "test-flow");
  const review = reviewArgs(2, "approved", candidate, "reviewer");
  flow(0, ...review);
  // Simulate many failed attempts on a different candidate. Each record
  // stores the command both as argv and in its replay fingerprint.
  const payload = { kind: "surface", ac: "A", command: node("// " + "x".repeat(64 * 1024)) };
  const other = { ...surface.evidence, ...payload, fingerprint: JSON.stringify(payload),
    candidate: "sha256:" + "0".repeat(64), accepted: false, exitCode: 1 };
  for (let revision = 4; revision <= 387; revision++) {
    const file = join(journal, String(revision).padStart(10, "0") + ".json");
    writeFileSync(file, JSON.stringify({ ...other, revision, request: "other-" + revision }));
  }
  assert.equal(flow(0, ...start).replayed, true);
  assert.equal(flow(0, "check", "test-flow").revision, 387);
  assert.deepEqual(flow(0, ...args), { ...original, replayed: true });
  assert.equal(flow(0, ...review).replayed, true);
  const reuse = flow(0, "reuse", "test-flow", "--request", "original", "--", ...command);
  assert.equal(reuse.evidenceRevision, 1);
  assert.equal(reuse.revision, 387);
  assert.equal(readFileSync(join(root, ".git/runs"), "utf8"), "x");
});

test("feature retries validate all revisions and cannot skip a misnamed or damaged tail", t => {
  const { flow } = fixture(t);
  const start = ["start", "test-flow", "--author", "dev", "--ac", "A:probe:output"];
  flow(0, ...start);
  const verify = runArgs("verify", 0, "first", [], node("process.exit(0)"));
  flow(0, ...verify);
  flow(0, ...runArgs("surface", 1, "second", ["--ac", "A"], node("process.exit(0)")));
  const { journal } = flow(1, "check", "test-flow");
  const last = join(journal, "0000000002.json");
  const gap = join(journal, "0000000005.json");
  renameSync(last, gap);
  for (const args of [start, verify, ["check", "test-flow"]]) {
    assert.match(flow(2, ...args).message, /history/);
  }
  renameSync(gap, last);
  writeFileSync(last, '{"revision":42}');
  for (const args of [start, verify, ["check", "test-flow"]]) {
    assert.match(flow(2, ...args).message, /history/);
  }
});

test("approval, completion and reuse refuse changes while reading the verification log", t => {
  const env = { ...process.env };
  const { flow, root, write } = fixture(t, env);
  flow(0, "start", "test-flow", "--author", "dev", "--ac", "A:probe:output");
  const command = node('console.log("ok")');
  const verify = flow(0, ...runArgs("verify", 0, "verified", [], command)).evidence;
  flow(0, ...runArgs("surface", 1, "surface", ["--ac", "A"], command));
  const { journal, candidate } = flow(1, "check", "test-flow");
  flow(0, ...reviewArgs(2, "approved", candidate, "reviewer"));
  const reuse = ["reuse", "test-flow", "--request", "verified", "--", ...command];
  const pending = join(journal, "0000000004.json");
  // Interleave a change at the actual read, without racing a timer.
  write(".git/during-read.cjs", [
    'const fs = require("node:fs"), open = fs.openSync;',
    'fs.openSync = function (file, ...args) {',
    '  const fd = open(file, ...args);',
    '  if (file === process.env.OBSERVED_LOG) {',
    '    if (process.env.NEW_EVENT) fs.writeFileSync(process.env.NEXT_FILE, process.env.NEW_EVENT, { flag: "wx" });',
    '    else fs.appendFileSync("cli.js", "// concurrent change");',
    '  }',
    '  return fd;',
    '};',
    'require("node:module").syncBuiltinESMExports();',
  ].join("\n"));
  env.NODE_OPTIONS = "--require " + JSON.stringify(join(root, ".git/during-read.cjs"));
  env.OBSERVED_LOG = verify.log;
  env.NEXT_FILE = pending;
  for (const args of [["check", "test-flow"], reuse, reviewArgs(3, "again", candidate, "other")]) {
    assert.match(flow(1, ...args).message, /candidate changed/i);
    write("cli.js", 'console.log("old")\n');
    env.NEW_EVENT = JSON.stringify({ ...verify, revision: 4, request: "retry", accepted: false, exitCode: 1 });
    assert.match(flow(1, ...args).message, /history changed/i);
    delete env.NEW_EVENT;
    rmSync(pending);
  }
  delete env.NODE_OPTIONS;
  flow(0, "check", "test-flow");
});
