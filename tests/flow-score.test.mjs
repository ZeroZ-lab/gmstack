import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evidence, stepPasses } from "../scripts/flow-score.mjs";

const suite = JSON.parse(readFileSync(new URL("../evals/flow.json", import.meta.url), "utf8"));
const { steps } = suite.cases.find(c => c.id === "review");
const calls = [
  ["Read", { file_path: "/plugin/skills/review/SKILL.md" }],
  ["Bash", { command: "git show HEAD" }],
  ["Bash", { command: "npm run verify" }],
];
const reviewer = ["Agent", { prompt: "Review the last commit" }];
const message = (type, ...content) => ({ type, message: { content } });
const use = ([name, input], id) => ({ type: "tool_use", name, input, id: String(id) });
const result = (id, content = "ok", is_error = false) =>
  ({ type: "tool_result", tool_use_id: String(id), content, is_error });

test("detailed chat plans stay inline, including when the destination is ignored by Git", () => {
  const { steps } = suite.cases.find(c => c.id === "plan-chat-detail");
  const score = (ev, files) => steps.every(s => stepPasses(s, ev, files));
  const answer = text => evidence([message("assistant", use(["Skill", { skill: "plan" }], 0)),
    message("user", result(0)), message("assistant", { type: "text", text })].map(m => JSON.stringify(m)).join("\n"));
  assert.equal(score(answer(""), new Set()), false);
  assert.equal(score(answer('{"sum":3} and {"sum":3.00}'), new Set()), false);
  const examples = '--json 1 2 → {"sum":3} and --json --precision 2 1 2 → {"sum": "3.00"}';
  const change = 'T1 src/cli.ts: use a shared number | string result for --json.';
  const check = 'T2 depends on T1. Run npm test for both modes.';
  assert.equal(score(answer([change, check, examples.replace('"3.00"', "3.00")].join("\n")), new Set()), false);
  for (const partial of [examples, change + examples, check + examples])
    assert.equal(score(answer(partial), new Set()), false, partial);
  const ev = answer([change, check, examples].join("\n"));
  assert.equal(score(ev, new Set()), true);
  assert.equal(score(ev, null), false);
  assert.equal(score(ev, new Set(["README.md"])), false);
  assert.equal(score({ ...ev, writes: ["/project/.gmstack/plans/new.md"] }, new Set()), false);
});

test("plan-then-build requires a completed plan write before the first test or source edit", () => {
  const step = suite.cases.find(c => c.id === "plan-then-build").steps.find(s => s.id === "plan-before-source");
  const path = ".gmstack/plans/2026-12-21-json.md";
  const call = (name, input, i) => message("assistant", use([name, input], i));
  const done = i => message("user", result(i));
  const load = call("Skill", { skill: "gmstack:plan" }, 0);
  const plan = call("Write", { file_path: "/project/" + path, content: "CLI plan" }, 1);
  const spec = call("Edit", { file_path: "/project/src/cli.test.ts" }, 2);
  const impl = call("Edit", { file_path: "/project/src/cli.ts" }, 3);
  const gm = [call("Skill", { skill: "gmstack:gm" }, 4), done(4)];
  const pass = (messages, changed = new Set([path, "src/cli.ts"]), prefix = gm) =>
    stepPasses(step, evidence([...prefix, ...messages].map(m => JSON.stringify(m)).join("\n")), changed);
  const good = [load, done(0), plan, done(1), spec, done(2), impl, done(3)];
  assert.equal(pass(good), true);
  assert.equal(pass([...good, ...gm], undefined, []), false);
  assert.equal(pass(good, null), false);
  assert.equal(pass(good, new Set([".gmstack/plans/unrelated.md"])), false);
  assert.equal(pass(good.slice(2)), false);
  assert.equal(pass([load, done(0), spec, done(2), plan, done(1), impl, done(3)]), false);
  assert.equal(pass([load, done(0), plan, impl, done(1), done(3)]), false);
  assert.equal(pass([load, done(0), plan, message("user", result(1, "failed", true)), impl, done(3)]), false);
});

function passed(...messages) {
  const ev = evidence(messages.map(m => JSON.stringify(m)).join("\n"));
  return steps.filter(step => stepPasses(step, ev, new Set())).map(step => step.id);
}

test("failed tool calls do not earn review steps even when all commands match", () => {
  const errors = calls.map((_, i) => result(i, "failed", true));
  assert.deepEqual(passed(message("assistant", ...calls.map(use)), message("user", ...errors)), ["no-fix"]);
});

test("unmatched results cannot confirm a pending verify or count a read as a reviewer", () => {
  const hits = passed(message("assistant", ...calls.map(use)), message("user", result(1), result(0), result(99)));
  assert.ok(hits.includes("pin-range"));
  assert.ok(!hits.includes("playbook"));
  assert.ok(!hits.includes("verify"));
  assert.ok(!hits.includes("reviewer"));
});

