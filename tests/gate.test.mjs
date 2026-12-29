import "./git-env.mjs";
import { checklistBody } from "./checklist-fixture.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
    checklistBody(),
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
  return result.stdout.trim();
}

function withEvidence(t, { content = checklist(), commit = true, entry, setup } = {}) {
  const host = fixture(t);
  const root = join(host, "worktree");
  mkdirSync(root);
  writeFileSync(join(root, "CHECKLIST.md"), content);
  writeFileSync(join(root, "README.md"), "Fixture evidence\n");
  if (entry) {
    mkdirSync(join(root, "scripts"));
    writeFileSync(join(root, "scripts/verify.sh"), entry);
  }
  setup?.(root);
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

test("the checklist CLI reads piped input when passed a dash", (t) => {
  const root = fixture(t);
  const result = spawnSync(process.execPath, [countScript, "-"], {
    cwd: root,
    encoding: "utf8",
    input: checklist({ "GATE-03": "BLOCKED" }),
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /[|] PASS [|] 5 [|]/);
  assert.match(result.stdout, /[|] BLOCKED [|] 1 [|]/);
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
  const counted = run(countScript, root);
  assert.equal(counted.status, 0, counted.stderr);
  assert.match(counted.stdout, /Release verdict: NOT RELEASABLE.*GATE-07/);
});

test("count respects project Blocking cells even after escaped pipes", (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "CHECKLIST.md"), checklist() +
    "| GATE-07 | Check A \\| B | yEs | FAIL | missing | @owner |\n" +
    "| GATE-08 | Optional | No | BLOCKED | pending | @owner |\n");
  const counted = run(countScript, root);
  assert.equal(counted.status, 0, counted.stdout);
  assert.match(counted.stdout, /Release verdict: NOT RELEASABLE.*GATE-07$/m);
});

test("required gate rows cannot be demoted through their Blocking cell", (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "CHECKLIST.md"), checklist().replace("GATE-01 requirement | Yes", "GATE-01 requirement | No"));
  blockedBy(gate(root), "GATE-01", /must be marked Blocking/);
});

test("count and release ignore example gates in fenced Markdown", (t) => {
  const root = fixture(t);
  const example = checklist() + "| GATE-07 | Example | Yes | BLOCKED | pending | @owner |\n";
  writeFileSync(join(root, "CHECKLIST.md"), checklist() + "\n~~~md\n" + example + "~~~\n");
  const counted = run(countScript, root);
  assert.equal(counted.status, 0, counted.stdout);
  assert.match(counted.stdout, /Release verdict: blocking gate items all PASS/);
  assert.ok(!gate(root).blockers.some(({ id }) => id === "GATE-07"));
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
  writeFileSync(path, "PRIVATE_SAMPLE invalid");
  const invalid = gate(root, "--evidence", path);
  assert.match(invalid.blockers[0].reason, /Invalid JSON.*evidence/);
  assert.doesNotMatch(JSON.stringify(invalid), /PRIVATE/);
  writeFileSync(path, "{");
  for (const judged of [gate(root, "--evidence", path), gate(root, "--unknown")]) {
    assert.equal(judged.status, 2);
    assert.equal(judged.verdict, "indeterminate");
  }
});

