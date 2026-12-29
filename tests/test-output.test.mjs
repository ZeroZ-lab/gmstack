import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/verify/scripts/test-output.mjs", import.meta.url));

function run(t, args, exit = 0) {
  const result = spawnSync(process.execPath, [cli, "--", ...args], { encoding: "utf8" });
  assert.equal(result.status, exit, result.stderr);
  const info = JSON.parse(result.stderr);
  t.after(() => rmSync(info.log, { force: true }));
  assert.equal(info.exit, exit);
  if (process.platform !== "win32") assert.equal(statSync(info.log).mode & 0o077, 0);
  return { output: result.stdout, log: readFileSync(info.log, "utf8") };
}

const print = (text, exit = 0) => [process.execPath, "-e",
  'process.stdout.write(process.argv[1]); process.exitCode = Number(process.argv[2])', text, String(exit)];

test("spec output keeps totals, warnings and skips while the private log keeps every line", t => {
  const pass = "✔ normal case (1.25ms)\n";
  const rest = "warning: slow\n﹣ pending (0.1ms) # SKIP\nℹ tests 2\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 1\nℹ todo 0\nℹ duration_ms 10\n";
  const { output, log } = run(t, print(pass + rest));
  assert.equal(log, pass + rest);
  assert.equal(output, rest);
});

test("TAP removes only ordinary matching success blocks and keeps diagnostic YAML and TODOs", t => {
  const pass = "# Subtest: normal\nok 1 - normal\n  ---\n  duration_ms: 0.3\n  type: 'test'\n  ...\n";
  const rest = "# warning\n# Subtest: diagnostic\nok 2 - diagnostic\n  ---\n  message: keep\n  ...\n" +
    "# Subtest: future\nok 3 - future # TODO later\n1..3\n# tests 3\n# suites 0\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 1\n# duration_ms 2\n";
  const head = "TAP version 13\n";
  const { output, log } = run(t, print(head + pass + rest));
  assert.equal(log, head + pass + rest);
  assert.equal(output, head + rest);
});

test("failures retain merged diagnostics and the actual exit even with passing lines", t => {
  const command = [process.execPath, "-e",
    'const fs = require("node:fs"); fs.writeSync(1, "✔ early (1ms)\\n"); fs.writeSync(2, "fatal\\n"); process.exitCode = 37'];
  const { output, log } = run(t, command, 37);
  assert.equal(output, "✔ early (1ms)\nfatal\n");
  assert.equal(log, output);
});

test("unrecognized or incomplete output stays intact and missing commands fail", t => {
  const text = "✔ keep (2ms)\nℹ pass 1\nℹ fail 0\n";
  assert.equal(run(t, print(text)).output, text);
  assert.match(run(t, ["gmstack-absent-test-binary"], 127).output, /ENOENT/);
  assert.equal(spawnSync(process.execPath, [cli, "--"]).status, 2);
});

test("a failed command cannot hide passing lines behind a successful-looking summary", t => {
  const text = "✔ keep (1ms)\nℹ tests 1\nℹ suites 0\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 10\n";
  assert.equal(run(t, print(text, 1), 1).output, text);
  assert.equal(run(t, print(text.replace("pass 1", "pass 2"))).output, text.replace("pass 1", "pass 2"));
  if (process.platform !== "win32") {
    run(t, [process.execPath, "-e", 'process.kill(process.pid, "SIGTERM")'], 143);
  }
});

