import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("validate reports the skill containing an unquoted colon in a description", t => {
  const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
  const copy = mkdtempSync(join(root, "tests/.validate-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const path of [".claude-plugin", "skills", "hooks", "evals", "scripts", "dsh", "locale", "assets", "package.json"]) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
  const validate = () => spawnSync(process.execPath, ["scripts/validate.mjs"], { cwd: copy, encoding: "utf8" });
  const valid = validate();
  assert.equal(valid.status, 0, valid.stderr);
  const skill = join(copy, "skills/review/SKILL.md");
  writeFileSync(skill, readFileSync(skill, "utf8").replace(/^description: .*$/m, "description: Review a change: find bugs"));
  const invalid = validate();
  assert.equal(invalid.status, 1, invalid.stdout);
  assert.match(invalid.stderr, /skills\/review\/SKILL\.md/);
});
