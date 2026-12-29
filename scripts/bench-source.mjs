#!/usr/bin/env node
// Exercise line and match counts independently of file size and Git performance.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const trials = Number(process.argv[2] ?? 3);
if (!Number.isSafeInteger(trials) || trials < 1 || trials > 20 || process.argv.length > 4) {
  throw Error("usage: bench-source.mjs [trials 1..20] [trusted gm scripts directory]");
}
const tools = process.argv[3] ? resolve(process.argv[3]) : fileURLToPath(new URL("../skills/gm/scripts", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "gm-source-bench-"));
const runner = [
  'import { writeFileSync } from "node:fs";',
  'import { pathToFileURL } from "node:url";',
  'await import(pathToFileURL(process.argv[1]));',
  'writeFileSync("usage", JSON.stringify(process.resourceUsage()));',
].join("\n");
const samples = {};
function measure(name, source, tool, args, expected, warning = "") {
  writeFileSync(join(cwd, "demo.js"), source);
  samples[name] = [];
  for (let i = 0; i < trials; i++) {
    const start = performance.now();
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", runner, join(tools, tool), ...args],
      { cwd, encoding: "utf8", input: "demo.js\0api.js\0" });
    const ms = Math.round(performance.now() - start);
    assert.equal(result.status, warning ? 1 : 0, result.error?.message ?? result.stderr);
    assert.equal(result.stderr, warning);
    assert.equal(result.stdout, expected);
    const usage = JSON.parse(readFileSync(join(cwd, "usage"), "utf8"));
    const cpuMs = Math.round((usage.userCPUTime + usage.systemCPUTime) / 1000);
    assert.ok(usage.maxRSS > 0);
    samples[name].push({ ms, cpuMs, peakKiB: usage.maxRSS });
  }
}

try {
  writeFileSync(join(cwd, "api.js"), "export default 1\n");
  measure("range", "\n".repeat(4000000) + "last()\n", "source.mjs",
    ["demo.js:4000001-4000001"], "demo.js:4000001-4000001\nlast()\n");
  measure("matches", "x\n".repeat(1000000) + "end\n", "source.mjs",
    ["-s", "x", "-C", "0", "demo.js", "demo.js:1000001-1000001"], "",
    "Omitted 1 ranges starting at demo.js:1-1000001. Narrow the selection or raise --max-bytes.\n");
  measure("impact", "\n".repeat(1800000) + "import './api.js';\n", "impact.mjs",
    ["--files0", "api.js"], "Possible paths (one per file). Verify actual calls, registration and data flow.\n1  demo.js:1800001 <- api.js\n");
  console.log(JSON.stringify({ node: process.version, trials, samples }));
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
