// Run only in a disposable lab with reviewed upstream code and preinstalled tools.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cases, studyDigest } from "./cases.mjs";

const [key, local, fresh, modules] = process.argv.slice(2);
if (!Object.hasOwn(cases, key) || !local || !fresh) {
  throw new Error("usage: replay.mjs CASE LOCAL_CLONE NEW_LAB [NODE_MODULES]");
}
const { repo, revision, brief, planned, stack, source, probes } = cases[key];
const study = studyDigest();
const root = resolve(fresh);
const work = join(root, "project");
const skills = process.env.GMSTACK_SKILLS || fileURLToPath(new URL("../../skills", import.meta.url));
const digest = text => createHash("sha256").update(text).digest("hex");
mkdirSync(root, { mode: 0o700 });

function run(cwd, name, args, input, expected = 0) {
  const r = spawnSync(args[0], args.slice(1), { cwd, input, encoding: "utf8", timeout: 480_000, maxBuffer: 8 * 1024 * 1024 });
  if (r.error) throw r.error;
  writeFileSync(join(root, name + ".log"), r.stdout + r.stderr, { flag: "wx" });
  assert.ok(Number.isInteger(r.status), name + " interrupted");
  if (expected !== null) assert.equal(r.status, expected, name + " failed. See private log.");
  return r;
}

const cli = [process.execPath, join(skills, "init/scripts/blueprint.mjs")];
const pre = JSON.parse(run(root, "before", cli, JSON.stringify({ ...brief, stack, source, ...planned })).stdout);
const git = ["git", "-c", "core.hooksPath=/dev/null"];
run(root, "clone", [...git, "clone", "-q", "--no-hardlinks", "--no-checkout", resolve(local), work]);
run(work, "checkout", [...git, "checkout", "-q", "--detach", revision]);
assert.equal(run(work, "head", [...git, "rev-parse", "HEAD"]).stdout.trim(), revision);
const plan = JSON.parse(run(root, "inspect", [...cli, "--root", work], JSON.stringify(brief)).stdout);
assert.deepEqual(plan.project, pre.project);
assert.deepEqual(plan.rules, pre.rules);
assert.deepEqual(plan.files, pre.files);
assert.deepEqual(plan.conflicts, []);
if (modules) cpSync(resolve(modules), join(work, "node_modules"), { recursive: true, verbatimSymlinks: true });
for (const [file, contents] of Object.entries(pre.files)) {
  mkdirSync(dirname(join(work, file)), { recursive: true });
  writeFileSync(join(work, file), contents, { flag: "wx", mode: 0o755 });
}

const observations = {};
if (key === "click") {
  writeFileSync(join(work, "scripts/check_factory.py"), readFileSync(new URL("check_factory.py", import.meta.url)), { flag: "wx" });
}
function observe(label, edits) {
  const original = new Map();
  try {
    for (const [file, addition] of Object.entries(edits)) {
      const path = join(work, file);
      mkdirSync(dirname(path), { recursive: true });
      const bytes = existsSync(path) ? readFileSync(path) : null;
      original.set(path, bytes);
      if (typeof addition === "function") {
        writeFileSync(path, addition(bytes.toString()));
      } else writeFileSync(path, "\n" + addition, { flag: bytes ? "a" : "wx" });
    }
    const r = run(work, label, ["sh", "scripts/architecture.sh"], undefined, null);
    const log = r.stdout + r.stderr;
    observations[label] = {
      exit: r.status,
      violations: ["boundary-1", "public-entry"].filter(id => log.split("\n").some(line =>
        line.startsWith(id + " ") && (line.includes(" -> ") || line.includes(" BROKEN")))),
      ...(key === "click" ? { factory: log.includes("factory preserved the supplied class") ? "pass"
        : log.includes("AssertionError: factory discarded the supplied command class") ? "failed" : "unverified" } : {}),
      incomplete: log.includes("Incomplete Go graph"), digest: digest(log),
    };
  } finally {
    for (const [path, bytes] of original) {
      if (bytes) writeFileSync(path, bytes);
      else unlinkSync(path);
    }
  }
}
observe("original", {});
for (const [label, edits] of Object.entries(probes)) observe(label, edits);
if (key === "click") observe("factory", {
  "src/click/decorators.py": text => {
    assert.equal(text.split("cmd = cls(").length, 2);
    return text.replace("cmd = cls(", "cmd = Command(");
  },
});
observe("restored", {});
run(work, "clean", [...git, "diff", "--exit-code", "HEAD"]);
const result = run(work, "pipeline", ["sh", "scripts/verify.sh"], undefined, null);
const log = result.stdout.match(/^Log: (\.gmstack\/reports\/verify-[\w-]+\.log)$/m)?.[1];
assert.ok(log);
const check = run(work, "report", [process.execPath, join(skills, "verify/scripts/check-report.mjs"), log], undefined, null);
const stages = Object.fromEntries([...result.stdout.matchAll(/^\| ([a-z-]+) \| (\w+) \| (\d+|-) \| (?:\d+s|-) \|$/gm)]
  .map(([, stage, status, code]) => [stage, [status, code]]));
run(work, "final", [...git, "diff", "--exit-code", "HEAD"]);
assert.equal(studyDigest(), study, "Changed replay inputs");
for (const [path, text] of Object.entries(pre.files)) assert.equal(readFileSync(join(work, path), "utf8"), text, path);
const evidence = { repo, revision, study, project: plan.project, rules: plan.rules, commands: plan.commands,
  sameFiles: true, planDigest: digest(JSON.stringify(plan.files)), observations,
  pipeline: { exit: result.status, check: check.status, stages, logDigest: digest(readFileSync(join(work, log))) } };
writeFileSync(join(root, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log(key, JSON.stringify(evidence));
