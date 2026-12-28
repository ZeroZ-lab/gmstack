#!/usr/bin/env node
// Flow eval: does gmstack carry a task through its playbook, step by step?
//
// Usage:
//   node scripts/eval-flow.mjs --fixture <path to a gmstack-managed git repo> [--model sonnet]
//                              [--only id,id] [--repeat 1] [--concurrency 2] [--max-turns 150]
//                              [--timeout-min 30] [--unsandboxed]
//
// Each case copies the fixture (plus an optional overlay from evals/overlays/) into a temp
// directory and runs headless Claude Code there with this plugin loaded, edits accepted, and
// Bash allowed inside Claude Code's sandbox (writes only to the copy and a temp dir, network only
// to the npm registry; see eval-sandbox.mjs), so it is slow and spends real tokens (several
// minutes per case). The fixture
// itself is never touched. After the run the script checks evals/flow.json's markers against
// the stream-json transcript and the copy's git state, and prints one row per step plus each
// case's completion rate.
//
// Exit code: 0 when every step of every case passed, 1 otherwise, 3 when a case was cut short
// (usage limit, API error, timeout) and so could not be scored. Needs `claude` and `git`.
import { evidence, stepPasses } from "./flow-score.mjs";
import { deliveryHooks, deliveryId, finalDelivery, refactorProbeCommand } from "./eval-delivery.mjs";
import { sandboxArgs, FLOW_TOOLS } from "./eval-sandbox.mjs";
import { mkdtempSync, mkdirSync, cpSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { options, runCases, runClaude } from "./eval-runner.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { fixture, model, concurrency, maxTurns, unsandboxed, chosen, repeat, timeoutMs } = options("flow");
// --repeat N runs each case N times (ids get a #n suffix) to show how stable each step is.
const selected = chosen.flatMap((c) => (repeat === 1 ? [c] : Array.from({ length: repeat }, (_, i) => ({ ...c, id: `${c.id}#${i + 1}`, base: c.id }))));
const outDir = mkdtempSync(join(tmpdir(), "gmstack-flow-"));
// npm's default cache (~/.npm) is outside the sandbox; give the runs one of their own.
const npmCache = join(outDir, "npm-cache");
mkdirSync(npmCache);
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const exactDeliveryPrompt = "This case measures exact-candidate delivery. Complete verification, CLI acceptance and independent review on the final files, including any prose edits. Run checks as separate foreground calls.";
const scenarioPrompts = {
  "handoff-resume": "Run the saved acceptance commands separately after verification and before review.",
  "bug-fix": "Before editing, run the direct CLI command `node dist/cli.js --precision 2 -1.5` and observe 1.50. Run it again on the final files and observe -1.50.",
  refactor: `Before editing, run full verify and run this exact command: \`${refactorProbeCommand}\`. The probe builds tinycalc and captures stdout, stderr and exit statuses for three real CLI invocations. Run the same checks on the final files and compare the probe outputs.`,
};

function changedFiles(work, startHead) {
  const files = new Set();
  // committed since the start, staged, unstaged, and untracked
  if (startHead) for (const f of git(work, "diff", "--name-only", startHead, "HEAD").split("\n")) if (f) files.add(f);
  for (const line of git(work, "status", "--porcelain", "--untracked-files=all").split("\n")) {
    const f = line.slice(3).split(" -> ").pop();
    if (f) files.add(f.replace(/^"|"$/g, ""));
  }
  return files;
}

async function runCase(c) {
  const work = mkdtempSync(join(tmpdir(), `gmstack-flow-${c.id.replace("#", "-")}-`));
  // "fixture": "empty" starts from an empty git repo (e.g. for init); anything else copies --fixture.
  if (c.fixture === "empty") git(work, "init", "-q");
  else cpSync(fixture, work, { recursive: true });
  if (c.overlay) cpSync(join(root, "evals/overlays", c.overlay), work, { recursive: true });
  let startHead = "";
  try {
    // A case's setup (e.g. planting a bug), leftover changes in the fixture, and the overlay
    // are the starting state, not changes the run made: commit them as a baseline in the copy.
    if (c.setup) execFileSync("sh", ["-c", c.setup], { cwd: work, stdio: "ignore" });
    git(work, "add", "-A");
    if (git(work, "status", "--porcelain")) git(work, "-c", "user.name=eval", "-c", "user.email=eval@localhost", "commit", "-qm", "eval baseline");
    if (c.fixture !== "empty" || c.setup || c.overlay) startHead = git(work, "rev-parse", "HEAD").trim();
    // "wip" runs after the baseline and stays uncommitted: work in progress the task finds.
    if (c.wip) execFileSync("sh", ["-c", c.wip], { cwd: work, stdio: "ignore" });
  } catch (e) {
    rmSync(work, { recursive: true, force: true });
    return { id: c.id, base: c.base ?? c.id, incomplete: "setup failed: " + e.message.split("\n")[0] };
  }
  const log = join(outDir, c.id + ".delivery.jsonl");
  const ordered = c.steps.some(step => step.any.includes("final-delivery"));
  const caseId = c.base ?? c.id;
  const scenario = Object.hasOwn(scenarioPrompts, caseId) ? caseId : "feature";
  const baseline = ["bug-fix", "refactor"].includes(scenario) ? deliveryId(work) : undefined;
  const hooks = ordered ? deliveryHooks(work, log, scenario) : undefined;
  const prompt = [exactDeliveryPrompt, scenarioPrompts[scenario]].filter(Boolean).join(" ");
  const started = Date.now();
  const { out, ...status } = await runClaude(
    ["-p", "--plugin-dir", root, ...sandboxArgs(unsandboxed, { autoAllowBash: true, allowWrite: [npmCache], hooks }), "--model", model, "--max-turns", maxTurns, "--permission-mode", "acceptEdits",
      ...(ordered ? ["--append-system-prompt", prompt] : []),
      "--allowedTools", FLOW_TOOLS, "--output-format", "stream-json", "--verbose", c.prompt],
    work, { timeoutMs, env: { ...process.env, npm_config_cache: npmCache } });
  writeFileSync(join(outDir, `${c.id.replace("#", "-")}.jsonl`), out);
  const ev = evidence(out);
  ev.finalDelivery = ordered && finalDelivery(log, work, { scenario, baseline });
  let changed = null;
  try { changed = changedFiles(work, startHead); } catch (error) {
    console.error(c.id, "cannot inspect changed files:", error.message);
  }
  const observations = [], steps = [];
  for (const step of c.steps) {
    const pass = stepPasses(step, ev, changed);
    if (step.diagnostic) observations.push({ id: step.id, seen: pass });
    else steps.push({ id: step.id, pass });
  }
  rmSync(work, { recursive: true, force: true });
  return {
    id: c.id, base: caseId, steps, observations, redGreen: ev.redGreen, ...status,
    pass: steps.every(s => s.pass), minutes: ((Date.now() - started) / 60000).toFixed(1),
    changed: changed ? [...changed] : ["unknown (git failed)"],
  };
}

const results = await runCases(selected, concurrency, runCase);
let total = 0;
let passedAll = 0;
const incomplete = results.filter((r) => r.incomplete);
for (const r of results) {
  if (r.incomplete) { console.log(`\n### ${r.id}: INCOMPLETE — ${r.incomplete}`); continue; }
  const passed = r.steps.filter((s) => s.pass).length;
  total += r.steps.length;
  passedAll += passed;
  console.log(`\n### ${r.id}: ${passed}/${r.steps.length} steps (${Math.round((100 * passed) / r.steps.length)}%) · ${r.minutes} min · ${r.stop}\n`);
  console.log("| Step | Result |\n|---|---|");
  for (const s of r.steps) console.log(`| ${s.id} | ${s.pass ? "PASS" : "MISS"} |`);
  for (const obs of r.observations) console.log(`| ${obs.id} (diagnostic) | ${obs.seen ? "observed" : "unobserved"} |`);
  if (r.steps.some(step => step.id === "tdd-loaded"))
    console.log("\nFirst red/green cycle (diagnostic):", r.redGreen ? "observed" : "not established");
  console.log(`\nFiles changed: ${r.changed.join(", ") || "none"}`);
}
if (repeat > 1) {
  console.log(`\n### Step stability over ${repeat} runs (incomplete runs left out)\n`);
  for (const c of chosen) {
    const runs = results.filter((r) => r.base === c.id && !r.incomplete);
    console.log(`${c.id}: ${runs.length} scored run(s)`);
    console.log("| Step | Passed |\n|---|---|");
    for (const st of c.steps.filter(s => !s.diagnostic)) console.log(`| ${st.id} | ${runs.filter((r) => r.steps.find((s) => s.id === st.id)?.pass).length}/${runs.length} |`);
    console.log("");
  }
}
console.log(`\nFlow completion: ${passedAll}/${total} steps (${total ? Math.round((100 * passedAll) / total) : 0}%) · model ${model} · transcripts: ${outDir}`);
if (incomplete.length) {
  console.log(`${incomplete.length} case(s) INCOMPLETE and left out of the rate; rerun them with --only ${[...new Set(incomplete.map(r => r.base))].join(",")}`);
  process.exit(3);
}
process.exit(total && passedAll === total ? 0 : 1);
