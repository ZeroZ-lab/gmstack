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

test("session routing and direct gm entry keep the same exceptions for named requests", () => {
  const hook = read("../hooks/routing.md");
  const gm = skill("gm").split("## Execution")[0];
  for (const entry of [hook, gm]) {
    const line = re => entry.split("\n").find(row => re.test(row)) ?? "";
    assert.match(line(/one-line/), /verif/i);
    assert.match(line(/implementation/), /plan.*even if.*named/i);
    assert.match(line(/diff.*review/i), /even if.*review.*named/i);
    assert.match(line(/diagnosis/i), /investigation/i);
    assert.match(line(/symptom/i), /bug-fix/);
  }
  assert.match(hook, /review .*gmstack:gm.*even if .*gmstack:review.*named[\s\S]*Other named skills/);
  assert.match(hook, /without native Skill\/Read tools.*--local NAME.*alone.*incomplete output or errors/);
  assert.match(gm, /default loop.*only.*no workflow matches/i);
});

test("review pins scope before gathering evidence and opens one initial round", () => {
  const steps = books.get("review").steps.map(s => s.text);
  assert.match(steps[1], /Pin the range/);
  assert.match(steps[3], /verify/);
  assert.deepEqual(steps.filter(step => /Dispatch the review/.test(step)), [steps[4]]);
  const workflow = read("gm/playbooks/review.md");
  assert.match(workflow, /step 2 .*scope only.*once.*step 5/i);
  const caller = skill("review").split("## Reviewer")[0];
  assert.match(caller, /fresh non-author/);
  assert.match(caller, /BLOCKED: independent review/);
  assert.match(caller, /delivery\.md#after-review/);
  assert.match(read("gm/references/delivery.md"), /fresh independent review.*after any edit/);
});

test("init defines evidence for one clean run and checks scan coverage before the first commit", () => {
  const init = skill("init");
  const playbook = read("gm/playbooks/init.md");
  assert.match(playbook, /init\/SKILL\.md#step-4/);
  assert.match(playbook, /Ask the user before the initial commit\. Never push/);
  assert.match(init, /one clean.*verif/i);
  assert.match(init, /reuse.*approved scan.*staged.*current candidate/i);
  assert.match(init, /history-only/i);
  assert.match(init, /incompatible.*Count/i);
});

test("gm and standalone verify protect the same project controls", () => {
  for (const name of ["gm", "verify"]) {
    const policy = skill(name).split("\n").find(line => /explicit human approval/.test(line));
    for (const item of ["lint", "type", "test", "coverage", "architecture", "ignore", "skip",
      "disable", "test deletion", "verify entry", "CI", "CODEOWNERS"]) {
      assert.ok(policy?.includes(item), name + " approval for " + item);
    }
    assert.match(policy, /Never weaken checks to pass/);
  }
});
