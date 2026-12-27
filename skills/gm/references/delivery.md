# Delivery checks

## Shared delivery

Keep one record for the task. Connect each acceptance criterion to a test or probe and its observed result. Preserve applicable red and green evidence, original bug reproductions, refactor baselines and real-entry checks. Follow project extensions and any enabled pilot.

For projects with a reviewed generated design, [compare the proposed change](../../init/references/evolution.md) before editing. Share the affected requirement and rule IDs, both generations of checks and observed results through the same record. Use native evidence for manually integrated rules.

Inspect the final diff including new files. Finish documentation, checklist and any needed cleanup before the final check. Leave full verification to `verify`. Attach the command, exit, log and covered snapshot. Keep independent review separate.

Report the outcome, evidence, review verdict, failures, skips and unresolved risks. Cite the existing record instead of repeating it. Use the project's reporting format where defined.

## Reusing the cleanup run

Reuse a complete passing run only if it covers the same staged, unstaged and untracked delivery, command, dependencies, toolchain, environment, external inputs, runner and journal. Confirm the log is available and the snapshot unchanged. Respect project and pilot restrictions. Otherwise run full verification on the final snapshot and preserve previous failures.

## After review

Full verification, affected acceptance and fresh independent review must cover one snapshot. Fix blockers and repeat all three after changes through handoff, including extensions. Keep the reviewed diff or commit, including new files. For a possible [prose exception](prose-exception.md), inspect the entire delta. When uncertain, rerun.

## Field observations

Collect timing and repeated-run metrics only for a requested study or project requirement. Keep actual delivery results separate from fixtures and model evaluations.
