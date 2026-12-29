import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { scanLog } from "../../gm/scripts/journal.mjs";
import { readReport, readWorkspaceReport } from "./log-reader.mjs";
import { projectReportProblem } from "./project-report.mjs";
import { projectPolicy, reportProblem } from "./report.mjs";
import { configFile } from "./workspace-plan.mjs";
import { workspaceReportProblem } from "./workspace-evidence.mjs";

// Compute the digest, optional --expect match and managed report from the
// same bytes. Leave custom logs alone unless the caller needs a digest.
export function inspectDelivery(root, log, { profile, tier, requirePolicy, requireWorkspace, digest = false, expected } = {}) {
  const workspace = lstatSync(join(root, configFile), { throwIfNoEntry: false });
  const policy = !workspace && !requireWorkspace && projectPolicy(root);
  if (!workspace && !policy) {
    if (requirePolicy && !requireWorkspace) throw Error("No generated policy in scripts/verify.sh");
    const result = digest ? scanLog(log, expected) : {};
    if (requireWorkspace) result.problem = "Missing workspace declaration";
    return result;
  }
  const report = workspace ? readWorkspaceReport(log, { expected, digest }) : readReport(log, { expected, digest });
  const { output, ...result } = report;
  result.problem ??= workspace ? workspaceReportProblem(realpathSync(root), output, { profile, tier }) :
    tier ? reportProblem(policy, output, tier) : projectReportProblem(root, policy, output);
  return result;
}

export function deliveryReportProblem(root, log, options) {
  return inspectDelivery(root, log, options).problem;
}
