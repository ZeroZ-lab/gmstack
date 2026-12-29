import "./git-env.mjs";
import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { checklistBody } from "./checklist-fixture.mjs";

const cli = fileURLToPath(new URL("../skills/checklist/scripts/recheck.mjs", import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm-recheck-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const put = (path, text) => writeFileSync(join(cwd, path), text);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  put("README.md", "one\ntwo\n");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "base");
  const head = git("rev-parse", "--short", "HEAD");
  mkdirSync(join(cwd, ".gmstack/reports"), { recursive: true });
  put(".gmstack/reports/test.log", "observed result\n");
  const run = (evidence, ...args) => {
    const text = [checklistBody(), "## Release gate — GATE", "",
      "| ID | Item | Blocking | Status | Evidence (with date/commit) | Owner |",
      "|---|---|---|---|---|---|", ...Array.from({ length: 6 }, (_, i) =>
        `| GATE-0${i + 1} | test | Yes | PASS | ${evidence[i] ?? head + " · README.md:1"} | @owner |`)].join("\n");
    put("CHECKLIST.md", text);
    const r = spawnSync(process.execPath, [cli, "--json", ...args], { cwd, encoding: "utf8" });
    assert.equal(readFileSync(join(cwd, "CHECKLIST.md"), "utf8"), text);
    return { ...r, data: r.stdout && JSON.parse(r.stdout) };
  };
  return { run, git, cwd, head, put };
}

test("recheck flags missing, unsafe, stale, inaccessible or ambiguous evidence without writes", t => {
  const { cwd, head, run } = fixture(t);
  symlinkSync("README.md", join(cwd, "link"));
  const result = run([
    head + " · npm test · exit=0 · .gmstack/reports/missing.log",
    head + " · link:1", "2001-01-01 · README.md:1", head + " · README.md:3",
    "abcdef123456 · PR #42", head + " · https://ci.example.org/private/123",
  ], "--max-age-days", "90");
  assert.equal(result.status, 1, result.stderr);
  const rows = result.data.rows.map(r => r.reasons);
  for (const [i, reason] of ["missing_log", "unsafe_path", "expired", "missing_line", "unknown_commit", "remote_review"].entries()) {
    assert.ok(rows[i].includes(reason), JSON.stringify(rows));
  }
  assert.ok(rows[2].includes("date_only"));
  assert.doesNotMatch(result.stdout, /private|npm test/);
});

test("recheck notices staged-only input drift and rejects malformed verify evidence", t => {
  const { run, git, head, put, cwd } = fixture(t);
  const log = head + " · npm test · exit=0 · .gmstack/reports/test.log";
  const first = run([log]);
  assert.equal(first.status, 0, first.stderr + first.stdout);
  assert.equal(first.data.rows.length, 6);
  put("README.md", "change");
  git("add", "README.md");
  put("README.md", "one\ntwo\n");
  assert.ok(run([log]).data.rows.every(row => row.reasons.includes("inputs_changed")));
  mkdirSync(join(cwd, "scripts"));
  put("scripts/verify.sh", "policy='gmstack-verify/v1 tier=M build=skip arch=skip'\n");
  const failed = run([log.replace("npm test", "sh scripts/verify.sh")]);
  assert.ok(failed.data.rows[0].reasons.includes("invalid_report"));
  assert.equal(run([log], "--max-age-days", "NaN").status, 2);
});

test("optional log digests expose edits and citations outside the candidate stay unresolved", t => {
  const { run, git, head, put } = fixture(t);
  const hash = createHash("sha256").update("observed result\n").digest("hex");
  const command = head + " · npm test · exit=0 · .gmstack/reports/test.log · sha256:";
  assert.equal(run([command + hash]).status, 0);
  put(".gmstack/reports/test.log", "replacement\n");
  put("local.txt", "only local\n");
  put(".git/info/exclude", "local.txt\n");
  assert.equal(git("ls-files", "--others", "--exclude-standard", "local.txt"), "");
  const result = run([command + hash, command + "abc", head + " · local.txt:1",
    head + " · README.md:1 README.md:8", head + " · README.md:2-1"]);
  assert.equal(result.status, 1);
  const reasons = result.data.rows.map(row => row.reasons);
  for (const [i, reason] of ["changed_log", "invalid_digest", "untracked_reference", "ambiguous_reference", "missing_line"].entries()) {
    assert.ok(reasons[i].includes(reason), JSON.stringify(reasons));
  }
  assert.doesNotMatch(result.stdout, /replacement|local\.txt|test\.log/);
});

test("quoted command citations require the appropriate single or workspace report", t => {
  const { git, put, run, cwd } = fixture(t);
  const policy = "gmstack-verify/v1 tier=M build=skip arch=skip";
  mkdirSync(join(cwd, "scripts"));
  put("scripts/verify.sh", "policy='" + policy + "'\n");
  git("add", "scripts/verify.sh");
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "policy");
  const head = git("rev-parse", "--short", "HEAD");
  const cite = command => head + " · " + command + " · exit=0 · .gmstack/reports/test.log";
  const local = cite('sh "./scripts/verify.sh"');
  const quoted = cite('node "/plugin dir/workspace.mjs" run');
  const variable = cite('node "$workspace" run');
  const report = [policy, "| Step | Result | Exit | Time |", "|---|---|---|---|",
    ...["format", "lint", "typecheck", "build", "test", "arch", "secret-scan"].map(name =>
      "| " + name + (["build", "arch"].includes(name) ? " | SKIPPED | - | - |" : " | PASS | 0 | 1s |"))].join("\n");
  assert.deepEqual(run([local]).data.rows[0].reasons, ["invalid_report"]);
  put(".gmstack/reports/test.log", report);
  const { data } = run([local, quoted, variable, cite("node workspace.mjs run")]);
  assert.equal(data.formatProblems, 0);
  assert.deepEqual(data.rows.slice(0, 4).map(row => row.reasons), [
    [], ["invalid_report"], ["invalid_report"], ["invalid_report"],
  ]);
});

test("source citations respect byte boundaries, reversed ranges and the last unterminated line", t => {
  const { run, put, git } = fixture(t);
  const body = "x".repeat(65534) + "\r\n" + "value\n".repeat(35000) + "行尾";
  put("source.txt", body);
  put("trailing.txt", body + "\n");
  git("add", "source.txt", "trailing.txt");
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
  const head = git("rev-parse", "--short", "HEAD");
  const lines = ["source.txt:2", "source.txt:35001-35002", "source.txt:35003",
    "trailing.txt:35002", "trailing.txt:35003", "source.txt:1-0"];
  const r = run(lines.map(line => head + " · " + line));
  assert.deepEqual(r.data.rows.map(row => row.reasons), [
    [], [], ["missing_line"], [], ["missing_line"], ["missing_line"],
  ]);
});

test("recheck detects executable changes with core.filemode disabled",
  { skip: process.platform === "win32" }, t => {
    const { cwd, git, run } = fixture(t);
    git("config", "core.filemode", "false");
    assert.equal(run([]).status, 0);
    chmodSync(join(cwd, "README.md"), 0o755);
    const changed = run([]);
    assert.equal(changed.status, 1);
    assert.ok(changed.data.rows.every(row => row.reasons.includes("inputs_changed")));
    assert.equal(git("config", "core.filemode"), "false");
  });