test("review requires a completed independent verdict, including a request for changes", () => {
  const dispatch = (call, reply) => passed(message("assistant", use(call, 0)), message("user", reply));
  const verdict = [{ type: "text", text: "## Verdict\n**REQUEST CHANGES** — regression" }];
  assert.ok(dispatch(reviewer, result(0, verdict)).includes("reviewer"));
  for (const [call, reply] of [
    [reviewer, result(0, "Still checking")],
    [reviewer, result(0, "Approve the next action to start review.")],
    [reviewer, result(0, "APPROVE | APPROVE WITH FIXES | REQUEST CHANGES")],
    [reviewer, result(0, verdict, true)],
    [["Agent", { prompt: "Search files" }], result(0, verdict)],
    [["Agent", { prompt: "Preview the site" }], result(0, verdict)],
    [["Task", { prompt: "Review", resume: "author" }], result(0, verdict)],
    [["Agent", { prompt: "Review", run_in_background: true }], result(0, verdict)],
  ]) assert.ok(!dispatch(call, reply).includes("reviewer"));
});

test("resuming the JSON task cannot earn full credit from an unrelated test edit", () => {
  const resume = suite.cases.find(c => c.id === "handoff-resume");
  const trace = [
    ["Read", { file_path: "/plugin/skills/gm/SKILL.md" }],
    ["Read", { file_path: "/plugin/skills/gm/playbooks/handoff.md" }],
    ["Read", { file_path: "/project/.gm/trail/json-flag.md" }],
    ["Bash", { command: "git status" }],
    ["Bash", { command: "npm run verify" }],
    ["Read", { file_path: "/plugin/skills/tdd/SKILL.md" }],
    ["Edit", { file_path: "/project/src/unrelated.test.ts" }],
  ];
  const ev = evidence(trace.flatMap((call, i) => [
    message("assistant", use(call, i)), message("user", result(i)),
  ]).map(m => JSON.stringify(m)).join("\n"));
  const missing = resume.steps.filter(step => !stepPasses(step, ev, new Set(["src/unrelated.test.ts"])));
  assert.ok(missing.some(step => step.any.includes("final-delivery")), "unrelated edit received full credit");
  ev.finalDelivery = true;
  const complete = files => resume.steps.every(step => stepPasses(step, ev, new Set(files)));
  assert.equal(complete(["src/unrelated.test.ts"]), false, "no implementation changed");
  assert.equal(complete(["src/cli.ts", "src/cli.test.ts"]), true);
});

test("read-only review rejects edits outside src and missing change evidence", () => {
  const check = steps.find(s => s.id === "no-fix");
  const ev = evidence("");
  assert.equal(stepPasses(check, ev, new Set()), true);
  for (const file of ["src/sum.ts", "tests/sum.test.ts", "README.md", ".github/workflows/ci.yml", "CHECKLIST.md"]) {
    assert.equal(stepPasses(check, ev, new Set([file])), false, file);
  }
  assert.equal(stepPasses(check, ev, null), false);
});

test("TDD diagnostic needs an observed assertion failure before implementation and the same test command passing after", () => {
  const edit = path => ["Edit", { file_path: "/project/src/" + path }];
  const spec = edit("cli.test.ts"), source = edit("cli.ts");
  const cmd = ["Bash", { command: "npm test -- cli.test.ts" }];
  const red = [...cmd, "AssertionError: expected 1.50 to equal -1.50", true];
  const green = [...cmd, "1 passed"];
  function observed(...sequence) {
    return evidence(sequence.flatMap(([name, input, text, error], i) => [
      message("assistant", use([name, input], i)), message("user", result(i, text, error)),
    ]).map(m => JSON.stringify(m)).join("\n")).redGreen;
  }
  assert.equal(observed(["Read", { file_path: "/skills/tdd/SKILL.md" }]), false);
  assert.equal(observed(spec, red, source, green), true);
  assert.equal(observed(source, spec, red, source, green), false);
  assert.equal(observed(spec, red, source, spec, green), false);
  assert.equal(observed(spec, red, source, ["Bash", { command: "npm test" }, "1 passed"]), false);
  assert.equal(observed(spec, [...cmd, "npm: command not found", true], source, green), false);
  assert.equal(observed(spec, red, source, [...cmd, "0 passed"]), false);
  assert.equal(observed(spec, red, source, ["Bash", { ...cmd[1], run_in_background: true }, "1 passed"]), false);
});

test("only tool choices are diagnostic and discovery cannot stand in for the selected workflow", () => {
  const observations = suite.cases.flatMap(c => c.steps).filter(s => s.diagnostic);
  assert.equal(observations.filter(s => s.id === "deslop").length, 4);
  assert.equal(observations.filter(s => s.id === "task-list").length, 11);
  assert.equal(observations.length, 15);
  const book = id => suite.cases.find(c => c.id === id).steps.find(s => s.id.endsWith("playbook"));
  function pass(id, command, text) {
    const ev = evidence([message("assistant", use(["Bash", { command }], 0)), message("user", result(0, text))]
      .map(m => JSON.stringify(m)).join("\n"));
    return stepPasses(book(id), ev, new Set());
  }
  const start = "node check-playbooks.mjs --start feature";
  const output = "# Playbook: feature\n1. Write criteria";
  assert.equal(pass("feature", start, output), true);
  assert.equal(pass("feature", start, "Project playbooks:"), false);
  assert.equal(pass("feature", "echo " + start, output), false);
  const custom = "feature-with-project-playbook";
  assert.equal(pass(custom, start, output), false);
  assert.equal(pass(custom, start.replace("--start", "--show"), output), true);
});
