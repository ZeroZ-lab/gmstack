import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checklistTier } from "../../checklist/scripts/checklist.mjs";
import { reportProblem } from "./report.mjs";

export function projectReportProblem(root, policy, output) {
  const file = join(root, "CHECKLIST.md");
  let tier;
  try {
    const info = lstatSync(file, { throwIfNoEntry: false });
    if (info && !info.isFile()) return "CHECKLIST.md must be a regular file";
    if (info) tier = checklistTier(readFileSync(file, "utf8"));
  } catch (error) {
    return error.message;
  }
  return reportProblem(policy, output, tier);
}
