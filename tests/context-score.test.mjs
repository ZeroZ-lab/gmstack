import "./git-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evidence } from "../scripts/flow-score.mjs";
import { scoreRouting } from "../scripts/routing-score.mjs";
import { loadBundled } from "../skills/gm/scripts/check-playbooks.mjs";

const script = fileURLToPath(new URL("../skills/gm/scripts/check-playbooks.mjs", import.meta.url));
const cli = 'node "/plugin directory/scripts/check-playbooks.mjs" ';
const gm = ["Skill", { skill: "gmstack:gm" }];

function start(t, env = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "gm-score-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return (...args) => execFileSync(process.execPath, [script, ...args], {
    cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: cwd, XDG_CONFIG_HOME: cwd, ...env },
  });
}

function trace(...calls) {
  return calls.flatMap(([name, input, content, failed], i) => [
    { type: "assistant", message: { content: [{ type: "tool_use", id: String(i), name, input }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: String(i), content, is_error: failed }] } },
  ]).map(m => JSON.stringify(m)).join("\n");
}

function check(name, command, output, expected, failed = false) {
  const log = trace(gm, ["Bash", { command }, output, failed]);
  assert.equal(scoreRouting(log, "/repo", name).pass, expected, command);
  assert.deepEqual(evidence(log).playbooks, expected ? [name] : [], command);
  assert.equal(scoreRouting(log, "/repo", "show:" + name).pass, false);
}

test("both graders credit every bundled start with IDs and a new workflow with shared context", t => {
  const run = start(t);
  for (const name of loadBundled().keys()) {
    const text = run("--context-ids", "--start", name);
    check(name, cli + "--context-ids --start " + name, text, true);
    if (name !== "feature") continue;
    const prefix = [...text.matchAll(/^Context #([a-f0-9]{32})$/gm)].flatMap(m => ["--seen-context", m[1]]);
    const same = run(...prefix, "--start", name);
    check(name, cli + prefix.join(" ") + " --start feature", same, false);
    const next = run(...prefix, "--start", "bug-fix");
    assert.match(next, /Delivery checks = seen #/);
    check("bug-fix", cli + prefix.join(" ") + ' --root "my repo" --start bug-fix', [{ type: "text", text: next }], true);
    check("bug-fix", cli + "--context-ids --start bug-fix", next, false);
  }
});

test("bad flags, incomplete output, failed commands and shell fragments cannot select a workflow", t => {
  const text = start(t)("--context-ids", "--start", "feature");
  const command = cli + "--context-ids --start feature";
  const id = "a".repeat(32);
  for (const invalid of [
    "--context-ids --show feature", "--context-ids --local feature", "--start feature --context-ids",
    "--seen-context --start feature", "--seen-context shortened --start feature",
    "--seen-context " + id.toUpperCase() + " --start feature", "--context-ids --start feature || true",
    "--context-ids --start feature | cat", "--context-ids --start feature --unknown",
    "--root --context-ids --start feature", "--context-ids --start feature --root --seen-context",
  ]) check("feature", cli + invalid, text, false);
  for (const invalid of ["Project playbooks:", "Playbook: feature = seen #" + id,
    text.replace("feature", "review"), text.replace("Investigate", "Observe"),
    text.slice(0, text.indexOf("# Delivery checks")), text.trimEnd().slice(0, -1)]) {
    check("feature", command, invalid, false);
  }
  check("feature", "echo " + command, text, false);
  check("feature", 'node "/plugin/check-playbooks.mjs --context-ids --start feature', text, false);
  check("feature", command, text, false, true);
});

test("routing diagnostics retain repeated loads without awarding extra credit", () => {
  const verify = ["Skill", { skill: "gmstack:verify" }];
  const log = trace(gm, verify, [...verify, "", true], ["Read", { file_path: "/skills/verify/SKILL.md" }]);
  const result = scoreRouting(log, "/repo", "skill:verify");
  assert.equal(result.pass, true);
  assert.deepEqual(result.skills, ["gm", "verify"]);
  assert.deepEqual(result.repeated, ["skill:verify"]);
  const read = ["Read", { file_path: "/skills/gm/playbooks/review.md" }];
  const load = ["Bash", { command: cli + "--start review" }, "# Playbook: review\n1. Check"];
  assert.deepEqual(scoreRouting(trace(gm, load, read), "/repo", "review").repeated, ["playbook:review"]);
});

test("the expanded routing suite can replay an explicit archived selection without skipping missing evidence", t => {
  const dir = mkdtempSync(join(tmpdir(), "gm-replay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { cases } = JSON.parse(readFileSync(new URL("../evals/routing.json", import.meta.url)));
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
  const feature = cases.find(c => c.id === "feature");
  const output = start(t, { GMSTACK_ADAPTIVE: "1" })("--context-ids", "--start", "feature");
  assert.match(output, /## Adaptive execution/);
  const events = [
    ["cat skills/gm/SKILL.md", "ok"],
    [cli + "--context-ids --start feature", output],
  ].flatMap(([command, aggregated_output], id) => {
    const item = { id: String(id), type: "command_execution", command };
    return [{ type: "item.started", item },
      { type: "item.completed", item: { ...item, exit_code: 0, aggregated_output } }];
  });
  events.push({ type: "turn.completed" });
  writeFileSync(join(dir, "feature.prompt"), "Request: " + feature.prompt);
  writeFileSync(join(dir, "feature.jsonl"), events.map(e => JSON.stringify(e)).join("\n"));
  const replay = (...args) => spawnSync(process.execPath, ["scripts/replay-routing.mjs", dir, ...args], { encoding: "utf8" });
  const r = replay("--only", "feature");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).pass, true);
  assert.equal(replay("--only", "feature,").status, 2);
  assert.equal(replay("--only", "unknown").status, 2);
  assert.notEqual(replay("--only", "feature,verify-only").status, 0);
  assert.notEqual(replay().status, 0);
});
