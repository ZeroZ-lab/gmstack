# Delivery checks

## Reusing the cleanup run

At final verification, cite the full verify run from the end of cleanup when its retained log shows all required checks passed and the delivery snapshot, command and verification inputs still match. Compare staged, unstaged and untracked delivery files. Include dependencies, toolchain and relevant environment or external inputs in the comparison. If the run failed, its log is missing or incomplete, or any match is uncertain, run the full checks on the final snapshot. Record the reason with the new run.

Keep the original command, exit code and log reference when reusing a run. Complete the playbook's behavioral checks and independent review on the final delivery. Where a project or pilot requires a particular runner, candidate or journal, collect the cleanup run under that contract to reuse it.

## After review

For a feature, bug fix or refactor, pin the delivery snapshot used for final verification and acceptance, including staged, unstaged and untracked delivery files. Before first approval, check that the reviewer saw that same snapshot with its results. If anything changes between these steps, including a project extension edit, rerun final verification and the affected acceptance checks and obtain independent review of the updated snapshot.

After approval, keep the reviewed commit or a saved copy of the reviewed diff and untracked content. At handoff compare the **entire delta since that snapshot**, including extension edits.

| What changed since approval? | What to do before handoff |
|---|---|
| Only spelling, punctuation or layout in human-facing prose, with the same meaning and behavior | Inspect every changed hunk, cite the reviewed snapshot and the small delta, and say why the previous checks still apply. This diff inspection completes the follow-up. Report the earlier verify and review against their actual snapshot. |
| Implementation, tests, configuration, generated inputs, skill/playbook Markdown, prompts, hooks, or other instructions consumed by tools or agents | Run final verify and the affected acceptance checks on the updated delivery. Give a fresh independent reviewer the new diff and the results. |
| Changed meaning, mixed changes, uncertain impact, missing snapshot or outstanding blocking finding | Resolve any blocking finding and take the full verification and review path. |

A typo in human-facing README prose can qualify. A changed command, URL, example, requirement, evidence record or Markdown indentation that changes how an example renders takes the full path. Inspect content and its consumers even when every changed file ends in `.md`. On the full path, feature work repeats the affected real-entry checks, bug fixes repeat the original reproduction and regression check, and refactors repeat the public-behavior comparison against the original baseline. Apply project-required checks and exact-candidate contracts, including the feature and gate pilots, as specified by those contracts.

## Field observations

For real feature, bug-fix and refactor work, note the UTC start when taking the task and the UTC finish at handoff. Use the task's existing timeline, command logs and review verdict. Keep one row per real task in its delivery report; where a project already keeps a task log, use that same row there.

| Task / type / evidence reference | Start → finish (elapsed wall time) | Full verify runs / repeats and reasons | Independent review findings and action |
|---|---|---|---|
| task identifier, playbook, PR or local run reference | UTC timestamps and elapsed minutes | count complete verify attempts, including failures; repeats = attempts after the first | severity, finding and disposition; record zero only after a completed review |

Count one execution of the project's verify entry point, or one complete pass over the project checks used in its place, as one attempt. Record each attempt's duration from the command logs. Citing the same run adds zero attempts. Classify each repeat by its trigger: a refactor's planned baseline-to-final comparison, a required rerun (for example after rework or missing evidence), or an avoidable duplicate when the cleanup run already met the reuse conditions. Keep focused tests and reviewer spot checks separate. Include waits in elapsed time and identify pauses when known. Mark missing measurements as unknown. Preserve the original start on resume.

Once there are real examples of all three task types, report sample counts, verification time, and necessary and avoidable repeat counts by type. Compare these with elapsed time and findings that changed the delivery. Keep fixture, replay and model-eval runs separate from field observations.