function portableEvidence(t) {
  const { root, path, evidence } = withEvidence(t);
  const profile = "node-toolchain-and-lockfile-v1";
  const context = "project:release/main:baseline/42";
  const commit = git(root, "rev-parse", "HEAD");
  function identify(worktree, conditions = profile) {
    const result = run(candidateScript, worktree, ["--profile", conditions]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  const candidate = identify(root);
  Object.assign(evidence.verify, { candidate, profile });
  Object.assign(evidence.review, { candidate, commit, context });
  function judge(worktree = root, conditions = profile, expectedContext = context) {
    writeFileSync(path, JSON.stringify(evidence));
    return gate(root, "--root", worktree, "--profile", conditions, "--review-context", expectedContext, "--evidence", path);
  }
  return { root, path, evidence, profile, context, commit, identify, judge };
}

test("portable evidence releases the same commit from an attached or detached checkout", (t) => {
  const { root, path, commit, evidence, judge } = portableEvidence(t);
  const detached = join(dirname(path), "detached");
  git(root, "worktree", "add", "--quiet", "--detach", detached, commit);
  mkdirSync(join(detached, ".gmstack/reports"), { recursive: true });
  writeFileSync(join(detached, ".gmstack/reports/result.log"), "result");
  mkdirSync(join(detached, "reports"));
  writeFileSync(join(detached, "reports", "verify-output.log"), "Untracked verification output\n");
  for (const checkout of [root, detached]) {
    const judged = judge(checkout);
    assert.equal(judged.status, 0, JSON.stringify(judged));
    assert.equal(judged.candidate, evidence.verify.candidate);
    assert.equal(judged.commit, commit);
  }
});

test("portable verify may carry across equivalent commits but release needs a review of the new commit", (t) => {
  const { root, evidence, identify, judge } = portableEvidence(t);
  git(root, "-c", "user.name=Second", "-c", "user.email=second@example.test", "commit", "--allow-empty", "-qm", "Same tree");
  assert.equal(identify(root), evidence.verify.candidate);
  const judged = judge();
  blockedBy(judged, "REVIEW", /current release commit/);
  assert.ok(!judged.blockers.some(({ id }) => id === "VERIFY"));

  evidence.review.commit = git(root, "rev-parse", "HEAD");
  evidence.review.identities.authors.push("second-author");
  assert.equal(judge().status, 0);
});

test("changed verification conditions or review context require matching portable evidence", (t) => {
  const { root, profile, judge } = portableEvidence(t);
  const reconfigured = judge(root, "different-verification-conditions");
  blockedBy(reconfigured, "VERIFY", /different candidate/);
  blockedBy(reconfigured, "VERIFY", /expected verification profile/);
  blockedBy(judge(root, profile, "project:other-pr:baseline/42"), "REVIEW", /expected review context/);
});

test("portable release rejects dirty source even with evidence for that content", (t) => {
  const { root, evidence, identify, judge } = portableEvidence(t);
  writeFileSync(join(root, "README.md"), "Changed source\n");
  const judged = judge();
  blockedBy(judged, "VERIFY", /different candidate/);
  blockedBy(judged, "CANDIDATE", /clean checkout/);
  evidence.verify.candidate = evidence.review.candidate = identify(root);
  blockedBy(judge(), "CANDIDATE", /clean checkout/);
  git(root, "update-index", "--assume-unchanged", "README.md");
  blockedBy(judge(), "CANDIDATE", /clean checkout/);
});

test("portable release checks executable bits even when checkout config ignores them",
  { skip: process.platform === "win32" }, (t) => {
    const { root, evidence, identify, judge } = portableEvidence(t);
    git(root, "config", "core.filemode", "false");
    chmodSync(join(root, "README.md"), 0o755);
    evidence.verify.candidate = evidence.review.candidate = identify(root);
    blockedBy(judge(), "CANDIDATE", /clean checkout/);
  });

test("portable gate requires a host-supplied context and the portable evidence bindings", (t) => {
  const { root, path, profile, evidence, judge } = portableEvidence(t);
  const missingContext = gate(root, "--profile", profile, "--evidence", path);
  assert.equal(missingContext.status, 2);
  assert.match(missingContext.blockers[0].reason, /--profile and --review-context must be supplied together/);
  assert.equal(judge().status, 0);
  blockedBy(gate(root, "--evidence", path), "VERIFY", /different candidate/);
  delete evidence.verify.profile;
  delete evidence.review.commit;
  delete evidence.review.context;
  const judged = judge();
  blockedBy(judged, "VERIFY", /expected verification profile/);
  blockedBy(judged, "REVIEW", /current release commit/);
  blockedBy(judged, "REVIEW", /expected review context/);
});

test("even matching verify and review records cannot hide a detached blocker or missing check", t => {
  for (const [content, reason] of [
    [checklist() + "\n| GATE-11 | Sign-off | Yes | BLOCKED | pending | @ops |\n", /outside the release gate table/],
    [checklist().replace(/^\| QA-01.*$/m, ""), /QA-01/],
    [checklist().replace("NOT STARTED | pending", "PASS | 2026-01-01"), /PASS requires/],
  ]) {
    const { root, judge } = withEvidence(t, { content });
    const result = judge();
    assert.equal(result.verdict, "not_releasable");
    assert.ok(result.blockers.some(b => reason.test(b.reason)));
    const counted = run(countScript, root);
    assert.equal(counted.status, 1);
    assert.match(counted.stdout, /Release verdict: NOT RELEASABLE/);
    assert.doesNotMatch(counted.stdout, /blocking gate items all PASS/);
  }
});

test("a trusted zero exit and matching digest cannot mask missing or failed generated stages", t => {
  const renderer = fileURLToPath(new URL("../skills/init/scripts/render-verify.mjs", import.meta.url));
  const ok = ["true"];
  const config = {
    tier: "S", format: ok, lint: ok, typecheck: ok, build: null, test: ok,
    arch: ["sh", "-c", 'exit "$STATUS"'], "secret-scan": ok,
  };
  const preview = spawnSync(process.execPath, [renderer], { input: JSON.stringify(config), encoding: "utf8" });
  assert.equal(preview.status, 0, preview.stderr);
  const content = checklist().replace(checklistBody(), checklistBody("S")) +
    ["07", "09", "11"].map(id => `| GATE-${id} | Optional | No | NOT STARTED | pending | @owner |\n`).join("");
  const fixture = withEvidence(t, { content, entry: preview.stdout });
  blockedBy(fixture.judge(), "GATE-03", /missing verification report/i);
  function observe({ root, evidence, logPath, judge }, status) {
    const command = ["sh", "-c", "STATUS=" + status + " sh scripts/verify.sh; exit 0"];
    const result = spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const log = readFileSync(join(root, result.stdout.match(/^Log: (.+)$/m)[1]));
    writeFileSync(logPath, log);
    evidence.verify.command = command;
    evidence.verify.log.digest = evidence.review.verifyLogDigest =
      "sha256:" + createHash("sha256").update(log).digest("hex");
    return judge();
  }
  blockedBy(observe(fixture, 7), "GATE-03", /arch/);
  assert.equal(observe(fixture, 0).verdict, "releasable");
  blockedBy(observe(withEvidence(t, { entry: preview.stdout }), 0), "GATE-03", /tier/);
});

test("direct gate rejects unresolved release extensions even with passing evidence", t => {
  const { root, judge } = withEvidence(t);
  const dir = join(root, ".gmstack/playbooks");
  mkdirSync(dir, { recursive: true });
  // Keep evidence tied to the same candidate as we vary the extension.
  writeFileSync(join(root, ".git/info/exclude"), ".gmstack/playbooks/\n");
  const set = bases => writeFileSync(join(dir, "rule.md"),
    '---\nextends: ' + bases + '\nwhen: always\n---\n- **After** "obsolete": Check approval.\n');
  set("feature");
  assert.equal(judge().status, 0);
  set("gate");
  blockedBy(judge(), "PLAYBOOK", /rule.md.*obsolete/);
  set("feature, gate");
  blockedBy(judge(), "PLAYBOOK", /rule.md/);
  writeFileSync(join(dir, "rule.md"), "no frontmatter");
  blockedBy(judge(), "PLAYBOOK", /frontmatter/);
  rmSync(join(dir, "rule.md"));
  assert.equal(judge().status, 0);
});

test("gate requires fresh full workspace evidence when the root opts into package verification", async t => {
  const { render } = await import("../skills/init/scripts/verify-template.mjs");
  const ok = ["true"];
  const entry = render({ tier: "M", format: ok, lint: ok, typecheck: ok, build: null, test: ok, arch: null, "secret-scan": ok });
  const { root, logPath, evidence, judge } = withEvidence(t, {
    entry, setup(dir) {
      mkdirSync(join(dir, ".gmstack"));
      writeFileSync(join(dir, ".gmstack/workspace.json"), JSON.stringify({ version: 1, packages: [{ path: "app", dependsOn: [] }] }));
      mkdirSync(join(dir, "app/scripts"), { recursive: true });
      writeFileSync(join(dir, "app/scripts/verify.sh"), entry);
    },
  });
  function observe(...command) {
    const result = spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    writeFileSync(logPath, result.stdout);
    evidence.verify.command = command;
    evidence.verify.log.digest = evidence.review.verifyLogDigest =
      "sha256:" + createHash("sha256").update(result.stdout).digest("hex");
    return judge();
  }
  blockedBy(observe("sh", "scripts/verify.sh"), "GATE-03", /workspace/);
  const cli = fileURLToPath(new URL("../skills/verify/scripts/workspace.mjs", import.meta.url));
  blockedBy(observe(process.execPath, cli, "run", "--since", "HEAD"), "GATE-03", /full workspace/);
  const full = observe(process.execPath, cli, "run");
  assert.equal(full.verdict, "releasable", JSON.stringify(full.blockers));
  rmSync(join(root, JSON.parse(readFileSync(logPath)).results[0].log));
  blockedBy(judge(), "GATE-03", /log/);
});
