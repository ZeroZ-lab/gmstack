---
name: deslop
description: Clean up a code diff before commit without changing behavior, then verify it. Use for requested cleanup or a playbook cleanup step.
---

# Deslop

Inspect every hunk in `git diff <base>...HEAD` (PR base, parent or default branch), `git diff --cached` and `git diff`. Read in-scope files from `git ls-files --others --exclude-standard`. Preserve staging. Report unrelated issues without editing them.

- Match local names and comments. Keep reasons and constraints. Delete narration, debug prints, commented-out code and ownerless TODOs. Use `TODO(<owner>): <task>`.
- Validate boundaries. Drop impossible guards and redundant catches. Route swallowed errors through project handling. Fix unsafe casts and type suppressions or flag out-of-scope cases.
- Remove unused options and wrappers. Inline single-use abstractions, return early and extract duplicates for two actual callers in the diff.

Preserve behavior. Report fixes separately unless tests prove a bug. Avoid rewrites and formatting beyond formatter output. Never edit ignores or [protected files](../verify/SKILL.md).

Always invoke `verify`, even without edits. Run it alone in foreground for its own exit code. For delivery pass snapshot, inputs, command, exit and log to the [reuse decision](../gm/references/delivery.md#reusing-the-cleanup-run). Revert cleanup regressions. In one or two sentences report edit kinds and count, remaining issues and reasons, verify result, command, exit and log.
