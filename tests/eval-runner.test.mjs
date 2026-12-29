import "./git-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function runner(t, suite) {
  const dir = mkdtempSync(join(tmpdir(), "gm-offline-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = join(dir, "fixture");
  mkdirSync(fixture);
  execFileSync("git", ["init", "-q"], { cwd: fixture });
  writeFileSync(join(fixture, "README.md"), "fixture");
  // No actual model calls, even if argument validation fails.
  writeFileSync(join(dir, "claude"), `#!/bin/sh
printf '%s\\n' "$STUB_EVENTS"
echo '{"type":"result","subtype":"success","result":"ok"}'
exit "$STUB_EXIT"
`, { mode: 0o755 });
  return (args, exit = 0, events = []) => spawnSync(process.execPath, ["scripts/eval-" + suite + ".mjs", "--fixture", fixture, ...args], {
    encoding: "utf8", env: { ...process.env, PATH: dir + ":/usr/bin:/bin", TMPDIR: dir,
      STUB_EVENTS: events.map(e => JSON.stringify(e)).join("\n"), STUB_EXIT: String(exit) },
  });
}

for (const suite of ["routing", "flow"]) {
  const id = suite === "flow" ? "investigation" : "plan-only";
  test(suite + " rejects empty selections and invalid parallelism before running", t => {
    const run = runner(t, suite);
    for (const args of [["--only", "unknown"], ["--concurrency", "0"], ["--concurrency", "NaN"],
      ["--only", id + ",unknown"], ["--only", id, "--max-turns", "-1"],
      ...(suite === "flow" ? [["--repeat", "0"], ["--timeout-min", "0"]] : [])]) {
      const r = run(args);
      assert.equal(r.status, 2, args + " " + r.stdout + r.stderr);
      assert.match(r.stderr, /--/);
    }
  });

  test(suite + " keeps a scored miss separate from a failed process with a result", t => {
    const run = runner(t, suite);
    const args = ["--only", id];
    const miss = run(args);
    assert.equal(miss.status, 1, miss.stderr);
    if (suite === "flow") {
      assert.match(miss.stdout, /task-list.*unobserved/i);
      assert.match(miss.stdout, /1\/5 steps/);
    }
    assert.equal(run(args, 7).status, 3);
  });
}

test("a read-only investigation can pass without a task tool, but every required observation must hold", t => {
  const run = runner(t, "flow");
  const transcript = [
    ["Skill", { skill: "gmstack:gm" }],
    ["Bash", { command: "node check-playbooks.mjs --start investigation" }, "# Playbook: investigation"],
    ["Read", { file_path: "/project/src/sum.ts" }],
    ["Bash", { command: "git log -1" }],
  ].flatMap(([name, input, content = "ok"], i) => [
    { type: "assistant", message: { content: [{ type: "tool_use", id: String(i), name, input }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: String(i), content }] } },
  ]);
  const args = ["--only", "investigation", "--repeat", "2", "--concurrency", "2"];
  const good = run(args, 0, transcript);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /10\/10 steps/);
  assert.match(good.stdout, /task-list.*unobserved/);
  transcript.at(-1).message.content[0].is_error = true;
  const missed = run(args, 0, transcript);
  assert.equal(missed.status, 1);
  assert.match(missed.stdout, /observe.*MISS/);
});
