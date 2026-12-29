import "./git-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/gm/scripts/candidate.mjs", import.meta.url));
function repo(t) {
  const root = mkdtempSync(join(tmpdir(), "gm-candidate-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root });
  git("init", "-q");
  return { root, git, id: () => execFileSync(process.execPath, [cli, root], { encoding: "utf8" }).trim() };
}

test("candidate follows worktree bytes, index, branch, and file modes", (t) => {
  const {root, git, id} = repo(t);
  const empty = id();
  assert.match(empty, /^sha256:[a-f0-9]{64}$/);
  const f = join(root, "a\nb");
  writeFileSync(f, "one");
  const added = id();
  assert.notEqual(added, empty);
  git("add", ".");
  const staged = id();
  assert.notEqual(staged, added);
  writeFileSync(f, "two");
  assert.notEqual(id(), staged);
  writeFileSync(f, "one");
  chmodSync(f, 0o755);
  assert.notEqual(id(), staged);
  chmodSync(f, 0o644);
  assert.equal(id(), staged);
  git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "base");
  const committed = id();
  git("switch", "-qc", "other");
  assert.notEqual(id(), committed);
  unlinkSync(f);
  const deleted = id();
  symlinkSync("target-a", f);
  assert.notEqual(id(), deleted);
});

test("candidate excludes untracked reports, trail and ignored files, but includes tracked reports", (t) => {
  const {root, git, id} = repo(t);
  writeFileSync(join(root, ".gitignore"), "ignored\n");
  const base = id();
  for (const dir of ["reports", ".gm/trail", ".gmstack/tasks", ".gmstack/reports", ".gmstack/trail"]) {
    mkdirSync(join(root, dir), {recursive: true});
    writeFileSync(join(root, dir, "record"), "result");
  }
  writeFileSync(join(root, "ignored"), "temp");
  assert.equal(id(), base);
  git("add", "reports/record");
  const tracked = id();
  assert.notEqual(tracked, base);
  writeFileSync(join(root, "reports/record"), "changed");
  assert.notEqual(id(), tracked);
});

test("unstaged file-directory replacements remain identifiable", (t) => {
  const { root, git, id } = repo(t);
  const path = join(root, "package");
  writeFileSync(path, "old");
  git("add", ".");
  const before = id();
  unlinkSync(path);
  mkdirSync(path);
  writeFileSync(join(path, "source"), "new");
  const expanded = id();
  assert.notEqual(expanded, before);
  git("add", "-A");
  rmSync(path, { recursive: true });
  writeFileSync(path, "package file");
  assert.notEqual(id(), expanded);
});
