# Delivery checks

## Shared delivery

Follow [gm execution](../SKILL.md#execution) and start a field observation at intake. Apply these rules at the numbered steps, including extensions. Keep their order and all pilot checks.

- Record evidence once. Finish docs and checklist before cleanup. Pin the cleaned snapshot before `deslop` runs full `verify`. At final verification decide reuse below. Keep TDD, refactor baseline, behavioral acceptance and independent review separate.
- Treat all Report fields and skill outputs as one evidence record. Include files, snapshot, red/green with failure quotes, verification logs, review findings and disposition, checklist changes and Count even if unchanged, principles applied, gaps and timing. Cite existing records by path and section. Keep remaining details in an authorized task log or a new private local report outside the worktree. Never overwrite, stage or expose secrets.
- When the record is accessible, default to four short lines covering outcome, checks, independent verdict, blockers, uncertainties and the record link. Leave tables and timing in the record. Always surface failures, skipped checks and required decisions. Give full details inline on request or if evidence cannot be saved and linked. Never mark missing evidence as passed.

## Reusing the cleanup run

Reuse only a complete passing log for the same staged, unstaged and untracked delivery, command, dependencies, toolchain, environment, external inputs and required runner, candidate and journal. Cite the original command, exit and log. Otherwise run full checks on the final snapshot and state why. Retain failures. Confirm verification left the snapshot intact before accepting it.

## After review

Verify, accept and independently review the same snapshot. Before approval any edit requires full verification, affected acceptance and fresh review. Resolve blockers and repeat. Save the approved commit or diff including untracked content.

At handoff inspect the entire delta including extensions. Only human-facing spelling, punctuation or layout edits with identical meaning and behavior may close by inspecting each hunk. Cite the approved snapshot, delta and rationale. For code, tests, configuration, generated inputs, executable Markdown, prompts, hooks, commands, URLs, examples, requirements, evidence, mixed or uncertain changes or missing snapshots, repeat full verification, affected acceptance and fresh independent review. Repeat feature surface checks, original bug reproduction and regression, or public behavior comparison with the original refactor baseline as applicable. Honor stricter project and pilot rules.

## Field observations

One row per real task in the report or existing task log. Record task/type/reference, UTC start through handoff (preserve on resume, include waits and note pauses), elapsed minutes, each full verify duration from logs, total attempts and repeats, review severity, findings and disposition. Mark unknowns. Zero findings requires completed review.

Count each verify invocation or equivalent complete project pass including failures. Exclude citations, focused tests and reviewer spot checks. Classify each repeat as planned baseline comparison, required rerun with reason, or avoidable duplicate. Once all three types have real examples, compare sample counts, verify time, required and avoidable repeats, elapsed time and findings that changed delivery by type. Separate fixtures, replays and model evals.
