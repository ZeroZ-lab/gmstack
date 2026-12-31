#!/usr/bin/env node
// Routing eval: does gmstack route plain-language requests to the right playbook?
//
// Usage:
//   node scripts/eval-routing.mjs --fixture <path to a gmstack-managed project> [--model sonnet]
//                                 [--only id,id] [--concurrency 3] [--max-turns 10] [--unsandboxed]
//
// Each case runs headless Claude Code in its normal mode on a fresh copy of the fixture
// ("project") or an empty directory ("empty"), with this plugin loaded via --plugin-dir. A case's
// "overlay" folder (under evals/overlays/) is copied on top, e.g. to add project playbooks.
// Only read-only tools are allowed (Read, Glob, Grep, Skill), plus `node` so gm can run
// check-playbooks.mjs; anything else is denied. Each case works on a throwaway copy. (Plan mode is not used: it changes how Claude approaches the task and
// writes plan files into ~/.claude/plans.) The
// runner reads the stream-json transcript and records which gmstack skills were invoked and
// which gm playbook files were read, then compares with the case's expectation.
//
// Exit code: 0 when every case passes, 1 otherwise, 3 when a case was cut short (usage limit,
// API error, crash) and so could not be scored. Needs the `claude` CLI on PATH.
import { scoreRouting } from "./routing-score.mjs";
import { sandboxArgs } from "./eval-sandbox.mjs";
import { mkdtempSync, cpSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { options, runCases, runClaude } from "./eval-runner.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { fixture, model, concurrency, maxTurns, unsandboxed, chosen: selected } = options("routing");
const outDir = mkdtempSync(join(tmpdir(), "gmstack-eval-"));

async function runCase(c) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), `gmstack-case-${c.id}-`)));
  if (c.fixture === "project") cpSync(fixture, work, { recursive: true });
  if (c.overlay) cpSync(join(root, "evals/overlays", c.overlay), work, { recursive: true });
  const { out, ...status } = await runClaude(
    ["-p", "--plugin-dir", root, ...sandboxArgs(unsandboxed), "--model", model, "--max-turns", maxTurns, "--permission-mode", "default",
      "--allowedTools", "Read Glob Grep Skill Bash(node:*)", "--output-format", "stream-json", "--verbose", c.prompt],
    work);
  writeFileSync(join(outDir, `${c.id}.jsonl`), out);
  const score = scoreRouting(out, work, c.expect);
  rmSync(work, { recursive: true, force: true });
  return { id: c.id, expect: c.expect, ...score, ...status };
}

const results = await runCases(selected, concurrency, runCase);
console.log("| Case | Expect | Result | Skills invoked | Playbooks read | Repeat loads |");
console.log("|---|---|---|---|---|---|");
for (const r of results) {
  console.log(`| ${r.id} | ${r.expect.replaceAll("|", "\\|")} | ${r.incomplete ? "INCOMPLETE" : r.pass ? "PASS" : "FAIL"} | ${r.skills.join(", ") || "-"} | ${r.playbooks.join(", ") || "-"} | ${r.repeated.join(", ") || "-"} |`);
}
const scored = results.filter((r) => !r.incomplete);
const passed = scored.filter((r) => r.pass).length;
console.log(`\n${passed}/${scored.length} passed · model ${model} · transcripts: ${outDir}`);
const incomplete = results.filter((r) => r.incomplete);
if (incomplete.length) {
  console.log(`${incomplete.length} case(s) INCOMPLETE and not scored; rerun them with --only ${incomplete.map((r) => r.id).join(",")}`);
  process.exit(3);
}
process.exit(scored.length && passed === scored.length ? 0 : 1);
