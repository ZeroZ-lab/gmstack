#!/usr/bin/env node
import { readJson } from "../../gm/scripts/json-input.mjs";
import { parseArgs } from "node:util";
import { prepare } from "./challenge-plan.mjs";
import { challenge } from "./challenge-run.mjs";

const usage = `usage: node challenge.mjs [--library team.json] [--root package [--bind binding.json] [--cases probes.json]]
  [--run [--timeout milliseconds]] < design.json
Plan only by default. --run executes reviewed tests and selected sources in temporary copies. Use an isolated environment.`;

async function main() {
  const { values } = parseArgs({ options: {
    root: { type: "string" }, bind: { type: "string" }, library: { type: "string" }, cases: { type: "string" },
    run: { type: "boolean" }, timeout: { type: "string" }, help: { type: "boolean" },
  } });
  if (values.help) return console.log(usage);
  if ((values.bind !== undefined || values.cases !== undefined) && values.root === undefined) throw new Error(usage);
  const timeout = Number(values.timeout ?? 30000);
  if ((values.timeout !== undefined && !values.run) || !Number.isInteger(timeout) || timeout < 100 || timeout > 120000) {
    throw new Error("Use --timeout 100..120000 only with --run");
  }
  const work = prepare(readJson(0, "challenge design"), values);
  const trials = values.run ? await challenge(work, values.root, timeout)
    : work.trials.map(({ probe, rule, ...info }) => ({ ...info, outcome: "planned" }));
  const report = { ...work.summary, mode: values.run ? "run" : "plan", trials };
  if (values.run) {
    report.needsAttention = Boolean(report.unprobed.length || report.manual.length || report.duplicates.length ||
      trials.some(trial => trial.outcome !== "detected"));
    if (report.needsAttention) process.exitCode = 1;
  }
  console.log(JSON.stringify(report, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid JSON in design, package, binding, library or cases" : error.message);
  process.exitCode = 2;
}
