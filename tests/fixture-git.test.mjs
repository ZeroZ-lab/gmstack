import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolateFixtureGit } from "../scripts/fixture-git.mjs";

test("fixture Git ignores inherited worktrees, indexes and personal defaults", t => {
  const root = mkdtempSync(join(tmpdir(), "gm fixture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "repo"), index = join(root, "elsewhere");
  const config = join(root, "personal"), xdg = join(root, "config");
  mkdirSync(cwd);
  mkdirSync(join(xdg, "git"), { recursive: true });
  writeFileSync(join(xdg, "git", "ignore"), "*\n");
  writeFileSync(config, "[core]\n  bare = true\n");
  const env = isolateFixtureGit({
    PATH: process.env.PATH, HOME: root, XDG_CONFIG_HOME: xdg, GIT_CONFIG_GLOBAL: config,
    GIT_DIR: join(root, "other"), GIT_WORK_TREE: root, GIT_INDEX_FILE: index,
    GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.bare", GIT_CONFIG_VALUE_0: "true",
  });
  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-q");
  assert.equal(realpathSync(git("rev-parse", "--show-toplevel")), realpathSync(cwd));
  writeFileSync(join(cwd, "tracked"), "fixture");
  git("add", ".");
  assert.equal(git("ls-files"), "tracked");
  assert.equal(existsSync(index), false);
  assert.equal(existsSync(join(root, "other")), false);
  assert.equal(git("config", "--bool", "maintenance.auto"), "false");
  assert.equal(git("config", "gc.auto"), "0");
});
