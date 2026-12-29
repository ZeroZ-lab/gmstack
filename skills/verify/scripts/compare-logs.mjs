#!/usr/bin/env node
// Compare observations, never certify a candidate or print a project's command/output.
import { detailedReport } from "./detailed-report.mjs";
import { steps } from "./report.mjs";

function compare(before, after) {
  const result = { preexisting: [], newFailures: [], changedFailures: [], resolved: [], reducedCoverage: [],
    changedCommands: [], tierReduced: "MSC".indexOf(after.tier) < "MSC".indexOf(before.tier) };
  for (const step of steps) {
    const a = before.rows[step], b = after.rows[step];
    if (a.header !== b.header && (a.status !== "SKIPPED" || b.status !== "SKIPPED")) result.changedCommands.push(step);
    if (b.status === "SKIPPED" && a.status !== "SKIPPED") result.reducedCoverage.push(step);
    if (b.status === "PASS" && a.status === "FAIL") result.resolved.push(step);
    if (b.status !== "FAIL") continue;
    if (a.status !== "FAIL") result.newFailures.push(step);
    else if (a.header === b.header && a.exit === b.exit && a.output && a.output === b.output) {
      result.preexisting.push(step);
    } else result.changedFailures.push(step);
  }
  return result;
}

try {
  if (process.argv.length !== 4) throw Error("usage: compare-logs.mjs before.log after.log");
  const read = file => detailedReport(file, { digest: false });
  const result = compare(read(process.argv[2]), read(process.argv[3]));
  console.log(JSON.stringify(result));
  if (result.tierReduced || result.reducedCoverage.length || result.preexisting.length ||
      result.newFailures.length || result.changedFailures.length) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
