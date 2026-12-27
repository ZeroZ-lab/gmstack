# P3 · Lower the cost of a routine change

Use the 1.3.0 plugin at 48c45c5 on the frozen 44065ea fixture. Measure the six B tasks in [the grid](../../evals/grid/README.md#six-paired-implementation-tasks). Keep the prompts, host rules, executable hooks, routing signals, model and scorer fixed. Keep each run private and export only measurements and hashes. Preserve the existing untracked dist directory, installed plugins and user work. The experiment keeps the package version, CI, verification entry and dependencies fixed.

The user subsequently requested a version bump, commit and push after acceptance. Keep the measured implementation and version metadata in separate commits. Recheck the packaged CLI and tests before pushing main. Tagging and publishing packages are outside this request.

1. Establish costs from actual turn usage and completed commands including failures. Preserve interrupted and failed runs. Do not convert character counts to tokens.
2. Reduce uncached input, output and command totals each by at least 20% against 1.3.0. Require all six strict replays, all hidden probes, correct routes, real regression tests and clean scope. Run a separate confirmation with fresh baseline and candidate sessions. Reject candidates missing a target. Report limits on generalization and keep the default unchanged on failure.
3. Load only needed instructions on shell hosts. Retain every workflow step, project and user precedence, all non-negotiables, gated and complex paths, the real project entry, negative controls, independent review and fresh verification after changes. Reuse evidence only when the complete original conditions are satisfied. Keep diagnostics available on failure. Preserve requests for individual skills and native host routing.
4. Check remaining rule detection and explicit fallback behavior on the final snapshot. The grid forbids delegation, so its scores cannot demonstrate independent review or release readiness. Review the actual delivery separately.

## Decision

The six 1.3.0 runs returned 322,122 characters, including 143,250 from verbatim guidance. Three loaded delivery rules twice. Start with one conditional shell entry for the existing three delivery workflows. Share the actual bundled steps and guardrails. Allow a local task to use a short plan, test and verification record. Resolve eligibility conservatively. Keep full discovery for extensions, pilots, checkpoints and uncertain scope. If a content-only change fails, inspect the measured sources of overhead before changing another variable. Keep the existing entry as rollback and do not cache repository data across tasks.

## Checks

| ID | Depends on | Criterion, inputs and result |
|---|---|---|
| baseline | none | 1. Run evals/grid/run.py and score.py on six B trials. Exercise rejection of missing, stale, mismatched or below-target results with python3 -B -m unittest discover -s evals/grid. |
| workflow | baseline | 3. On fresh and managed fixtures run node --test tests/efficiency.test.mjs tests/check-playbooks.test.mjs tests/skill-policy.test.mjs. Check routing in hooks/routing.md, scripts under skills/gm and their shell and native consumers. Require the complete selected obligations or fallback. |
| trials | workflow | 2. Use separate private directories. Compare the same IDs with evals/grid/compare.py and the stricter three-metric check. Confirm separately. Record outcomes, limits and failure controls in docs/evals. |
| validate | trials | 3–4. Run npm run validate and check the packed entry, custom playbooks and hook syntax. Document behavior and evidence in README and CHANGELOG. |
| all | validate | 4. Run npm test on the integrated snapshot including the existing rule challenges. Check the full delta and request a fresh independent review. |

No CHECKLIST.md exists in this project. Keep the package and CI checks. No protected changes are proposed. Revert the routing hint and optional reader together if a host cannot supply the selected workflow or a scope check fails.

## Evidence and revisions

The original resolver treated an unknown local request as discovery. A linked install could even exit zero with empty output. Tests reproduced both paths. Compare the resolved CLI file with the actual module and preserve custom playbooks named `--local`. Exercises include all three delivery names, pilot and adaptive modes, user workflows, bad anchors, current and legacy tasks and journal conflicts.

The first candidate changed only the hook and reached one of six sessions. Align the gm entry, keep its non-negotiables and execution rules in the selected view, and reuse the full delivery text. Include bounded Git status and tracked paths so a caller can start at the right files. Ignore a user setting that hides untracked changes for this initial read only. Treat names as data. Explicitly omit oversized or unavailable listings.

An intermediate version passed both performance comparisons, but a generated verification script without a root checklist could still need special report checks. Keep the full workflow for repository verify scripts and broken checklist links. Recheck the exact updated plugin, even for changes that only affect fallback behavior. For verbose standalone Node tests supply the existing log helper as an argument array. Verify the installed path, complete failure output and real exit with a nonzero probe.

The original tests, stage requirements, entry points, extensions and release policy stay in force. A cost hint can never excuse missing evidence. The study only counts host-visible shell calls. Startup itself uses Git and reads checkpoint state. See the [paired results](../../docs/evals/2026-12-27-efficiency.md) for the separate measurements and limits.

Two extra grid tasks checked the first qualifying guarded version. The implementation passed both, but the new-input task selected the bug-fix workflow. The shell entry had listed names without the distinction already present in the full skill. Restore that distinction before selection, add a routing regression and rerun the two tasks and the original paired study. Keep the first miss and the additional results separate from the six-task acceptance totals.

One baseline returned the right workflow inside a compound shell command that ended with a failed search. Keep the original missed route and do not count it as a strict pass. Run the resolver alone. Separate local recommendations by workflow while keeping the complete selected playbook and the common rules. Reject an absent, empty or duplicated method before printing a workflow. Split the six cases into two batches of three under high host load. Keep all IDs, prompts and assertions.

In the refactor trials, generating fresh setup scripts repeatedly cost extra calls. An in-memory failure trace embedded both modules four times. A controlled comparison retained the same two failing assertions with file paths and shorter diagnostics. For criterion 3, offer a small, optional Node probe for reviewed standalone tests on an isolated host. Run the original once, make each literal change independently in fresh copies and preserve exit codes and failure details. Reuse the project input checks, restrict child permissions and require the existing full verification and independent review. Test setup failures, file boundaries, mixed outcomes and cleanup in the workflow check.

## Delivery decision

The user explicitly waived further work toward the 20% efficiency target after a choice between waiting for a qualifying default and shipping an optional experiment. The numerical comparator and all quality requirements stay unchanged. The candidate missed two cost limits in the initial comparison and passed the separate repeat. Keep that result, require an explicit request for local delivery, and retain normal workflow selection. Preserve the earlier passing study separately. The final validation checks both original decisions, the opt-in boundary and the program, including all six negative controls. No speed claim is made for the ordinary path.

The probe review found that assertions in hooks, a plain error with the same code and late runtime errors could be mistaken for a failed test body. Block those outcomes, check per-test TAP diagnostics and keep stderr visible. Rerun the six regressions with the final tests.
