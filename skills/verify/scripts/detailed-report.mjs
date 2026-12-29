import { readReport } from "./log-reader.mjs";
import { parsePolicy, steps } from "./report.mjs";

// Full logs may contain FAIL rows. Check policy, command order, coverage,
// status and exit codes before comparing or diagnosing any of their stages.
export function detailedReport(file, { observe, digest } = {}) {
  const { stages, output: table, hash, problem } = readReport(file, { detailed: true, observe, digest });
  if (problem) throw Error(problem);
  const lines = table.trimEnd().split(/\r?\n/);
  const policy = parsePolicy(lines[0]);
  if (policy.problem ||
      lines[1] !== "| Step | Result | Exit | Time |" || lines[2] !== "|---|---|---|---|" ||
      lines.length !== steps.length + 3) throw Error("Expected one complete verification report");
  if (stages.length !== steps.length) throw Error("Expected a detailed log with seven stage headers");
  const rows = {};
  for (const [i, name] of steps.entries()) {
    const prefix = "===== " + name + ": ";
    const { header, output } = stages[i];
    if (!header.startsWith(prefix) || header.length === prefix.length) throw Error("Missing command for " + name);
    const row = lines[3 + i];
    const skipped = (name === "build" && policy.build === "skip") || (name === "arch" && policy.arch === "skip");
    if (skipped) {
      if (row !== "| " + name + " | SKIPPED | - | - |" || !header.startsWith(prefix + "SKIPPED (") || output) {
        throw Error("Inconsistent skip for stage " + name);
      }
      rows[name] = { status: "SKIPPED", header };
    } else {
      const match = /^\| (\S+) \| (PASS|FAIL) \| (0|[1-9]\d*) \| \d+s \|$/.exec(row);
      if (!match || match[1] !== name || (match[2] === "PASS") !== (match[3] === "0") ||
          header.startsWith(prefix + "SKIPPED (")) throw Error("Inconsistent result for stage " + name);
      rows[name] = { status: match[2], exit: match[3], header, output };
    }
  }
  return { hash, table, policy: lines[0], tier: policy.tier, rows };
}
