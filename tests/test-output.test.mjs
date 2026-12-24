import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, statSync } from "node:fs";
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
