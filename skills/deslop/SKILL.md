---
name: deslop
description: Clean up a code diff before commit without changing behavior, then verify it. Use for requested cleanup or a playbook cleanup step.
---

# Deslop

Inspect every hunk of committed changes with `git diff <base>...HEAD` (PR base, parent or default branch), staged changes with `git diff --cached` and unstaged changes with `git diff`. Read in-scope new files from `git ls-files --others --exclude-standard`. Edit only this change. Preserve staging and report unrelated issues without touching them.

- Match local names and comments. Keep reasons and constraints. Delete narration, debug prints, commented-out code and ownerless TODOs. Use `TODO(<owner>): <task>`.
- Drop impossible guards. Validate at boundaries. Remove redundant catches and route swallowed errors through project handling. Fix unsafe casts and type suppressions or report if beyond scope.
- Remove unused options and wrappers. Inline single-use abstractions, flatten nesting with early returns and extract duplicates for two actual callers in the diff.

Preserve behavior. Report behavioral fixes separately unless a test proves a clear bug. Avoid rewrites and reformatting beyond formatter output. Never edit ignores, lint/test/coverage config, verify, CI or other [protected files](../verify/SKILL.md).

Always invoke `verify`, even after no edits. Run the verification command alone in a foreground call to capture its own exit code. For delivery, pass the checked snapshot, inputs, command, exit and log to the [reuse decision](../gm/references/delivery.md#reusing-the-cleanup-run). Revert any cleanup causing regression. Report edit kinds and count, remaining issues and reasons, verify result, command, exit and log in one or two sentences.
