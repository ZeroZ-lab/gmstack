import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function validationFixture(t) {
  const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
  const copy = mkdtempSync(join(root, "tests/.validate-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const path of [".claude-plugin", ".codex-plugin", "skills", "hooks", "evals", "scripts", "dsh", "locale", "assets", "package.json"]) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
  const validate = () => spawnSync(process.execPath, ["scripts/validate.mjs"], { cwd: copy, encoding: "utf8" });
  const valid = validate();
  assert.equal(valid.status, 0, valid.stderr);
  return { copy, validate };
}

test("validate reports the skill containing an unquoted colon in a description", t => {
  const { copy, validate } = validationFixture(t);
  const skill = join(copy, "skills/review/SKILL.md");
  writeFileSync(skill, readFileSync(skill, "utf8").replace(/^description: .*$/m, "description: Review a change: find bugs"));
  const invalid = validate();
  assert.equal(invalid.status, 1, invalid.stdout);
  assert.match(invalid.stderr, /skills\/review\/SKILL\.md/);
});

test("validate reports an outdated Codex version and missing or incorrect icon paths", t => {
  const { copy, validate } = validationFixture(t);
  const file = join(copy, ".codex-plugin/plugin.json");
  const plugin = JSON.parse(readFileSync(file, "utf8"));
  plugin.version = "0.0.0";
  plugin.interface.logo = "./assets/missing.png";
  delete plugin.interface.composerIcon;
  writeFileSync(file, JSON.stringify(plugin));
  const invalid = validate();
  assert.equal(invalid.status, 1, invalid.stdout);
  assert.match(invalid.stderr, /expected gmstack@/);
  assert.match(invalid.stderr, /interface\.logo/);
  assert.match(invalid.stderr, /interface\.composerIcon/);
});

test("delivery evidence may never be demoted to a diagnostic", t => {
  const { copy, validate } = validationFixture(t);
  const file = join(copy, "evals/flow.json");
  const suite = JSON.parse(readFileSync(file, "utf8"));
  suite.cases.flatMap(c => c.steps).find(s => s.any.includes("final-delivery")).diagnostic = true;
  writeFileSync(file, JSON.stringify(suite));
  const invalid = validate();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /cannot mark .* diagnostic/);
});
