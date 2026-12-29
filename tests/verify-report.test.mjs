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

test("different diagnostic bytes cannot prove the same failure, even across long lines", t => {
  const { cwd } = fixture(t);
  const cli = fileURLToPath(new URL("../skills/verify/scripts/compare-logs.mjs", import.meta.url));
  const before = join(cwd, "before.log"), after = join(cwd, "after.log");
  const compare = () => {
    const r = spawnSync(process.execPath, [cli, before, after], { cwd, encoding: "utf8" });
    assert.equal(r.status, 1, r.stderr);
    return JSON.parse(r.stdout);
  };
  function log(file, byte, eol, prefix = "x".repeat(2 ** 21)) {
    const headers = ["format", "lint", "typecheck", "build", "test", "arch", "secret-scan"].map(name =>
      "===== " + name + ": " + (name === "build" ? "SKIPPED (optional)" : "check"));
    const table = example.slice(example.indexOf(marker)).replace(arch, "| arch | FAIL | 1 | 1s |");
    writeFileSync(file, Buffer.concat([
      Buffer.from(headers.slice(0, -1).join(eol) + eol + prefix), Buffer.from([byte]),
      Buffer.from(eol + headers.at(-1) + eol + table.replaceAll("\n", eol)),
    ]));
  }
  log(before, 0xff, "\n");
  log(after, 0xfe, "\r\n");
  assert.deepEqual(compare().changedFailures, ["arch"]);
  log(after, 0xff, "\r\n");
  assert.deepEqual(compare().preexisting, ["arch"]);
  log(before, 32, "\n", "diagnostic\n".repeat(30000));
  log(after, 32, "\r\n", "diagnostic\r\n".repeat(30000));
  assert.deepEqual(compare().preexisting, ["arch"]);
  log(after, 32, "\r\n", "diagnostic\r\n".repeat(29999));
  assert.deepEqual(compare().changedFailures, ["arch"]);
  for (const prefix of ["\t", "\n".repeat(200000), "\u2003".repeat(65536)]) {
    for (const file of [before, after]) log(file, 32, "\n", prefix);
    assert.deepEqual(compare().changedFailures, ["arch"]);
  }
});

test("bounded reads keep split markers, raw digests, expectations and all trailing checks", async t => {
  const { createHash } = await import("node:crypto");
  const { inspectDelivery } = await import("../skills/verify/scripts/delivery-report.mjs");
  const { readReport } = await import("../skills/verify/scripts/log-reader.mjs");
  const { cwd, check } = fixture(t);
  const file = join(cwd, "large.log");
  const table = example.slice(example.indexOf(marker)).trimEnd().replaceAll("\n", "\r\n");
  const chunk = 64 * 1024;
  for (const split of [0, 1, 11, marker.length, marker.length + 1, marker.length + 5, table.length - 1]) {
    const bytes = Buffer.from("x".repeat(5 * chunk - split - 2) + "\r\n" + table);
    writeFileSync(file, bytes);
    const result = inspectDelivery(cwd, file, { digest: true, expected: marker + "\r\n| Step" });
    assert.equal(result.hash, createHash("sha256").update(bytes).digest("hex"));
    assert.equal(result.matched, true);
    assert.equal(result.problem, undefined, String(split));
    assert.deepEqual(inspectDelivery(cwd, bytes, { digest: true, expected: marker + "\r\n| Step" }), result);
    assert.equal(readReport(file).output, table);
  }
  const long = "d".repeat(4 * chunk) + "\n";
  check(long + example, 0, /PASS/);
  check("diagnostic containing gmstack-verify/v1 " + long + example, 0, /PASS/);
  check(example.replace(arch, arch + "\r\r"), 1, /arch/);
  check("progress\r" + example.slice(example.indexOf(marker)) + example, 1, /multiple/i);
  check(example + long + example, 1, /exceeds|multiple/i);
  check(example + long, 1, /exceeds|unexpected/i);
  check(long + example.replace(arch, ""), 1, /arch/i);
  check("gmstack-verify/" + long + example, 1, /exceeds/i);
});

