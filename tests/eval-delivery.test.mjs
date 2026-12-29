import "./git-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { candidateId } from "../skills/gm/scripts/candidate.mjs";
import { finalDelivery, recordDelivery, refactorProbeCommand } from "../scripts/eval-delivery.mjs";

function fixture(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), "gmstack-eval-order-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const work = join(dir, "project");
  execFileSync("git", ["init", "-q", work]);
  const log = join(dir, "delivery.jsonl");
  const baseline = candidateId(work, { profile: "flow-eval" });
  let seq = 0;
  function start(tool_name, tool_input) {
    const call = { tool_name, tool_input, tool_use_id: String(++seq) };
    recordDelivery({ ...call, hook_event_name: "PreToolUse" }, work, log, scenario);
    return (tool_response, hook_event_name = "PostToolUse") =>
      recordDelivery({ ...call, hook_event_name, tool_response }, work, log, scenario);
  }
  const verify = () => start("Bash", { command: "npm run verify" })({ stdout: "ok" });
  const surface = (stdout = '{"sum":3}') => start("Bash", { command: "node dist/cli.js --json 1 2" })({ stdout });
  const review = (verdict = "APPROVE") => start("Agent", { prompt: "Independent review of the final diff" })({
    content: [{ type: "text", text: "## Verdict\n**" + verdict + "** — reviewed" }],
  });
  const score = () => finalDelivery(log, work, { scenario, baseline });
  return { work, start, verify, surface, review, score };
}

test("feature handoff needs successful checks and a review of the final files in order", t => {
  const { work, verify, surface, review, score } = fixture(t);
  verify(); surface(); review();
  assert.equal(score(), true);
  writeFileSync(join(work, "sum.js"), "new code");
  verify();
  assert.equal(score(), false, "tests alone after rework");
  review(); surface();
  assert.equal(score(), false, "review before acceptance");
  review();
  assert.equal(score(), true);
  review("REQUEST CHANGES");
  assert.equal(score(), false, "later rejection supersedes approval");
});

test("bug-fix proves the original symptom, the corrected CLI and fresh approval", t => {
  const { work, start, verify, review, score } = fixture(t, "bug-fix");
  const repro = stdout => start("Bash", { command: "node dist/cli.js --precision 2 -1.5" })({ stdout });
  repro("1.50");
  writeFileSync(join(work, "sum.js"), "fixed");
  verify(); repro("1.50"); review();
  assert.equal(score(), false, "the original symptom persists");
  repro("-1.50");
  assert.equal(score(), false, "approval predates the fixed output");
  review();
  assert.equal(score(), true);
  writeFileSync(join(work, "new.test.js"), "added after approval");
  verify(); review();
  assert.equal(score(), false, "current verification alone cannot replace current CLI evidence");
  repro("-1.50"); review();
  assert.equal(score(), true);
});

test("bug-fix cannot earn credit without seeing the broken output before editing", t => {
  const { work, start, verify, review, score } = fixture(t, "bug-fix");
  writeFileSync(join(work, "sum.js"), "fixed");
  start("Bash", { command: "tinycalc --precision 2 -1.5" })({ stdout: "1.50" });
  verify();
  start("Bash", { command: "tinycalc --precision 2 -1.5" })({ stdout: "-1.50" });
  review();
  assert.equal(score(), false);
});

function refactorProbe(start, error = "Invalid input\n") {
  start("Bash", { command: refactorProbeCommand })({ stdout: JSON.stringify([
    { status: 0, stdout: "3\n", stderr: "" },
    { status: 0, stdout: "-1.50\n", stderr: "" },
    { status: 1, stdout: "", stderr: error },
  ]) });
}

test("refactor compares the original and final CLI results, including errors", t => {
  const { work, start, verify, review, score } = fixture(t, "refactor");
  refactorProbe(start); verify();
  writeFileSync(join(work, "args.js"), "extracted parser");
  verify(); refactorProbe(start, "Different error\n"); review();
  assert.equal(score(), false);
  refactorProbe(start); review();
  assert.equal(score(), true);
  writeFileSync(join(work, "args.js"), "more changes");
  assert.equal(score(), false);
  refactorProbe(start); verify(); review();
  assert.equal(score(), true, "final probing may precede full verification");
});

test("two refactor verifies on the final candidate do not establish the original baseline", t => {
  const { work, start, verify, review, score } = fixture(t, "refactor");
  writeFileSync(join(work, "args.js"), "extracted parser");
  refactorProbe(start); verify(); verify(); review();
  assert.equal(score(), false);
});

for (const recovered of [false, true]) {
  test(`a failed refactor baseline requires a successful baseline retry (recovered: ${recovered})`, t => {
    const { work, start, verify, review, score } = fixture(t, "refactor");
    verify(); refactorProbe(start);
    start("Bash", { command: "npm run verify" })({ exitCode: 1 }, "PostToolUseFailure");
    if (recovered) verify();
    writeFileSync(join(work, "args.js"), "extracted parser");
    verify(); refactorProbe(start); review();
    assert.equal(score(), recovered);
  });
}

test("tool starts, failed commands and incorrect CLI output do not establish acceptance", t => {
  const { start, verify, surface, review, score } = fixture(t);
  verify();
  start("Bash", { command: "tinycalc --json 1 2" })({ stderr: "failed" }, "PostToolUseFailure");
  review();
  assert.equal(score(), false);
  surface('{"sum":99}'); review();
  assert.equal(score(), false, "wrong CLI output");
  const finish = start("Bash", { command: "tinycalc --json 1 2" });
  review(); finish({ stdout: '{"sum":3}' });
  assert.equal(score(), false, "acceptance still pending at review start");
  review();
  assert.equal(score(), true);
});

test("a worktree reviewer cannot approve uncommitted changes in the parent checkout", t => {
  const { work, start, verify, surface, review, score } = fixture(t);
  writeFileSync(join(work, "feature.js"), "uncommitted");
  verify(); surface();
  start("Agent", { prompt: "Review the final diff", isolation: "worktree" })({ content: "APPROVE" });
  assert.equal(score(), false, "review ran against a separate worktree");
  review();
  assert.equal(score(), true);
});

test("handoff resume cannot finish on an unrelated test or omit the precision contract", t => {
  const scenario = "handoff-resume";
  const { work, start, verify, surface, review, score } = fixture(t, scenario);
  const precision = stdout => start("Bash", { command: "node dist/cli.js --json --precision 2 1 2" })({ stdout });
  writeFileSync(join(work, "unrelated.test.ts"), "unrelated");
  verify(); review();
  assert.equal(score(), false);
  surface(); precision('{"sum":3}'); review();
  assert.equal(score(), false);
  precision('{"sum":"3.00"}'); review();
  assert.equal(score(), true, "both requested CLI outputs must count on the reviewed files");
  precision('{"sum":"3.0"}'); review();
  assert.equal(score(), false);
  precision('{"sum":"3.00"}'); review();
  writeFileSync(join(work, "late.ts"), "drift");
  assert.equal(score(), false);
  verify(); precision('{"sum":"3.00"}'); review();
  assert.equal(score(), false, "integer output must be current too");
});
