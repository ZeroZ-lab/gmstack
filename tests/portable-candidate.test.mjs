import "./git-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { candidateId } from "../skills/gm/scripts/candidate.mjs";

const cli = fileURLToPath(new URL("../skills/gm/scripts/candidate.mjs", import.meta.url));
const profile = "core-verify-v1";

function repo(t) {
  const root = mkdtempSync(join(tmpdir(), "gm-portable-candidate-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root });
  git("init", "-q");
  const commit = () => git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "snapshot");
  return { root, git, commit, id: () => candidateId(root, { profile }) };
}

test("portable identity follows worktree content through staging, commits and detached checkouts", (t) => {
  const { root, git, commit, id } = repo(t);
  const source = join(root, "source");
  const empty = id();
  writeFileSync(source, "snapshot\n");
  const added = id();
  assert.match(added, /^portable-v1:[a-f0-9]{64}$/);
  assert.notEqual(added, empty);
  assert.notEqual(candidateId(root, { profile: "different environment" }), added);

  git("add", "source");
  assert.equal(id(), added);
  commit();
  assert.equal(id(), added);
  const detached = root + "-detached";
  t.after(() => rmSync(detached, { recursive: true, force: true }));
  git("worktree", "add", "-q", "--detach", detached, "HEAD");
  assert.equal(candidateId(detached, { profile }), added);
  assert.notEqual(candidateId(detached), candidateId(root));

  chmodSync(source, 0o755);
  assert.notEqual(id(), added);
  chmodSync(source, 0o644);
  unlinkSync(source);
  assert.equal(id(), empty);
  git("add", "-A");
  assert.equal(id(), empty);
  commit();
  assert.equal(id(), empty);
});

test("portable identity rejects an index that would commit different content", (t) => {
  const { root, git, commit, id } = repo(t);
  const main = join(root, "main");
  const extra = join(root, "extra");
  writeFileSync(main, "original");
  writeFileSync(extra, "original");
  git("add", ".");
  commit();

  writeFileSync(main, "staged");
  writeFileSync(extra, "unstaged");
  const fullWorktree = id();
  git("add", "main");
  assert.throws(id, /staged content differs from the worktree: extra/);
  git("add", "extra");
  assert.equal(id(), fullWorktree);
  writeFileSync(main, "partially staged");
  assert.throws(id, /staged content differs from the worktree: main/);

  git("reset", "-q", "HEAD", "--", "main", "extra");
  git("rm", "-q", "--cached", "main");
  assert.throws(id, /staged content differs from the worktree/);
  git("reset", "-q", "HEAD", "--", "main");
  unlinkSync(main);
  symlinkSync("extra", main);
  const linked = id();
  assert.notEqual(linked, fullWorktree);
  git("add", "-A");
  assert.equal(id(), linked);
});

test("portable CLI accepts an explicit profile with or without a root", (t) => {
  const { root, id } = repo(t);
  for (const args of [[root, "--profile", profile], ["--profile", profile]]) {
    const cliId = execFileSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8" }).trim();
    assert.equal(cliId, id());
  }
  const missing = spawnSync(process.execPath, [cli, root, "--profile"], { encoding: "utf8" });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /usage:/);
  assert.throws(() => candidateId(root, { profile: " " }), /nonempty verification profile/);
});

test("candidate CLI runs when invoked through a symlink", (t) => {
  const { root, id } = repo(t);
  const linked = root + "-candidate.mjs";
  symlinkSync(cli, linked);
  t.after(() => unlinkSync(linked));
  const run = (...args) => execFileSync(process.execPath, [linked, root, ...args], { encoding: "utf8" }).trim();
  assert.equal(run("--profile", profile), id());
  assert.equal(run(), candidateId(root));
});

test("portable identity includes the platform, architecture and exact Node version", (t) => {
  const { id } = repo(t);
  const baseline = id();
  for (const key of ["platform", "arch", "version"]) {
    const descriptor = Object.getOwnPropertyDescriptor(process, key);
    try {
      Object.defineProperty(process, key, { ...descriptor, value: descriptor.value + "-different" });
      assert.notEqual(id(), baseline, key);
    } finally {
      Object.defineProperty(process, key, descriptor);
    }
  }
});
