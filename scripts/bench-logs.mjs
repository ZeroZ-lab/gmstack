#!/usr/bin/env node
// Measure each operation in a fresh process. The fixture contains one uninterrupted
// diagnostic line so a line reader that buffers until LF cannot hide its cost.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { steps } from "../skills/verify/scripts/report.mjs";

const mib = Number(process.argv[2] ?? 96), trials = Number(process.argv[3] ?? 3);
if (!Number.isSafeInteger(mib) || mib < 1 || mib > 1024 ||
    !Number.isSafeInteger(trials) || trials < 1 || trials > 20 || process.argv.length > 5) {
  throw Error("usage: bench-logs.mjs [diagnostic MiB 1..1024] [trials 1..20] [trusted verify scripts directory]");
}
const tools = process.argv[4] ? resolve(process.argv[4]) : fileURLToPath(new URL("../skills/verify/scripts", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "gm-log-bench-"));
try {
  const policy = "gmstack-verify/v1 tier=S build=run arch=run";
  mkdirSync(join(cwd, "scripts"));
  writeFileSync(join(cwd, "scripts/verify.sh"), "policy='" + policy + "'\n");
  const file = join(cwd, "verify.log");
  const fd = openSync(file, "wx", 0o600);
  const digest = createHash("sha256");
  function put(data) {
    digest.update(data);
    writeFileSync(fd, data);
  }
  try {
    const block = Buffer.alloc(1024 * 1024, "x");
    for (const step of steps) {
      put("\n===== " + step + ": check\n");
      if (step === "test") {
        for (let i = 0; i < mib; i++) put(block);
        put("\n");
      }
    }
    put("\n" + policy + "\n| Step | Result | Exit | Time |\n|---|---|---|---|\n");
    for (const step of steps) put("| " + step + " | PASS | 0 | 1s |\n");
  } finally {
    closeSync(fd);
  }

  const hash = digest.digest("hex");
  const cases = [
    ["check-report", "check-report.mjs", [file]],
    ["compare-logs", "compare-logs.mjs", [file, file]],
    ["scan-log", "../../gm/scripts/journal.mjs", [file, "| secret-scan | PASS | 0 | 1s |"]],
  ];
  const runner = [
    'import { writeFileSync } from "node:fs";',
    'import { pathToFileURL } from "node:url";',
    'const tool = await import(pathToFileURL(process.argv[1]));',
    'if (tool.scanLog) console.log(JSON.stringify(tool.scanLog(...process.argv.slice(2))));',
    'writeFileSync("usage", JSON.stringify(process.resourceUsage()));',
  ].join("\n");
  const samples = {};
  for (const [name, script, args] of cases) {
    samples[name] = [];
    for (let i = 0; i < trials; i++) {
      const start = performance.now();
      const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", runner, join(tools, script), ...args],
        { cwd, encoding: "utf8" });
      const ms = Math.round(performance.now() - start);
      if (name === "check-report") assert.match(stdout, /^PASS/);
      else if (name === "scan-log") assert.deepEqual(JSON.parse(stdout), { hash, matched: true });
      else assert.ok(Object.values(JSON.parse(stdout)).every(value => value === false || value.length === 0));
      const usage = JSON.parse(readFileSync(join(cwd, "usage"), "utf8"));
      const cpuMs = Math.round((usage.userCPUTime + usage.systemCPUTime) / 1000);
      assert.ok(usage.maxRSS > 0);
      samples[name].push({ ms, cpuMs, peakKiB: usage.maxRSS });
    }
  }
  console.log(JSON.stringify({ node: process.version, mib, trials, samples }));
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
