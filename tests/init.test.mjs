import "./git-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const templates = readFileSync(new URL("../skills/init/references/templates.md", import.meta.url), "utf8");

test("generated agent instructions link to the root checklist without copying mutable tier and tags", () => {
  const agents = templates.match(/```markdown\n(# AGENTS\.md[\s\S]*?)\n```/)[1];
  assert.match(agents, /\]\((?:\.\/)?CHECKLIST\.md\)/);
  assert.doesNotMatch(agents, /Tier:|Tags:/i);
});

test("init ignore rules protect local files while keeping shared files visible", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "gm-init-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => spawnSync("git", ["-c", "core.excludesFile=", ...args], { cwd, encoding: "utf8" });
  assert.equal(git("init", "-q").status, 0);
  const rules = templates.split("## .gitignore must include")[1].split("```")[1];
  writeFileSync(join(cwd, ".gitignore"), rules);
  const local = [".env", ".env.local", ".gmstack/tasks/a", ".gmstack/trail/b", ".gmstack/reports/c"];
  const shared = [".env.example", ".gmstack/routing", ".gmstack/playbooks/init.md", ".gmstack/plans/p.md", "CHECKLIST.md"];
  const result = git("check-ignore", ...local, ...shared);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), local);
});
