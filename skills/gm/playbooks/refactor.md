# Playbook: refactor

**When**: restructuring code without changing what it does — renaming, extracting, moving, simplifying, replacing an internal API, migrating callers.

**Start**: before step 1, create the task list from the steps below: one `TaskCreate` per step, verbatim. If `TaskCreate` is listed but not loaded, load it first with `ToolSearch` (`select:TaskCreate,TaskUpdate,TaskList`). A step that names a skill invokes it with the Skill tool, even when the change looks trivial.

The contract is **behavior unchanged**, proven by tests that ran before and after. A refactor that changes behavior is a feature or a fix: stop and switch playbooks.

Start a [field observation](../references/delivery.md#field-observations) when taking the task and include it in the delivery report.

1. Restate the goal: what gets simpler, and the target shape.
2. Investigate: read the code and list every caller of what will change.
3. **Pin current behavior.** Capture representative public inputs and their outputs, errors and compatibility guarantees. Record the tests or runnable probes that demonstrate each guarantee. Where coverage is missing, add characterization tests first, at a public seam, asserting what the code does today (even where that looks wrong — note it, do not fix it). Prove each new test can fail with the `tdd` skill's *Code written before its test* procedure.
4. Run the `verify` skill and keep the result as the **baseline**.
5. Plan the units with the `plan` skill when the change crosses a module boundary or alters a shared signature. Read [subtract-before-adding](../references/principles.md#subtract-before-adding) and [verifiable-units](../references/principles.md#verifiable-units): delete dead code first, then reshape, one unit at a time. A new internal API ships together with the migration of every caller and the deletion of the old one.
6. For each unit: make the change, run the tests, keep them green. **Never edit a test's assertions to make it pass** — a test that fails means behavior changed. Moving or renaming a test without changing what it asserts is fine.
7. Record: update CHECKLIST.md rows this moves (DEV-09, DEV-10, ARC-02 and others) with the `checklist` skill and run its *Count* script. Record only evidence already obtained.
8. Run the `deslop` skill on the diff.
9. Run the `verify` skill. Every step that passed in the baseline must still pass. Repeat the same public inputs and compare outputs, errors and compatibility with the original baseline. For a changed test count, map affected assertions to their surviving tests or probes. A lower count can pass with equivalent coverage and any required approval for test deletions. An unexplained gap blocks handoff even at the same or a higher count. Reuse the [successful cleanup run](../references/delivery.md#reusing-the-cleanup-run) if its log covers the final snapshot, command and environment. Otherwise run the full checks and record why.
10. Independent review with the `review` skill. Give the reviewer the final delivery diff and baseline comparison. Ask them to check each affected guarantee against its baseline evidence and inspect the mapping for moved or consolidated assertions.
11. Fix blocking findings. Apply the [after-review rules](../references/delivery.md#after-review) to every later edit through handoff, including project extensions.
12. Commit only if the user or AGENTS.md allows it, one commit per unit. Never push.
13. Report: what changed shape and why; the baseline and final verify results side by side, with test counts; characterization tests added (and any surprising behavior they pinned); review verdict; CHECKLIST rows and *Count* output; principles applied.