function large(t, program) {
  const result = spawnSync(process.execPath, ["--max-old-space-size=32", cli, "--", process.execPath, "-e", program],
    { maxBuffer: 32 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr.toString().slice(-250));
  const info = JSON.parse(result.stderr);
  t.after(() => rmSync(info.log, { force: true }));
  assert.equal(info.exit, 0);
  return { output: result.stdout, log: info.log };
}

test("large successful spec and TAP logs keep warnings and exact originals within a small heap", t => {
  for (const tap of [false, true]) {
    const prefix = tap ? "#" : "ℹ";
    const head = tap ? "TAP version 13\r\n" : "";
    const pass = tap ? "# Subtest: café\r\nok 1 - café\r\n  ---\r\n  duration_ms: 0.3\r\n  type: 'test'\r\n  ...\r\n"
      : "✔ 计算总数 🧮 (2.125ms)\r\n";
    const count = tap ? 120000 : 360000;
    const alert = "warning: 慢\r\n";
    const totals = ["tests " + count, "pass " + count, "fail 0", "cancelled 0", "skipped 0", "todo 0", "duration_ms 2"]
      .map(line => prefix + " " + line).join("\r\n");
    const program = [
      'const write = text => require("node:fs").writeFileSync(1, text);',
      "write(" + JSON.stringify(head) + ");",
      "const batch = " + JSON.stringify(pass) + ".repeat(" + count / 200 + ");",
      "for (let i=0; i<100; i++) write(batch);",
      "write(" + JSON.stringify(alert) + ");",
      "for (let i=0; i<100; i++) write(batch);",
      "write(" + JSON.stringify(totals) + ");",
    ].join("\n");
    const { output, log } = large(t, program);
    assert.equal(statSync(log).size, Buffer.byteLength(head + alert + totals) + count * Buffer.byteLength(pass));
    assert.ok(statSync(log).size > 8 * 1024 * 1024);
    assert.ok(output.length < 512, "expected a compact result, got " + output.length + " bytes");
    assert.equal(output.toString(), head + alert + totals);
  }
});

test("an invalid byte at the end of a large run preserves every original byte", t => {
  const { output, log } = large(t, [
    'const fs = require("node:fs");',
    'fs.writeFileSync(1, "✔ a passing test (1.1ms)\\n".repeat(360000));',
    'fs.writeFileSync(1, Buffer.from([0xed, 0xa0, 0x80, 0x0a]));',
    'fs.writeFileSync(1, "ℹ pass 360000\\nℹ fail 0\\nℹ cancelled 0\\nℹ skipped 0\\nℹ todo 0\\nℹ duration_ms 1\\n");',
  ].join("\n"));
  assert.ok(output.length > 8 * 1024 * 1024);
  assert.ok(output.equals(readFileSync(log)));
});

test("conflicting outcomes, extra summaries and TAP directives remain visible", t => {
  const passing = "✔ initial case (0.7ms)\n";
  const totals = "ℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 1\n";
  const tap = "TAP version 13\n# Subtest: case # SKIP\nok 1 - case # SKIP\n  ---\n  duration_ms: 0.1\n  ...\n";
  for (const text of ["✖ broken (1ms)\n" + passing + totals, passing + totals + totals,
    "not ok 1 - failed\n" + passing + totals, tap + totals.replaceAll("ℹ", "#")]) {
    assert.equal(run(t, print(text)).output, text);
  }
});

test("sparse warnings and long diagnostics replay in order without restarting the child", t => {
  const cwd = mkdtempSync(join(tmpdir(), "gm-output-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const path = join(cwd, "runs");
  const warning = "warning: retained text 警告\n";
  const totals = "ℹ tests 1200000\nℹ pass 1200000\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 1.2\n";
  const { output } = large(t, [
    'const fs = require("node:fs");',
    'fs.appendFileSync(' + JSON.stringify(path) + ', "run\\n");',
    'const batch = "✔ a passing test (1.1ms)\\n".repeat(2400);',
    'for (let i = 0; i < 500; i++) {',
    '  fs.writeFileSync(1, batch);',
    '  fs.writeFileSync(1, ' + JSON.stringify(warning) + ');',
    '}',
    'fs.writeFileSync(1, "x".repeat(1000000) + "✔ inside a warning (1ms)\\r\\n");',
    'fs.writeFileSync(1, ' + JSON.stringify(totals) + ');',
  ].join("\n"));
  assert.equal(readFileSync(path, "utf8"), "run\n");
  assert.ok(output.equals(Buffer.from(warning.repeat(500) + "x".repeat(1000000) + "✔ inside a warning (1ms)\r\n" + totals)));
});

test("inconsistent test totals and a late TAP bailout force raw output", t => {
  const spec = "✔ test (1.2ms)\nℹ tests 2\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 3\n";
  const tap = "TAP version 13\n# Subtest: simple\nok 1 - simple\n  ---\n  duration_ms: 1.1\n  ...\nBail out! unexpected\n" +
    "# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 3\n";
  for (const text of [spec, tap]) assert.equal(run(t, print(text)).output, text);
});

test("large non-Node output is passed through byte for byte", t => {
  const { log, output } = large(t, 'process.stdout.write("✔ keep (1.2ms)\\n".repeat(90000) + "completed")');
  assert.ok(output.equals(readFileSync(log)));
});
