# Playbook: review

**When**: the user asks to review a branch, a PR, a commit range, or work-in-progress changes.

**Start**: before step 1, create the task list and follow [gm execution](../SKILL.md#execution) for named skills and evidence.

Keep the review read-only. If the user also requests fixes, handle them after the verdict as a separate change under the applicable delivery playbook.

1. Restate the goal: review `<range>` against `<spec or stated goal>`.
2. Pin the range with the `review` skill's caller steps. Bad ref or empty diff → stop and say so.
3. Find the spec (plan document, issue, PRD, acceptance criteria) and the author's evidence (verify report, test runs). Missing → note it; the review still runs.
4. Run the `verify` skill on the head revision so the reviewer has current evidence. If that would disturb the user's working tree, use an isolated copy of the reviewed snapshot or report verification as not run.
5. Dispatch the review per the `review` skill. Require a fresh non-author reviewer. Match any additional reviewers to project requirements and risks. Wait for every verdict.
6. Read each finding against the code yourself. Drop a finding only with a stated reason; never drop a blocking one silently.
7. Report the verdict and findings with `file:line`, respecting the user's requested scope. By default include all severities, protected-file changes, evidence and reasons for disagreements. Identify any disagreement and its disposition.
