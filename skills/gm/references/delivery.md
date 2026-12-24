# Delivery checks

## Shared delivery

Start [field observations](#field-observations) at intake. Follow [gm execution](../SKILL.md#execution), including extensions and pilot checks, in step order.

- On shell hosts batch unread cleanup and verification rules with the diff inspection. For example, with `gm` set to the installed gm directory, use `cat "$gm/../deslop/SKILL.md" "$gm/../verify/SKILL.md"`. Omit rules already visible from baseline checks. Apply each skill at its step. Refresh the diff after edits. Keep verification standalone.
- Finish docs and checklist before cleanup. Pin the cleaned snapshot before `deslop` runs full `verify`. Decide reuse at final verification. Keep TDD, baseline, behavioral acceptance and independent review separate.
- Combine the gm delivery record, playbook Report fields and skill outputs once. Include review findings and disposition, timing and Count even if unchanged. Cite existing evidence by path and section. Save the rest in an authorized task log or new private report outside the worktree. Never overwrite, stage or expose secrets.
- By default link the record in four short lines covering outcome, checks, independent verdict, blockers and uncertainties. Keep tables and timing there. Always disclose failures, skips and required decisions. Give full details inline on request or without an accessible record. Missing evidence never passes.

## Reusing the cleanup run

Reuse only a complete passing log matching staged, unstaged and untracked delivery, command, dependencies, toolchain, environment, external inputs and required runner, candidate and journal. Cite command, exit and log. Otherwise rerun full checks on the final snapshot and explain why. Retain failures. Confirm verification left the snapshot intact.

## After review

Full verification, affected acceptance and fresh independent review must cover one snapshot. Fix blockers and repeat all three after every edit through handoff, including extensions. Repeat feature surface checks, original bug reproduction and regression, or public behavior comparison against the original refactor baseline. Save the approved commit or diff including untracked files.

At handoff inspect every hunk since approval. Skip reruns only for human-facing spelling, punctuation or layout edits with identical meaning and behavior. Cite the approved snapshot, delta and rationale. Never exempt code, tests, configuration, generated inputs, hooks, executable Markdown, prompts, commands, URLs, examples, requirements, evidence, mixed or uncertain changes or missing snapshots. Honor stricter project and pilot rules.

## Field observations

One report or task log row per real task. Record task/type/reference, UTC start through handoff (preserve on resume, include waits, note pauses), elapsed minutes, each full verify duration from logs, attempts and repeats, review severity, findings and disposition. Mark unknowns. Zero findings requires completed review.

Count every verify or equivalent full run, including failures. Exclude citations, focused tests and reviewer spot checks. Label repeats as planned baseline comparison, required rerun with reason or avoidable duplicate. Once all three task types have real examples, compare sample counts, verify time, required and avoidable repeats, elapsed time and findings that changed delivery by type. Separate fixtures, replays and model evals.
