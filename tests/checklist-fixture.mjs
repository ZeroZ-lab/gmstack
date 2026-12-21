import { applicableItems } from "../skills/checklist/scripts/catalog.mjs";

// Include real ordinary rows so tests cannot pass against an incomplete checklist.
export function checklistBody(tier = "M", tags = []) {
  return [
    "# CHECKLIST",
    `- Tier: ${tier}`,
    `- Tags: ${tags.map((tag) => "[" + tag + "]").join(" ") || "none"}`,
    "- Checklist version: v1.3",
    "",
    "| ID | Item | Tier | Status | Evidence (with date/commit) | Owner |",
    "|---|---|---|---|---|---|",
    ...applicableItems(tier, tags).filter(({ id }) => !id.startsWith("GATE-"))
      .map(({ id, item, tier }) => `| ${id} | ${item} | ${tier} | NOT STARTED | pending | @owner |`),
    "",
  ].join("\n");
}
