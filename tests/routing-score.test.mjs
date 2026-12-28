import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreRouting } from "../scripts/routing-score.mjs";

const gm = ["Skill", { skill: "gmstack:gm" }];
const read = name => ["Read", { file_path: `/plugin/skills/gm/playbooks/${name}.md` }];
const shownFeature = "# Playbook: feature\n\n1. Check the request.";
const show = ["Bash", { command: 'node check-playbooks.mjs --show "feature"' }, shownFeature];

function score(expect, ...calls) {
  const messages = calls.flatMap(([name, input, content], i) => {
    const id = String(i);
    const request = { type: "tool_use", name, input, id };
    const result = { type: "tool_result", tool_use_id: id, content, is_error: content === "error" };
    const pair = [{ type: "assistant", message: { content: [request] } }];
    if (content !== "pending") pair.push({ type: "user", message: { content: [result] } });
    return pair;
  });
  return scoreRouting(messages.map(m => JSON.stringify(m)).join("\n"), "/repo", expect).pass;
}

test("a routed playbook requires a successful skill and read or show", () => {
  assert.equal(score("review", gm, read("review")), true);
  assert.equal(score("review", gm, [...read("review"), "error"]), false);
  assert.equal(score("review", [...gm, "pending"], read("review")), false);
  assert.equal(score("feature&show:feature", gm, show), true);
  assert.equal(score("feature&show:feature", gm, ["Bash", show[1], "error"]), false);
});

test("a failed skill attempt still disqualifies a direct lookup", () => {
  const manifest = ["Read", { file_path: "package.json" }];
  assert.equal(score("lookup:package.json", manifest), true);
  assert.equal(score("lookup:package.json", [...gm, "error"], manifest), false);
  assert.equal(score("direct", [...read("bug-fix"), "pending"]), false);
});

test("reading the requested playbook later cannot repair a wrong first route", () => {
  assert.equal(score("investigation", gm, read("bug-fix"), read("investigation")), false);
  assert.equal(score("investigation", gm, read("investigation"), read("bug-fix")), true);
  assert.equal(score("show:feature", gm, read("bug-fix"), show), false);
  assert.equal(score("review", read("review"), gm), false);
});

test("a standalone skill must be the first selected capability", () => {
  const init = ["Skill", { skill: "gmstack:init" }];
  assert.equal(score("init|skill:init", init), true);
  assert.equal(score("init|skill:init", gm, read("init"), init), true);
  assert.equal(score("init|skill:init", gm, read("bug-fix"), init), false);
  assert.equal(score("init|skill:init", ["Skill", { skill: "gmstack:review" }], init), false);
  assert.equal(score("skill:unslop", gm, ["Skill", { skill: "gmstack:unslop" }]), true);
});

test("show requires gm and a standalone resolver command", () => {
  assert.equal(score("show:feature", show), false);
  const shown = (command, content = shownFeature) => score("feature&show:feature", gm, ["Bash", { command }, content]);
  assert.equal(shown('node "/my plugin/scripts/check-playbooks.mjs" --show feature'), true);
  assert.equal(shown("echo node check-playbooks.mjs --show feature"), false);
  assert.equal(shown("node check-playbooks.mjs --show feature || true"), false);
  assert.equal(shown("node check-playbooks.mjs --show bug-fix && node check-playbooks.mjs --show feature"), false);
  assert.equal(shown("node check-playbooks.mjs --show=feature"), false);
  assert.equal(shown("node check-playbooks.mjs --show feature", "Project playbooks:"), false);
  assert.equal(score("show:notes", gm, ["Bash", { command: "node check-playbooks.mjs --show notes" },
    [{ type: "text", text: "<!-- .gm/playbooks/notes.md -->\n1. List changes" }]]), true);
});

test("start requires the requested workflow and cannot substitute for explicit show", () => {
  const start = ["Bash", { command: "node check-playbooks.mjs --start feature" }, shownFeature];
  assert.equal(score("feature", gm, start), true);
  assert.equal(score("show:feature", gm, start), false);
  assert.equal(score("feature", gm, [start[0], start[1], "Project playbooks:"]), false);
  assert.equal(score("direct", start), false);
});
