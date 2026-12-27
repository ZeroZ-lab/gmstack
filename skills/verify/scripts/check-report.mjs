#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { projectPolicy, reportProblem } from "./report.mjs";

try {
  if (process.argv.length !== 3) throw new Error("usage: check-report.mjs <verify-log>");
  const policy = projectPolicy(process.cwd());
  if (!policy) throw new Error("No generated policy in scripts/verify.sh");
  const issue = reportProblem(policy, readFileSync(process.argv[2], "utf8"));
  if (issue) {
    console.error(issue);
    process.exitCode = 1;
  } else console.log("PASS: verification stages match project policy");
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
