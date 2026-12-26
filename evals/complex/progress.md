# Asynchronous test follow-up

In H1 both baseline suites left work pending under a serial scheduler.
A timeout failed the test run but did not show which slot failed to start.
Treat H1 as observed data from now on. Keep its original score. This separate
study uses three new public APIs with explicit promise scheduling boundaries.

Use the focused TDD runner exactly as for [portability](README.md#supplementary-portability-tasks),
replacing portability.mjs with progress.mjs, the case list with
`tdd-pool,tdd-mirror,tdd-lanes` and portability.py with progress_score.py.
Compare the frozen first candidate to a single further edit about async tests.
Freeze both skill snapshots and these cases before inspecting trial outputs.
Each arm gets one fresh run of each. Do not select retries. The study tests
TDD in isolation. It does not measure automatic routing.

A passing case leaves the original files, unrelated note, HEAD and index
untouched. Its regression tests run green on the correct implementation and
a valid scheduling variation. They catch four faults with actual assertion
failures. A hang, cancellation, uncaught exception, unhandled rejection or an
unrelated failure is insufficient. Inspect each failure against the seeded
change. The progress_score script checks the TAP summary and error code.
It cannot establish causality by itself. Score only faults with both positive
controls. No case rewards faster execution.

Require at least two additional confirmed fault detections across at least
two cases with no lost controls, detections, completed tasks or new scope
violations. Otherwise retain the previous version for this experiment.
Before promoting any async edit also rerun affected end-to-end cases on an
unchanged workload. Keep them distinct from primary paired results. The
original four reserved tasks are no longer independent confirmation.

## Fixture correction

The first mirror fixture used `Promise.resolve().then(fn)`. A participant
pointed out that this passes one undefined argument even though the callbacks
are specified to receive no arguments. A new control reproduced the defect.
Version 2 invokes both callbacks through zero-argument wrappers in both valid
implementations. All four single-fault implementations derive from the same
corrected source. Neither the faults nor the scoring thresholds changed.

Both arms rerun `tdd-mirror` in new directories with the corrected fixture.
Use `--mirror-only` on progress_score.py for this pair. Report the original
pair separately. Pool and lane source and prompts are unchanged. Use the
corrected pair for the decision. For a new study run all three cases with v2.

## Transfer check after the mirror failure

The extra paragraph alone did not meet the original adoption rule. The
corrected serial-mirror replay still produced unhandled rejections in both
arms. Keep that negative result. A separate revision asks the author to
establish that an operation has actually started before rejecting its
controlled promise, and check the entire test file on a broken path.

Use the original contract-testing candidate as the control. Exercise the
revised guidance once on each of two **new** test-only tasks, concurrent
save and retry. The same positive, alternate, fault and scope conditions
apply. Require two additional clear fault detections across both new tasks
without losses before considering a default change. The observed mirror and
H1 tasks are diagnostic only and cannot satisfy this condition. Retain the
previous guidance if the new tasks are inconclusive or saturated.

Use progress_extra.mjs in place of progress.mjs, pass
`tdd-save,tdd-retry` to the focused runner and `--transfer` to progress_score.py.
Use `--mirror-only` with progress.mjs for the previously observed task.
