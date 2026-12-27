# Playbook: bug-fix

**When**: something is broken, throwing, wrong, or failing — even when the cause looks obvious. If the user wants only a diagnosis, use [investigation](investigation.md).

**Start**: before step 1, create the task list and follow [shared delivery](../references/delivery.md#shared-delivery). Read it now if absent below.

If a safe local project check includes the reported incident, run it on unchanged production code before narrowing the reproduction. Distinguish a setup failure from the symptom. Use documented local recovery when available and retry. Inspect the failing step even if the wrapper exits zero. Keep the setup and original evidence for handoff. If the check is unsafe, expensive or unavailable, record why and use the smallest faithful reproduction.

Keep the fix tied to observed behavior. If a reproduction remains unavailable, report the gap and do not claim a verified fix.

1. Restate the goal: the symptom (what happens), the expected behavior, and where it was seen.
2. **Build a feedback loop**: one command or reproducible probe that exercises the reported failure. Record the original result. If reproduction is blocked, investigate with available evidence, identify what is missing and keep uncertainty visible.
3. **Minimize** the reproduction where this helps isolate the cause. Preserve the original scenario.
4. **Hypothesize** and distinguish plausible causes using evidence. Revisit assumptions when tests contradict them.
5. **Confirm the root cause** with runtime evidence, and trace it to the first place the system went wrong (see [fix-root-causes](../references/principles.md#fix-root-causes)). Run `plan` before step 6 when required by [gm execution](../SKILL.md#execution) or when changing an interface, schema, ownership, or a security or concurrency guarantee.
6. **Regression test**: invoke the `tdd` skill, then cover the reported symptom through a reliable interface. Confirm the test detects the original failure. No correct seam → record that as a finding and keep the step-2 loop as the regression check.
7. **Fix**: the smallest change the evidence justifies.
8. Clean up temporary diagnostics. Keep the original reproduction runnable through final verification.
9. Record: update affected CHECKLIST.md rows (QA-02 and others) with the `checklist` skill and run its *Count* script; add an open risk if no correct test seam existed; add a CHANGELOG `Unreleased` entry. Record only evidence already obtained.
10. Invoke the `deslop` skill on the diff when manual cleanup is needed or requested. Otherwise confirm scope and proceed to verification.
11. Rerun the regression test and the original, un-minimized step-2 loop: both green. Run the `verify` skill on the final delivery. Reuse the [successful prior run](../references/delivery.md#reusing-the-cleanup-run) if its log covers the final snapshot, command and environment. Otherwise run the full checks and record why.
12. Independent review with the `review` skill, giving the reviewer the symptom, root cause, full delivery diff and final before/after evidence.
13. Fix blocking findings. Apply the [after-review rules](../references/delivery.md#after-review) to every later edit through handoff, including project extensions.
14. Commit only if the user or AGENTS.md allows it, the regression test with or before the fix. Never push.
15. Report: cause, fix, original failing and passing results, remaining uncertainty and the shared delivery evidence.
