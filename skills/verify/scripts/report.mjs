import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const steps = ["format", "lint", "typecheck", "build", "test", "arch", "secret-scan"];

// Inspect only the generated entry's declaration. Never source a project script.
export function projectPolicy(root) {
  const dir = join(root, "scripts");
  const file = join(dir, "verify.sh");
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() ||
      !lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  const declarations = readFileSync(file, "utf8").match(/^[ \t]*policy=['"]?gmstack-verify\/.*$/gm);
  if (!declarations) return;
  if (declarations.length !== 1) return "invalid";
  return declarations[0].trim().match(/^policy='([^']+)'$/)?.[1] ?? "invalid";
}

export function reportProblem(policy, output, tier) {
  const match = /^gmstack-verify\/v1 tier=([MSC]) build=(run|skip) arch=(run|skip)$/.exec(policy);
  if (!match) return "Invalid verification policy";
  const [, declaredTier, build, arch] = match;
  if (tier && tier !== declaredTier) return "Verification policy tier differs from CHECKLIST.md";
  if (declaredTier !== "M" && arch === "skip") return "Required arch check disabled by policy";

  const marker = /^(gmstack-verify\/\S+ tier=\S+ build=\S+ arch=\S+)\r?\n\| Step \| Result \| Exit \| Time \|\r?\n/gm;
  const start = marker.exec(output);
  if (!start) return "Missing verification report";
  const body = marker.lastIndex;
  if (marker.test(output)) return "Multiple verification reports";
  if (start[1] !== policy) return "Report does not match the project policy";
  const lines = output.slice(body).trimEnd().split(/\r?\n/);
  if (lines.shift() !== "|---|---|---|---|") return "Invalid verification table";
  for (const name of steps) {
    const line = lines.shift() ?? "";
    const skip = (name === "build" && build === "skip") || (name === "arch" && arch === "skip");
    const valid = skip ? line === `| ${name} | SKIPPED | - | - |`
      : /^\| (\S+) \| PASS \| 0 \| \d+s \|$/.exec(line)?.[1] === name;
    if (!valid) {
      return "Expected " + name + " stage to " + (skip ? "be skipped" : "pass with exit 0");
    }
  }
  if (lines.length && !(lines.length === 1 && /^Log: .+/.test(lines[0]))) return "Unexpected output after stages";
}
