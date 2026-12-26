# Playbook: bug-fix

**When**: something is broken, throwing, wrong, or failing — even when the cause looks obvious. If the user wants only a diagnosis, use [investigation](investigation.md).

**Start**: before step 1, create the task list, note UTC start and follow [shared delivery](../references/delivery.md#shared-delivery). Read it now if absent below.

If a safe local project check includes the reported incident, run it on unchanged production code before narrowing the reproduction. Distinguish a setup failure from the symptom. Use documented local recovery when available and retry. Inspect the failing step even if the wrapper exits zero. Keep the setup and original evidence for handoff. If the check is unsafe, expensive or unavailable, record why and use the smallest faithful reproduction.

Every line that ships traces to evidence. A change that "might help" is a hypothesis, not a fix; if evidence refutes it, revert it.

1. Restate the goal: the symptom (what happens), the expected behavior, and where it was seen.
2. **Build a feedback loop**: one command that drives the real bug path and asserts the user's exact symptom — a failing test, a CLI run diffed against expected output, a curl, a browser script. Run it and record the command and its red output. No red-capable command → do not start hypothesizing; try harder (fixture input, replayed payload, throwaway harness, more repetitions for flaky bugs), and if it is truly impossible, say what you tried and ask for access or a captured artifact.
3. **Minimize**: cut inputs, steps, and config one at a time, rerunning the loop each time, until every remaining element is needed to go red.
4. **Hypothesize**: test a falsifiable explanation against the reproduction. If several causes fit, rank them and run the cheapest check that distinguishes them. Change one variable at a time. Tag any temporary debug output with a unique prefix (e.g. `[DBG-7f3a]`) so it can be removed by one search. Two failed fixes on the same assumption → read [attack-the-premise](../references/principles.md#attack-the-premise).
5. **Confirm the root cause** with runtime evidence, and trace it to the first place the system went wrong (see [fix-root-causes](../references/principles.md#fix-root-causes)). Run `plan` before step 6 when required by [gm execution](../SKILL.md#execution) or when changing an interface, schema, ownership, or a security or concurrency guarantee.
6. **Regression test**: invoke the `tdd` skill, then turn the minimized repro into a test at a correct seam; its red run must show the user's symptom. No correct seam → record that as a finding and keep the step-2 loop as the regression check.
7. **Fix**: the smallest change the evidence justifies.
8. Clean up: remove every tagged debug line (search for the prefix) and any throwaway harness. Keep the original reproduction runnable through final verification.
9. Record: update affected CHECKLIST.md rows (QA-02 and others) with the `checklist` skill and run its *Count* script; add an open risk if no correct test seam existed; add a CHANGELOG `Unreleased` entry. Record only evidence already obtained.
10. Invoke the `deslop` skill on the diff.
11. Rerun the regression test and the original, un-minimized step-2 loop: both green. Run the `verify` skill on the final delivery. Reuse the [successful cleanup run](../references/delivery.md#reusing-the-cleanup-run) if its log covers the final snapshot, command and environment. Otherwise run the full checks and record why.
12. Independent review with the `review` skill, giving the reviewer the symptom, root cause, full delivery diff and final before/after evidence.
13. Fix blocking findings. Apply the [after-review rules](../references/delivery.md#after-review) to every later edit through handoff, including project extensions.
14. Commit only if the user or AGENTS.md allows it, the regression test with or before the fix. Never push.
15. Report: what was broken; the root cause and the evidence for it; the fix; the red output before and the green output after (trimmed to the assertion and counts), as tdd evidence lines; the final verify result; review verdict; CHECKLIST rows changed and the *Count* output; principles applied; what is not verified.
