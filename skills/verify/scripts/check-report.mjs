#!/usr/bin/env node
import { deliveryReportProblem } from "./delivery-report.mjs";

try {
  if (process.argv.length !== 3) throw new Error("usage: check-report.mjs <verify-log>");
  const issue = deliveryReportProblem(process.cwd(), process.argv[2], { requirePolicy: true });
  if (issue) {
    console.error(issue);
    process.exitCode = 1;
  } else console.log("PASS: verification stages match project policy");
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
