import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const countScript = fileURLToPath(new URL("../skills/checklist/scripts/count.mjs", import.meta.url));
const gateScript = fileURLToPath(new URL("../skills/checklist/scripts/gate.mjs", import.meta.url));
const candidateScript = fileURLToPath(new URL("../skills/gm/scripts/candidate.mjs", import.meta.url));
const required = ["GATE-01", "GATE-02", "GATE-03", "GATE-04", "GATE-05", "GATE-06"];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "gm-gate-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function checklist(statuses = {}) {
  const rows = required.map((id) =>
    `| ${id} | ${id} requirement | Yes | ${statuses[id] ?? "PASS"} | 2026-12-01 · README.md:1 | @owner |`);
  return [
    "# CHECKLIST",
    "",
    "## Release gate — GATE",
    "",
    "| ID | Item | Blocking | Status | Evidence (with date/commit) | Owner |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

function run(script, cwd, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

function gate(root, ...args) {
  const result = run(gateScript, root, ["--json", ...args]);
  assert.ok(result.stdout, result.stderr);
  return { status: result.status, ...JSON.parse(result.stdout) };
}

function git(root, ...args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
}

function withEvidence(t, { content = checklist(), commit = true } = {}) {
  const host = fixture(t);
  const root = join(host, "worktree");
  mkdirSync(root);
  writeFileSync(join(root, "CHECKLIST.md"), content);
  writeFileSync(join(root, "README.md"), "Fixture evidence\n");
  git(root, "init", "-q");
  if (commit) {
    git(root, "add", ".");
    git(root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-qm", "Baseline");
  }
  const candidateResult = run(candidateScript, root);
  assert.equal(candidateResult.status, 0, candidateResult.stderr);
  const candidate = candidateResult.stdout.trim();
  const path = join(host, "gate.json");
  const logPath = join(host, "verify.log");
  const command = [process.execPath, "-e", "console.log('Fixture verification completed')"];
  const observed = spawnSync(command[0], command.slice(1), { cwd: root });
  assert.ifError(observed.error);
  writeFileSync(logPath, observed.stdout);
  const digest = "sha256:" + createHash("sha256").update(observed.stdout).digest("hex");
  const evidence = {
    version: 1,
    verify: {
      candidate,
      source: { kind: "ci", reference: "fixture-ci:checks/42" },
      runId: "checks/42",
      command,
      exitCode: observed.status,
      log: { path: "verify.log", digest },
    },
    review: {
      candidate,
      source: { kind: "host", reference: "fixture-host:reviews/77" },
      verifyRunId: "checks/42",
      verifyLogDigest: digest,
      identities: { source: "fixture-host", authors: ["implementer"], reviewer: "reviewer" },
      verdict: "pass",
      blockingFindings: [],
      gates: Object.fromEntries(required.map((id) => [id, { verdict: "pass", reference: `fixture-host:reviews/77#${id}` }])),
    },
  };
  function judge() {
    writeFileSync(path, JSON.stringify(evidence));
    return gate(host, "--root", root, "--evidence", path);
  }
  return { root, path, logPath, evidence, judge };
}

function blockedBy(judged, id, reason) {
  assert.equal(judged.status, 1);
  assert.equal(judged.verdict, "not_releasable");
  assert.ok(judged.blockers.some((blocker) => blocker.id === id && reason.test(blocker.reason)), JSON.stringify(judged));
}

test("an open GATE-03 still counts successfully and blocks the release CLI", (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "CHECKLIST.md"), checklist({ "GATE-03": "BLOCKED" }));
  const counted = run(countScript, root);
  assert.equal(counted.status, 0, counted.stderr);
  assert.match(counted.stdout, /Release verdict: NOT RELEASABLE.*GATE-03/);
  const judged = gate(root);
  assert.equal(judged.status, 1);
  assert.equal(judged.verdict, "not_releasable");
  assert.ok(judged.blockers.some(({ id }) => id === "GATE-03"));
});

test("PASS rows alone never establish a release verdict", (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "CHECKLIST.md"), checklist());
  const judged = gate(root);
  assert.equal(judged.status, 1);
  assert.ok(judged.blockers.some(({ id }) => id === "EVIDENCE"));
});

test("no checklist produces a completed negative decision", (t) => {
  blockedBy(gate(fixture(t)), "CHECKLIST", /No CHECKLIST.md/);
});

