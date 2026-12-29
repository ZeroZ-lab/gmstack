#!/usr/bin/env node
// Compare observations, never certify a candidate or print a project's command/output.
import { lstatSync, readFileSync } from "node:fs";
import { steps } from "./report.mjs";

function parse(file) {
  if (!lstatSync(file).isFile()) throw Error("Expected a regular detailed verification log");
  const lines = readFileSync(file, "utf8").trimEnd().split(/\r?\n/);
  const markers = lines.flatMap((line, i) => line.startsWith("gmstack-verify/") ? [i] : []);
  const [start] = markers;
  const policy = /^gmstack-verify\/v1 tier=([MSC]) build=(run|skip) arch=(run|skip)$/.exec(lines[start]);
  if (markers.length !== 1 || !policy || (policy[1] !== "M" && policy[3] === "skip") ||
      lines[start + 1] !== "| Step | Result | Exit | Time |" || lines[start + 2] !== "|---|---|---|---|" ||
      lines.length !== start + steps.length + 3) throw Error("Expected one complete verification table");
  const headers = lines.flatMap((line, i) => /^===== [\w-]+: /.test(line) ? [i] : []);
  if (headers.length !== steps.length) throw Error("Expected a detailed log with seven stage headers");
  const rows = {};
  for (const [i, name] of steps.entries()) {
    const prefix = "===== " + name + ": ";
    const header = lines[headers[i]];
    if (!header.startsWith(prefix) || header.length === prefix.length) throw Error("Missing command for " + name);
    const row = lines[start + 3 + i];
    const skipped = (name === "build" && policy[2] === "skip") || (name === "arch" && policy[3] === "skip");
    const output = lines.slice(headers[i] + 1, headers[i + 1] ?? start).join("\n");
    if (skipped) {
      if (row !== "| " + name + " | SKIPPED | - | - |" || !header.startsWith(prefix + "SKIPPED (") || output.trim()) {
        throw Error("Inconsistent skip for " + name);
      }
      rows[name] = { status: "SKIPPED" };
    } else {
      const match = /^\| (\S+) \| (PASS|FAIL) \| (0|[1-9]\d*) \| \d+s \|$/.exec(row);
      if (!match || match[1] !== name || (match[2] === "PASS") !== (match[3] === "0") ||
          header.startsWith(prefix + "SKIPPED (")) throw Error("Inconsistent result for " + name);
      rows[name] = { status: match[2], exit: match[3], header, output };
    }
  }
  return { tier: policy[1], rows };
}

function compare(before, after) {
  const result = { preexisting: [], newFailures: [], changedFailures: [], resolved: [], reducedCoverage: [],
    changedCommands: [], tierReduced: "MSC".indexOf(after.tier) < "MSC".indexOf(before.tier) };
  for (const step of steps) {
    const a = before.rows[step], b = after.rows[step];
    if (a.header !== b.header) result.changedCommands.push(step);
    if (b.status === "SKIPPED" && a.status !== "SKIPPED") result.reducedCoverage.push(step);
    if (b.status === "PASS" && a.status === "FAIL") result.resolved.push(step);
    if (b.status !== "FAIL") continue;
    if (a.status !== "FAIL") result.newFailures.push(step);
    else if (a.header === b.header && a.exit === b.exit && a.output.trim() && a.output === b.output) {
      result.preexisting.push(step);
    } else result.changedFailures.push(step);
  }
  return result;
}

try {
  if (process.argv.length !== 4) throw Error("usage: compare-logs.mjs before.log after.log");
  const result = compare(parse(process.argv[2]), parse(process.argv[3]));
  console.log(JSON.stringify(result));
  if (result.tierReduced || result.reducedCoverage.length || result.preexisting.length ||
      result.newFailures.length || result.changedFailures.length) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
