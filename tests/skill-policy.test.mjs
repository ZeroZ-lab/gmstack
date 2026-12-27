import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadBundled } from "../skills/gm/scripts/check-playbooks.mjs";

const read = path => readFileSync(new URL("../skills/" + path, import.meta.url), "utf8");
const skill = name => read(name + "/SKILL.md");
const books = loadBundled();

test("public workflow steps and skill entry points remain available", () => {
  for (const name of ["gm", "init", "checklist", "verify", "plan", "tdd", "deslop", "unslop", "review"]) {
    assert.ok(skill(name).includes("\nname: " + name + "\n"), name);
  }
  assert.deepEqual(Object.fromEntries([...books].map(([name, book]) => [name, book.steps.length])), {
    "bug-fix": 15, feature: 14, gate: 9, handoff: 9, init: 9,
    investigation: 6, progress: 7, prototype: 7, refactor: 13, review: 7,
  });
});

test("ordinary delivery keeps evidence without mandatory prose passes or duplicate verification", () => {
  const gm = skill("gm");
  assert.doesNotMatch(gm, /Use .unslop. for reports|TaskCreate.*per step/);
  assert.match(gm, /BLOCKED: independent review/);
  assert.match(gm, /Never weaken checks to pass/);
  assert.doesNotMatch(skill("deslop"), /Always invoke .verify.|Inline single-use/);
  for (const name of ["feature", "bug-fix", "refactor"]) {
    const text = books.get(name).steps.map(s => s.text).join("\n");
    assert.doesNotMatch(text, /Use .unslop.|Delete dead code first/);
    assert.match(text, /Independent review/);
  }
});

test("read-only status and handoff respect project permissions", () => {
  const progress = read("gm/playbooks/progress.md");
  assert.match(progress, /read-only/i);
  assert.doesNotMatch(progress, /offer the init playbook and stop/);
  assert.doesNotMatch(read("gm/playbooks/handoff.md"), /add it if missing/);
  assert.match(read("gm/playbooks/gate.md"), /not releasable: no CHECKLIST.md/);
});

test("testing keeps regression evidence without forcing edits to working production code", () => {
  assert.doesNotMatch(skill("tdd"), /Temporarily break the targeted implementation|Never batch/);
  assert.match(skill("tdd"), /red/i);
  assert.match(skill("tdd"), /green/i);
  assert.match(skill("tdd"), /isolated/i);
  assert.doesNotMatch(skill("plan"), /500 Chinese characters/);
});
