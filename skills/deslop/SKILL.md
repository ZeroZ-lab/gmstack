---
name: deslop
description: Clean up an in-scope diff without changing behavior. Use for requested cleanup or remaining issues after project checks.
---

# Deslop

Inspect the applicable changes with `git diff <base>...HEAD`, `git diff --cached`, `git diff` and `git ls-files --others --exclude-standard`. Preserve staging, user edits and unrelated files.

Use project formatters, linters and type checks for mechanical rules. Review the remaining diff for accidental scope, obsolete code introduced by this task, lost error information or undocumented exceptions. Keep valid project idioms. Leave a clean diff alone.

Preserve behavior. Treat a change in semantics as a separate fix. Keep [protected files](../verify/SKILL.md) intact. Never silence a diagnostic to clear a check.

In a delivery, leave full verification to the next `verify` step. For standalone cleanup, verify the final snapshot and report changes, remaining risks and the command, exit and log. Follow [reuse requirements](../gm/references/delivery.md#reusing-the-cleanup-run) for any earlier run.
