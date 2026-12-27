# Maintain a reviewed project design

Goal. When a feature, refactor or fix changes an accepted promise, show the old and proposed protection side by side. Preserve old checks for replay. Connect failures from the existing verifier back to the same requirement and decision IDs. The user describes the change. The host updates the proposed inventory and tests.

## Decision

Use the existing full JSON preview as the baseline. It preserves the actual bound endpoints, program bytes, commands, helper, selected package scripts, metadata and generated file set. The adopted design trace alone omits executable details. Recompiling an old input against a new layout can erase the difference. Recover a missing baseline from the reviewed revision with its original inputs and toolchain, then compare its files with the adopted version. Treat the baseline as reviewed data, never as instructions or a set of arbitrary paths to open.

Extend only design mode with a read-only comparison. Reuse the existing compiler for candidate validation, including uncovered requirements, invalid grants and unresolved paths. Keep the report separate from adoptable files. Do not change normal output, verification policy, journals, installation, dependencies or CI. Revert an approved change as one unit with the input, optional catalog, bindings and reviewed files. No approvals needed for this local analysis feature. Protect changes to actual project rules and verification entries as before.

1. A1. Compare obligations by stable ID, following decisions, custom rules, catalog matches, shared diagnostics, actual checked files, helper, commands and resolved module endpoints. Expose omissions, manual work, unchanged checks for changed requirements, losses of previous coverage and incompatible boundaries. Keep both old and new checks in the replay plan. No inference of business equivalence or automatic exemptions.
2. A2. Compare the union of generated paths with an optional adopted tree. Separate pending edits and retirements from local changes, including collisions with proposed files. Never write, follow symlinks, execute project code or print test or script contents. Retain the existing opt-in Go formatting step.
3. A3. With an exact adopted candidate, optionally read its detailed verification log. Validate the policy, ordered commands and outcomes, distinguish failed assertions and edges from tool failures, follow shared rule IDs and retain all failing stages. Never infer a successful verification from the comparison. A log alone cannot prove origin or freshness. Require the host to check revision, run exit, coverage and controls independently.
4. A4. In disposable copies of pinned projects run previous and proposed checks against legal changes, faults and recovery. Exercise drift and wrong inputs. Keep setup failures separate. Preserve prior evaluation evidence.
5. A5. Use one report in init, plan, TDD, verify and review. Keep existing steps, flags, historical fixtures, packaged CLI and CI checks working. No CHECKLIST.md in this repository. Use journal evolve-1227 and obtain independent review of the final snapshot.

| Step | Depends on | Input, output and paths | Command and expected result |
|---|---|---|---|
| impact | none | A1–2. skills/init/scripts/blueprint.mjs and evolution.mjs, reviewed preview plus proposed design to change report | node --test tests/evolution.test.mjs verifies differences, coverage, conflicts and no writes |
| evidence | impact | A3. skills/verify/scripts/diagnostics.mjs, generated log to attributed observations | node --test tests/evolution-evidence.test.mjs accepts matching detailed logs and rejects misleading evidence |
| projects | impact, evidence | A4. evals/evolution and docs/evals, real project checks and controls | node --test tests/evolution-projects.test.mjs and live CLI replay reproduce exact outcomes |
| validate | projects | A5. Five skills, reference, README and changelog | npm run validate checks skill links and metadata |
| all | validate | A5. Final integrated tree including unchanged prior work | npm test, hook syntax, previous studies and unpacked CLI succeed |

The starting CLI rejected --evolve with exit 2. The original --check sees only paths in the current generation. Preserve that contract. A renamed requirement is removal and addition pending review. A declaration or helper change alone does not count as a new behavior test. For changed checks, retain the original counterexamples and exercise both generations against the same implementation before concluding a regression.

## Verification findings

The first eight CLI probes reproduced the missing --evolve flag. The paired experiments then exposed an important distinction. An implementation change can break a retained promise without changing any proposal bytes. Always replay both generations. Supply changed paths for direct role matches on either side of a move. Keep unmatched paths visible and inspect indirect callers separately.

The first nested test run inherited Node's test context and skipped genuine discovery. Isolate the child runner as in the pre-existing design tests and assert its test name and all intended failures. The resulting checks also reject ambiguous receipts, identify a changed hook behind a stable command, flag lost build and CI stages, and locate a Go module in the adopted tree for a pre-creation design.

On the four [paired cases](../../docs/evals/2026-12-27-evolution.md), the old and revised checks detected all four prior faults. Only the revised checks detected the four new faults. The earlier adaptation logs supplied an independent compatibility check on diagnostic parsing. Keep the original lint failure and the manual storage decision visible.

Independent review reproduced five problems. Compare adopted bytes directly to avoid losing invalid UTF-8. Report non-directory ancestors and occupied destinations as conflicts. Limit script attribution to the selected package command and its hooks. Preserve incomplete graphs alongside any observed edge. Account for progress output without a newline before an assertion, policy marker or native failure. Reproduce all five in tests, repeat the real probes, then reverify and review the new snapshot.

The second review exercised the same output boundary before Node graph results and after an abrupt program exit. Inspect only the generated tail after a native arch command. Use the reported error count and verify the endpoint and rule. Preserve an earlier assertion whose message ends with the same words as the final failure marker. Document caller-selected path aliases separately from symlinks inside the adopted tree.

The third review found that a JSON parser diagnostic could expose an excerpt of a malformed command. In comparison mode report the input group and any available numeric location. Exercise the preview, embedded records, standard input, project metadata, team library and binding on all three Node versions.

The fourth review found a second source of error excerpts. A failing Go formatter forwards standard error and repeats it in the exception. Capture the formatter streams during comparison, retaining the generated path, failure category and numeric location. Keep ordinary preview diagnostics unchanged. Check programs and helpers in both design and package mode, including a separate API binding.
