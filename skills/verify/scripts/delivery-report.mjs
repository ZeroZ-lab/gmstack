import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { projectReportProblem } from "./project-report.mjs";
import { projectPolicy, reportProblem } from "./report.mjs";
import { configFile } from "./workspace-plan.mjs";
import { workspaceReportProblem } from "./workspace-evidence.mjs";

// Keep single-package diagnostics available. A workspace opts in to a
// stricter delivery contract by declaring its package list at the Git root.
export function deliveryReportProblem(root, log, { profile, tier, requirePolicy, requireWorkspace } = {}) {
  // Flow streams custom logs. Only load a managed report, reusing the
  // exact bytes when the caller already checked a digest.
  const readOutput = () => Buffer.isBuffer(log) ? log.toString("utf8") : readFileSync(log, "utf8");
  if (lstatSync(join(root, configFile), { throwIfNoEntry: false })) {
    return workspaceReportProblem(realpathSync(root), readOutput(), { profile, tier });
  }
  if (requireWorkspace) return "Missing workspace declaration";
  const policy = projectPolicy(root);
  if (!policy && requirePolicy) throw Error("No generated policy in scripts/verify.sh");
  if (!policy) return;
  const output = readOutput();
  return tier ? reportProblem(policy, output, tier) : projectReportProblem(root, policy, output);
}