test("log benchmark exercises CLI paths and evidence hashing in fresh processes and refuses an empty trial", () => {
  const bench = fileURLToPath(new URL("../scripts/bench-logs.mjs", import.meta.url));
  const r = spawnSync(process.execPath, [bench, "1", "1"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const { samples } = JSON.parse(r.stdout);
  for (const name of ["check-report", "compare-logs", "scan-log"]) {
    assert.equal(samples[name].length, 1);
    assert.ok(samples[name][0].peakKiB > 0);
    assert.ok(samples[name][0].cpuMs >= 0);
  }
  assert.notEqual(spawnSync(process.execPath, [bench, "1", "0"]).status, 0);
});

test("a split progress line cannot conceal a second report or manufacture a marker", async () => {
  const { readReport } = await import("../skills/verify/scripts/log-reader.mjs");
  const { reportProblem } = await import("../skills/verify/scripts/report.mjs");
  const table = example.slice(example.indexOf(marker));
  for (const separator of ["\r", "\u2028", "\u2029", " "]) {
    for (const offset of [-64, -20, -5, -2, -1, 0, 1, 20, 3 * 65536 - 1, 3 * 65536 + 17]) {
      const start = "x".repeat(65536 + offset) + separator + table;
      for (const log of [start, start + table]) {
        const read = readReport(Buffer.from(log));
        assert.equal(read.problem ?? reportProblem(marker, read.output), reportProblem(marker, log));
      }
    }
  }
});

test("marker overlap never duplicates bytes in the digest or a streamed report", async t => {
  const { createHash } = await import("node:crypto");
  const { scanLog } = await import("../skills/gm/scripts/journal.mjs");
  const { cwd } = fixture(t);
  const file = join(cwd, "markers.log");
  const size = 65536;
  const long = "start" + "🌱".repeat(size / 2) + "end";
  const bytes = Buffer.from("a".repeat(size - 2) + "测试" + long + "\n" + "b".repeat(size) + example);
  const hash = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(file, bytes);
  for (const needle of ["测", "测试", long, long + "!", "b", "b".repeat(size + 1), marker, "absent"]) {
    for (const source of [file, bytes]) {
      const parts = [];
      const result = scanLog(source, needle, { visit: chunk => parts.push(Buffer.from(chunk)) });
      assert.deepEqual(result, { matched: bytes.includes(needle), hash });
      assert.deepEqual(Buffer.concat(parts), bytes);
    }
  }
});

test("standalone checks can omit the file digest and still validate every diagnostic byte", async t => {
  const { createHash } = await import("node:crypto");
  const { inspectDelivery } = await import("../skills/verify/scripts/delivery-report.mjs");
  const { detailedReport } = await import("../skills/verify/scripts/detailed-report.mjs");
  const { steps } = await import("../skills/verify/scripts/report.mjs");
  const { cwd } = fixture(t);
  const content = "a".repeat(4 * 65536) + "\rprogress 🌏" + "b".repeat(3 * 65536);
  const headers = steps.map(step => "===== " + step + ": " + (step === "build" ? "SKIPPED (none)" : "check") +
    (step === "test" ? "\r\n" + content : ""));
  const bytes = Buffer.from(headers.join("\r\n") + "\r\n" + example.slice(example.indexOf(marker)));
  assert.equal(inspectDelivery(cwd, bytes, { requirePolicy: true }).hash, undefined);
  const check = detailedReport(bytes, { digest: false });
  assert.equal(check.hash, undefined);
  assert.equal(check.rows.test.output, createHash("sha256").update("\n" + content).digest("hex"));
  let observed = "";
  const report = detailedReport(bytes, { observe(stage, text) {
    if (stage === steps.indexOf("test") + 1) observed += text;
  } });
  assert.equal(Buffer.from(observed, "latin1").toString(), content);
  assert.deepEqual(check.rows, report.rows);
  assert.equal(report.hash, createHash("sha256").update(bytes).digest("hex"));
});