test("the checklist CLI rejects malformed input while the gate blocks malformed rows", (t) => {
  const root = fixture(t);
  const invalid = checklist().replace("2026-12-01 · README.md:1", "done");
  writeFileSync(join(root, "CHECKLIST.md"), invalid);
  const counted = run(countScript, root);
  assert.equal(counted.status, 1);
  assert.match(counted.stdout, /GATE-01 is PASS but its evidence has no date or commit/);
  blockedBy(gate(root), "CHECKLIST", /GATE-01.*no date/);
});

test("dates alone in gate rows do not count as evidence", (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "CHECKLIST.md"), checklist().replace("2026-12-01 · README.md:1", "2026-12-01 · done"));
  blockedBy(gate(root), "GATE-01", /PASS requires/);
});

test("a required gate row in a Markdown example cannot stand in for the live row", (t) => {
  const root = fixture(t);
  const markdown = checklist().replace(/^\| GATE-06.*$/m, "") + "\n```markdown\n" + checklist() + "```\n";
  writeFileSync(join(root, "CHECKLIST.md"), markdown);
  blockedBy(gate(root), "GATE-06", /is missing/);
});

test("an open project-declared blocking gate is enforced", (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "CHECKLIST.md"),
    checklist() + "| GATE-07 | Project release policy | Yes | BLOCKED | waiting on owner | @owner |\n");
  blockedBy(gate(root), "GATE-07", /BLOCKED/);
});

test("required gate rows cannot be demoted through their Blocking cell", (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "CHECKLIST.md"), checklist().replace("GATE-01 requirement | Yes", "GATE-01 requirement | No"));
  blockedBy(gate(root), "GATE-01", /must be marked Blocking/);
});

test("verified evidence and independent review for the current candidate allow release", (t) => {
  const content = checklist() + "| GATE-07 | Rollback plan | No | BLOCKED | pending | @owner |\n";
  const { judge, evidence } = withEvidence(t, { content });
  const judged = judge();
  assert.equal(judged.status, 0);
  assert.equal(judged.verdict, "releasable");
  assert.equal(judged.candidate, evidence.verify.candidate);
  assert.deepEqual(judged.blockers, []);
  assert.deepEqual(judged.nonBlocking, [{ id: "GATE-07", status: "BLOCKED" }]);
});

test("verify and review records go stale when an untracked source file is added", (t) => {
  const { root, judge } = withEvidence(t);
  assert.equal(judge().status, 0);
  writeFileSync(join(root, "new-source.mjs"), "export default 42;\n");
  const judged = judge();
  blockedBy(judged, "VERIFY", /different candidate/);
  blockedBy(judged, "REVIEW", /different candidate/);
});

test("an evidence file from an unspecified source does not supply an observed verify run", (t) => {
  const { judge, evidence } = withEvidence(t);
  evidence.verify.source.kind = "repository";
  blockedBy(judge(), "VERIFY", /trusted host or CI/);
});

test("an observed verify failure and a changed verify log both block", (t) => {
  const { judge, evidence, logPath } = withEvidence(t);
  evidence.verify.exitCode = 2;
  writeFileSync(logPath, "log was replaced\n");
  const judged = judge();
  blockedBy(judged, "VERIFY", /exited 2/);
  blockedBy(judged, "VERIFY", /differs from the recorded digest/);
});

test("an otherwise passing candidate needs an independent review record", (t) => {
  const { judge, evidence } = withEvidence(t);
  delete evidence.review;
  blockedBy(judge(), "REVIEW", /independent review record/i);
});

test("self-review is rejected even if the identity has different letter case", (t) => {
  const { judge, evidence } = withEvidence(t);
  evidence.review.identities.reviewer = " Implementer ";
  blockedBy(judge(), "REVIEW", /one of the candidate authors/);
});

test("a review must cover the exact verify output and every required gate", (t) => {
  const { judge, evidence } = withEvidence(t);
  evidence.review.verifyLogDigest = "sha256:" + "0".repeat(64);
  delete evidence.review.gates["GATE-03"];
  const judged = judge();
  blockedBy(judged, "REVIEW", /reference the current verify run/);
  blockedBy(judged, "GATE-03", /confirm this blocking gate/);
});

test("an otherwise eligible candidate with no baseline is blocked", (t) => {
  const { judge } = withEvidence(t, { commit: false });
  blockedBy(judge(), "GATE-03", /No baseline commit/);
});

test("a supplied evidence file with invalid JSON and invalid CLI arguments return 2", (t) => {
  const { root, path } = withEvidence(t);
  writeFileSync(path, "{");
  for (const judged of [gate(root, "--evidence", path), gate(root, "--unknown")]) {
    assert.equal(judged.status, 2);
    assert.equal(judged.verdict, "indeterminate");
  }
});
