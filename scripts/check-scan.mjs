#!/usr/bin/env node
// Optional live control for a locally installed Gitleaks. No credentials or network.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "../skills/init/scripts/verify-template.mjs";
import { isolateFixtureGit } from "./fixture-git.mjs";

const temp = mkdtempSync(join(tmpdir(), "gmstack-scan-test-"));
const root = join(temp, "project");
try {
  mkdirSync(root);
  const env = isolateFixtureGit({ ...process.env });
  for (const key of ["GITLEAKS_CONFIG", "GITLEAKS_CONFIG_TOML"]) delete env[key];
  const git = (...args) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: root, env });
  const put = (name, data) => writeFileSync(join(root, name), data);
  git("init", "-q");
  mkdirSync(join(root, "scripts"));
  const pass = ["true"];
  put("scripts/verify.sh", render({ tier: "S", format: pass, lint: pass, typecheck: pass,
    build: null, test: pass, arch: pass, "secret-scan": ["gmstack_scan"] }));
  const config = '[extend]\nuseDefault=true\n[[rules]]\nid="synthetic"\ndescription="test only"\nregex="GMSTACK_CONTROL_[0-9]{8}"\n';
  put(".gitleaks.toml", config);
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
  // The default rules exclude node_modules. An absolute scan target under
  // this parent can otherwise pass without inspecting any candidate bytes.
  const scratch = join(temp, "node_modules", "build space");
  mkdirSync(scratch, { recursive: true });
  env.TMPDIR = scratch;
  put(".git/info/exclude", "*\n");
  verify("empty inventory", 0);
  put(".git/info/exclude", ".gitleaksignore\nlocal rules.toml\n");
  verify("unborn clean", 0);
  put("new file", marker);
  verify("untracked under excluded temporary parent", 1);
  put(".gitleaksignore", "new file:synthetic:1\n");
  verify("ignored fingerprint outside the copy", 0);
  // A different rule ID must still flag the same text despite that ignore.
  put("local rules.toml", config.replace('id="synthetic"', 'id="override"'));
  env.GITLEAKS_CONFIG = "./local rules.toml";
  verify("relative config outside the copy", 1);
  delete env.GITLEAKS_CONFIG;
  rmSync(join(root, ".gitleaksignore"));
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
  rmSync(temp, { recursive: true, force: true });
}
