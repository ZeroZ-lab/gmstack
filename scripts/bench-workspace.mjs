#!/usr/bin/env node
// Exercise four independent three-package chains and the real root scan.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "../skills/init/scripts/verify-template.mjs";
import { isolateFixtureGit } from "./fixture-git.mjs";

const workspace = fileURLToPath(new URL("../skills/verify/scripts/workspace.mjs", import.meta.url));
const trials = Number(process.argv[2] ?? 3), delayMs = Number(process.argv[3] ?? 100);
if (!Number.isSafeInteger(trials) || trials < 1 || trials > 20 ||
    !Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 1000 || process.argv.length > 4) {
  throw Error("usage: bench-workspace.mjs [trials 1..20] [simulated package wait in ms 0..1000]");
}
const temp = mkdtempSync(join(tmpdir(), "gm-workspace-bench-"));
try {
  const cwd = join(temp, "project"), scans = join(temp, "scans");
  const env = isolateFixtureGit({ HOME: temp, TMPDIR: temp, PATH: temp + ":" + process.env.PATH, ORIGINAL_PATH: process.env.PATH,
    SCANS: scans });
  const put = (name, data) => {
    const file = join(cwd, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  };
  writeFileSync(join(temp, "gitleaks"), [
    "#!/bin/sh", 'if [ "$1" = dir ]; then echo scan >>"$SCANS" || exit 1; fi',
    'PATH="$ORIGINAL_PATH" exec gitleaks "$@"', "",
  ].join("\n"), { mode: 0o700 });
  const entry = render({ tier: "M", format: ["true"], lint: ["true"],
    typecheck: ["node", "--check", "index.mjs"], build: null, test: ["node", "test.mjs"],
    arch: null, "secret-scan": ["gmstack_scan"] });
  const packages = [];
  for (let chain = 0; chain < 4; chain++) {
    for (let i = 0; i < 3; i++) {
      const path = "p-" + chain + "-" + i;
      const dep = i ? packages.at(-1).path : undefined;
      packages.push({ path, dependsOn: dep ? [dep] : [] });
      put(path + "/scripts/verify.sh", entry);
      put(path + "/index.mjs", dep ? 'import { n as prev } from "../' + dep + '/index.mjs";\nexport const n = prev + 1;\n' :
        "export const n = 1;\n");
      put(path + "/test.mjs", 'import { n } from "./index.mjs";\nif (n !== ' + (i + 1) + ') process.exit(1);\n' +
        (delayMs ? 'await new Promise(resolve => setTimeout(resolve, ' + delayMs + '));\n' : ""));
    }
  }
  put(".gmstack/workspace.json", JSON.stringify({ version: 1, packages }));
  put("scripts/verify.sh", entry);
  put("index.mjs", packages.filter((_, i) => i % 3 === 2)
    .map(({ path }) => 'import "./' + path + '/index.mjs";\n').join(""));
  put("test.mjs", 'import "./index.mjs";\n');
  const git = (...args) => execFileSync("git", args, { cwd, env });
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Benchmark", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");

  const paths = [...packages.map(item => item.path), "."];
  const samples = { serial: [], parallel: [], reuse: [] };
  function time(jobs, reuse = false) {
    const args = [workspace, "run", "--jobs", String(jobs), "--profile", "fixture"];
    if (reuse) args.push("--reuse");
    writeFileSync(scans, "");
    const start = performance.now();
    const stdout = execFileSync(process.execPath, args, { cwd, env, encoding: "utf8" });
    const ms = Math.round(performance.now() - start);
    const data = JSON.parse(stdout);
    assert.equal(data.ok, true);
    assert.equal(Boolean(data.reused), reuse);
    assert.equal(data.jobs ?? 1, jobs);
    assert.deepEqual(data.results.map(item => item.path), paths);
    assert.deepEqual(data.results.map(item => item.exit), paths.map(path => path === "." ? 0 : 3));
    assert.equal(readFileSync(scans, "utf8"), reuse ? "" : "scan\n");
    return ms;
  }
  for (let i = 0; i < trials; i++) {
    for (const jobs of i % 2 ? [4, 1] : [1, 4]) {
      samples[jobs === 1 ? "serial" : "parallel"].push(time(jobs));
      if (jobs === 4) samples.reuse.push(time(jobs, true));
    }
  }
  const medianMs = {};
  for (const [name, values] of Object.entries(samples)) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(trials / 2);
    medianMs[name] = (sorted[mid] + sorted[trials - 1 - mid]) / 2;
  }
  console.log(JSON.stringify({ packages: packages.length, trials, delayMs, scanner: "gitleaks", samples, medianMs }));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
