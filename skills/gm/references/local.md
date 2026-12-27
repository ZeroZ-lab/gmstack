## Local delivery

Use the workflow and these local plan, tdd and verify rules once. Keep tasks in session. No active checkpoint or root CHECKLIST.md. Note the gap once, skip checklist updates and Count, and make no release claim.

Use only for a bounded edit with one known check. Reading callers alone does not widen scope. Use full skills and required checkpoints for cross-module, delegated, multi-session, high-risk or shared contract changes. Escalate before edits for a plan document, reviewed design, pilot, uncertainty or scope growth.

- Plan inline. Use the paths below for one targeted read of relevant definitions, callers and test examples. Start with about 50 lines in total. Expand gaps. Avoid file dumps.
- Prefer one compact public regression, often a dozen readable lines using a shared fixture and table of cases. Preserve boundaries and valid alternatives. Use an isolated negative control for retrospective tests.
- Inspect the full diff including new files. Verify alone. Reuse each log for all outcomes it proves. Keep baselines, diagnostics, exits and independent review. Check scope and warnings. Missing tools and skipped requirements fail. Use full verify for pipelines and `check-report.mjs` for generated reports.
- For standalone Node tests use the logging prefix below when wrapping is allowed. Append the exact command to retain the full log and failure details.
- For a routine change aim for 4–6 shell calls and about 800 generated tokens including code and tools. Expand for evidence, clarity or correctness. Report the result and check in two short lines, plus any risks or gaps.

### feature

Use the smallest compatible change. Exercise the real entry in the regression. Observe red first when required and reuse the same test in the full suite.

### bug-fix

Prefer turning the original incident directly into a regression test. Confirm failure before fixing the cause. Run the same test in the suite and repeat any distinct original reproduction.

### refactor

Check actual behavior before asserting it. Prove each new test catches a fault on an isolated copy. Use temporary files to keep data URLs out of traces. Move unchanged code mechanically and compare identical probes before and after.

For trusted self-contained Node tests on an isolated host, use the negative control prefix directly with TEST SOURCE MATCH REPLACEMENT [MATCH REPLACEMENT ...] [-- HELPER ...]. Batch edits to one file in one call. Include all transitive helpers. Inspect failed assertions, surviving cases and setup errors separately. This tool does not sandbox code.
