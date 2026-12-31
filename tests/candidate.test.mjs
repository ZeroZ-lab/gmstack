import "./git-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { candidateId, planCandidate } from "../skills/gm/scripts/candidate.mjs";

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

test("a planned candidate rechecks source identity and never retains digests across plans", t => {
  const { root, git } = repo(t);
  const dir = join(root, "src"), file = join(dir, "entry.go");
  const body = "\ufeffpackage app\r\nconst X = 1\r\n", stamp = 1700000000;
  mkdirSync(dir);
  writeFileSync(file, body);
  git("add", ".");
  for (const [name, change] of [
    ["same size and mtime", () => {
      writeFileSync(file, body.replace("1", "2"));
      utimesSync(file, stamp, stamp);
    }],
    ["replace", () => {
      writeFileSync(file + ".tmp", body.replace("1", "3"));
      utimesSync(file + ".tmp", stamp, stamp);
      renameSync(file + ".tmp", file);
    }],
    ["permission", () => chmodSync(file, 0o755)],
    ["delete", () => unlinkSync(file)],
    ["symlink", () => { unlinkSync(file); symlinkSync("missing", file); }],
    ["directory", () => { unlinkSync(file); mkdirSync(file); }],
    ["parent symlink", () => { rmSync(dir, { recursive: true }); symlinkSync("missing", dir); }],
  ]) {
    rmSync(dir, { force: true, recursive: true });
    mkdirSync(dir);
    writeFileSync(file, body, { mode: 0o644 });
    utimesSync(file, stamp, stamp);
    const initial = candidateId(root);
    const result = planCandidate(root, read => {
      const raw = read("src/entry.go", 1024);
      assert.equal(raw.text, "package app\nconst X = 1\n");
      assert.equal(raw.size, Buffer.byteLength(body));
      change();
    });
    assert.notEqual(result.candidate, initial, name);
    assert.equal(result.candidate, candidateId(root), name);
  }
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
