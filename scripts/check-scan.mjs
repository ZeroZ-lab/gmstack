#!/usr/bin/env node
// Optional live control for a locally installed Gitleaks. No credentials or network.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "../skills/init/scripts/verify-template.mjs";

const root = mkdtempSync(join(tmpdir(), "gmstack-scan-test-"));
try {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GITLEAKS_CONFIG", "GITLEAKS_CONFIG_TOML"]) delete env[key];
  const git = (...args) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: root, env });
  const put = (name, data) => writeFileSync(join(root, name), data);
  git("init", "-q");
  mkdirSync(join(root, "scripts"));
  const pass = ["true"];
  put("scripts/verify.sh", render({ tier: "S", format: pass, lint: pass, typecheck: pass,
    build: null, test: pass, arch: pass, "secret-scan": ["gmstack_scan"] }));
  put(".gitleaks.toml", '[[rules]]\nid="synthetic"\ndescription="test only"\nregex="GMSTACK_CONTROL_[0-9]{8}"\n');
  put(".gitignore", ".gmstack/reports/\nignored.txt\n");
  const marker = "GMSTACK_CONTROL_" + "12345678";
  put("ignored.txt", marker);
  function verify(label, expected, cwd = root) {
    const result = spawnSync("sh", ["scripts/verify.sh"], { cwd, encoding: "utf8", env });
    const path = result.stdout.match(/^Log: (.+)$/m)?.[1];
    assert.ok(path, result.stderr);
    const log = readFileSync(join(cwd, path), "utf8");
    assert.ok(!log.includes(marker), "Marker must stay redacted");
    assert.equal(result.status, expected, label + "\n" + log);
    assert.ok(log.includes("| secret-scan | " + (expected ? "FAIL | 1" : "PASS | 0")), log);
    if (expected) assert.match(log, /leaks found: 1/);
    console.log(label, "matched");
  }
  verify("unborn clean", 0);
  put("new file", marker);
  verify("untracked", 1);
  mkdirSync(join(root, "nested/scripts"), { recursive: true });
  put("nested/scripts/verify.sh", readFileSync(join(root, "scripts/verify.sh")));
  verify("nested package sees sibling", 1, join(root, "nested"));
  git("add", "new file");
  put("new file", "clean");
  verify("staged only", 1);
  git("add", "new file");
  verify("clean index", 0);
  put("new file", marker);
  verify("worktree only", 1);
  git("add", "new file");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
  put("new file", "clean");
  git("add", "new file");
  verify("history only", 1);
} finally {
  rmSync(root, { recursive: true, force: true });
}
