## Local delivery

Use these inline plan, tdd and verify rules for one bounded edit with one known check. Track tasks in session. Without CHECKLIST.md note the gap once, skip row updates and Count, and make no release claim.

Reading callers alone is fine. Before editing, switch to full skills and required checkpoints for active tasks, managed projects, cross-module, delegated, multi-session, high-risk or shared contract changes, plan documents, reviewed designs, pilots, uncertainty or scope growth.

- Read relevant definitions, callers and tests together where practical. Expand gaps.
- Prefer a compact public regression covering boundaries and legal alternatives. Use an isolated negative control for retrospective tests.
- Apply shared delivery. Verify alone. Inspect scope, warnings and diagnostics. Missing tools and skipped requirements fail. Use full verify for pipelines and `check-report.mjs` for generated reports.
- For standalone Node tests, if wrapping is allowed append the exact command to the logging prefix below. Keep full failure details. Report briefly with risks and gaps.

### feature

Use the smallest compatible change. Exercise the real entry in the regression. Observe red first when required and reuse the same test in the full suite.

### bug-fix

Prefer turning the original incident directly into a regression test. Confirm failure before fixing the cause. Run the same test in the suite and repeat any distinct original reproduction.

### refactor

Check actual behavior before asserting it. Prove each new test catches a fault on an isolated copy. Use temporary files to keep data URLs out of traces. Move unchanged code mechanically and compare identical probes before and after.

For trusted self-contained Node tests on an isolated host, use the negative control prefix directly with TEST SOURCE MATCH REPLACEMENT [MATCH REPLACEMENT ...] [-- HELPER ...]. Batch edits to one file in one call. Include all transitive helpers. Inspect failed assertions, surviving cases and setup errors separately. This tool does not sandbox code.
