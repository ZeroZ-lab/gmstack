import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const checker = fileURLToPath(new URL("../skills/verify/scripts/check-report.mjs", import.meta.url));
const marker = "gmstack-verify/v1 tier=S build=skip arch=run";
const arch = "| arch | PASS | 0 | 2s |";
const example = [
  "raw test output", marker, "| Step | Result | Exit | Time |", "|---|---|---|---|",
  "| format | PASS | 0 | 0s |", "| lint | PASS | 0 | 0s |", "| typecheck | PASS | 0 | 1s |",
  "| build | SKIPPED | - | - |", "| test | PASS | 0 | 1s |", arch, "| secret-scan | PASS | 0 | 1s |",
].join("\n") + "\n";

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm-report-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "scripts"));
  function entry(policy) {
    writeFileSync(join(cwd, "scripts/verify.sh"), "#!/bin/sh\npolicy='" + policy + "'\nexit 42\n");
  }
  entry(marker);
  function check(text, code, message) {
    writeFileSync(join(cwd, "results.log"), text);
    const r = spawnSync(process.execPath, [checker, "results.log"], { cwd, encoding: "utf8" });
    assert.equal(r.status, code, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, message);
  }
  return { cwd, check, entry };
}

test("the project policy rejects false greens and incomplete or conflicting stage results", t => {
  const { check } = fixture(t);
  check(example, 0, /PASS/);
  check((example + "Log: .gmstack/reports/test.log\n").replaceAll("\n", "\r\n"), 0, /PASS/);
  for (const invalid of [
    arch.replace("PASS", "FAIL"), arch.replace("0", "4"), "| arch | SKIPPED | - | - |",
    arch.replace("arch", "lint"), arch.replace("2s", "-"), "", arch + "\n" + arch,
  ]) check(example.replace(arch, invalid), 1, /arch|stage/i);
  check(example.replace("lint | PASS | 0 | 0s", "lint | SKIPPED | - | -"), 1, /lint/);
  check(example.replace("build=skip", "build=run"), 1, /policy/);
  check(example + example, 1, /multiple|ambiguous/i);
  check("wrapper exited 0", 1, /missing/i);
});

test("the checker distinguishes optional architecture from unsupported and inconsistent policies", t => {
  const { check, entry } = fixture(t);
  const optional = "gmstack-verify/v1 tier=M build=skip arch=skip";
  const skipped = example.replace(marker, optional).replace(arch, "| arch | SKIPPED | - | - |");
  entry(optional);
  check(skipped, 0, /PASS/);
  for (const tier of ["S", "C"]) {
    entry(optional.replace("tier=M", "tier=" + tier));
    check(skipped.replace("tier=M", "tier=" + tier), 1, /arch/);
  }
  entry("custom");
  check(example, 2, /No generated policy/);
  entry(marker.replace("v1", "v2"));
  check(example, 1, /policy/i);
});

test("a project header must not silently turn off report validation", t => {
  const { cwd, check } = fixture(t);
  const file = join(cwd, "scripts/verify.sh");
  writeFileSync(file, "#!/bin/sh\r\n# Project notice\r\n\r\npolicy='" + marker + "'\r\n");
  check(example, 0, /PASS/);
  check(example.replace(arch, ""), 1, /arch/);
  writeFileSync(file, "#!/bin/sh\npolicy='" + marker + "'\npolicy='" + marker + "'\n");
  check(example, 1, /policy/i);
});

test("tool diagnostics mentioning a version are not additional stage reports", t => {
  const { check } = fixture(t);
  check("gmstack-verify/v1 supported\n" + example, 0, /PASS/);
  check(marker + "\nRunning checks\n" + example, 0, /PASS/);
  check(marker + "\nnoise\n" + example.replace(arch, "| arch | FAIL | 7 | 1s |"), 1, /arch/);
  check(example.replace("tier=S", "tier=C") + example, 1, /multiple/i);
});

test("managed verification reads the current checklist tier without requiring completed gates", t => {
  const { cwd, check, entry } = fixture(t);
  const file = join(cwd, "CHECKLIST.md");
  for (const tier of ["C", "M"]) {
    writeFileSync(file, "- Tier: " + tier + "\n");
    check(example, 1, /tier differs/);
  }
  for (const invalid of ["", "- Tier: Z", "- Tier: S\n- Tier: S", "```\n- Tier: S\n```"]) {
    writeFileSync(file, invalid);
    check(example, 1, /tier/i);
  }
  for (const version of ["v1.2", "v1.3"]) {
    writeFileSync(file, "- Tier: S\n- Checklist version: " + version);
    check(example, 0, /PASS/);
  }
  const old = "gmstack-verify/v1 tier=M build=skip arch=skip";
  entry(old);
  const log = example.replace(marker, old).replace(arch, "| arch | SKIPPED | - | - |");
  check(log, 1, /tier differs/);
  rmSync(file);
  check(log, 0, /PASS/);
  mkdirSync(file);
  check(log, 1, /CHECKLIST.md/);
});

test("delivery checks load only managed logs and can inspect bytes already verified by the gate", async t => {
  const { deliveryReportProblem } = await import("../skills/verify/scripts/delivery-report.mjs");
  const { cwd, entry } = fixture(t);
  const path = join(cwd, "input.log");
  entry("custom");
  assert.equal(deliveryReportProblem(cwd, path), undefined);
  entry(marker);
  assert.throws(() => deliveryReportProblem(cwd, path), /ENOENT/);
  writeFileSync(path, example);
  assert.equal(deliveryReportProblem(cwd, path), undefined);
  assert.equal(deliveryReportProblem(cwd, Buffer.from(example)), undefined);
  assert.match(deliveryReportProblem(cwd, Buffer.from(example.replace(arch, ""))), /arch/);
});
