import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const steps = ["format", "lint", "typecheck", "build", "test", "arch", "secret-scan"];

// Inspect only the generated entry's declaration. Never source a project script.
export function projectPolicy(root) {
  const dir = join(root, "scripts");
  const file = join(dir, "verify.sh");
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() ||
      !lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  return scriptPolicy(readFileSync(file, "utf8"));
}

export function scriptPolicy(source) {
  const declarations = source.match(/^[ \t]*policy=['"]?gmstack-verify\/.*$/gm);
  if (!declarations) return;
  if (declarations.length !== 1) return "invalid";
  return declarations[0].trim().match(/^policy='([^']+)'$/)?.[1] ?? "invalid";
}

export function reportProblem(policy, output, tier) {
  return inspectReport(policy, output, tier, false);
}

// Only a workspace coordinator may combine this incomplete report with a
// separate successful root scan. Standalone callers always reject PENDING.
export function pendingPackageProblem(policy, output, tier) {
  return inspectReport(policy, output, tier, true);
}

export function parsePolicy(policy, tier) {
  const match = /^gmstack-verify\/v1 tier=([MSC]) build=(run|skip) arch=(run|skip)$/.exec(policy);
  if (!match) return { problem: "Invalid verification policy" };
  const [, declaredTier, build, arch] = match;
  if (tier && tier !== declaredTier) return { problem: "Verification policy tier differs from CHECKLIST.md" };
  if (declaredTier !== "M" && arch === "skip") return { problem: "Required arch check disabled by policy" };
  return { tier: declaredTier, build, arch };
}

export function policyProblem(policy, tier) {
  return parsePolicy(policy, tier).problem;
}

// Use the same marker in captured consoles, buffered output and streamed logs.
export function findReport(output) {
  return /^(gmstack-verify\/\S+ tier=\S+ build=\S+ arch=\S+)\r?\n\| Step \| Result \| Exit \| Time \|\r?\n/m.exec(output);
}

function inspectReport(policy, output, tier, pending) {
  const { problem, build, arch } = parsePolicy(policy, tier);
  if (problem) return problem;

  const start = findReport(output);
  if (!start) return "Missing verification report";
  const body = output.slice(start.index + start[0].length);
  if (findReport(body)) return "Multiple verification reports";
  if (start[1] !== policy) return "Report does not match the project policy";
  const lines = body.trimEnd().split(/\r?\n/);
  if (lines.shift() !== "|---|---|---|---|") return "Invalid verification table";
  for (const name of steps) {
    const line = lines.shift() ?? "";
    if (pending && name === "secret-scan") {
      if (line !== "| secret-scan | PENDING | - | - |") return "Expected a deferred workspace scan";
      continue;
    }
    const skip = (name === "build" && build === "skip") || (name === "arch" && arch === "skip");
    const valid = skip ? line === `| ${name} | SKIPPED | - | - |`
      : /^\| (\S+) \| PASS \| 0 \| \d+s \|$/.exec(line)?.[1] === name;
    if (!valid) {
      return "Expected " + name + " stage to " + (skip ? "be skipped" : "pass with exit 0");
    }
  }
  if (lines.length && !(lines.length === 1 && /^Log: .+/.test(lines[0]))) return "Unexpected output after stages";
}
