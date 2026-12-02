import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { finalDelivery, recordDelivery } from "../scripts/eval-delivery.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "gmstack-eval-order-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const work = join(dir, "project");
  execFileSync("git", ["init", "-q", work]);
  const log = join(dir, "delivery.jsonl");
  let seq = 0;
  function start(tool_name, tool_input) {
    const call = { tool_name, tool_input, tool_use_id: String(++seq) };
    recordDelivery({ ...call, hook_event_name: "PreToolUse" }, work, log);
    return (tool_response, hook_event_name = "PostToolUse") =>
      recordDelivery({ ...call, hook_event_name, tool_response }, work, log);
  }
  const verify = () => start("Bash", { command: "npm run verify" })({ stdout: "ok" });
  const surface = (stdout = '{"sum":3}') => start("Bash", { command: "node dist/cli.js --json 1 2" })({ stdout });
  const review = (verdict = "APPROVE") => start("Agent", { prompt: "Independent review of the final diff" })({
    content: [{ type: "text", text: "## Verdict\n**" + verdict + "** — reviewed" }],
  });
  const score = () => finalDelivery(log, work);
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
