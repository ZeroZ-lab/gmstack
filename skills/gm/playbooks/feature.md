# Playbook: feature

**When**: adding new behavior — a feature, an option, an endpoint, a screen.

**Start**: before step 1, create the task list and follow [shared delivery](../references/delivery.md#shared-delivery). Read it now if absent below.

Connect each acceptance criterion to the observed test and real-entry results. Reference existing evidence rather than duplicating reports.

Step 3: check the project's public interfaces, dependency rules and affected callers. Choose how to investigate. Optional tools include git grep -l, `source.mjs` for bounded reads and `feature-context.mjs` to include plan and test guidance. Follow up on missing or truncated evidence before relying on it.

Inspect the final diff. Run final verification alone with its own exit status and log, or cite an eligible complete run.

If `GMSTACK_PILOT=1` or the user requests the pilot, read the [feature pilot](../references/feature-pilot.md) before step 1. Start the journal at step 2. Its candidate checks apply to all extensions, before an authorized commit and again immediately before reporting.

1. Restate the goal and the smallest change that delivers it.
2. Write the acceptance criteria as observable behavior. Use PRD or README requirements when available. Flag missing criteria in the task list for step 6 (PRD-02). Ask once about material ambiguity before affected work. State assumptions for reversible details.
3. Investigate: read the code the feature touches — callers, callees, data, config, existing tests.
4. Plan with the `plan` skill, sized to the change. Write a plan document for high-risk work, changes spanning modules or implementation agents, or changes to shared signatures, schemas or contracts. Flag anything that needs approval (protected files, new dependencies) and stop for it before implementing that part.
5. Implement with the `tdd` skill. Preserve regression evidence for each criterion. Respect project and pilot requirements for test-first work.
6. Update docs the feature changes (README usage, CHANGELOG `Unreleased`). Add missing acceptance criteria to the PRD or README.
7. Record: update CHECKLIST.md rows this work moves (PRD-02, QA-01, QA-02, and any others) with the `checklist` skill, then run its *Count* script. Record only evidence already obtained.
8. Run the `deslop` skill on the diff when manual cleanup is needed or requested. Otherwise confirm scope and proceed to verification.
9. Run the `verify` skill. Reuse the [successful prior run](../references/delivery.md#reusing-the-cleanup-run) if its log covers the final snapshot, command and environment. Otherwise run the full checks and record why.
10. Run the program on the real surface (CLI invocation, HTTP request, browser) for each acceptance criterion and record the command and output.
11. Independent review with the `review` skill, giving the reviewer the acceptance criteria, the full delivery diff and its verification and real-surface results.
12. Fix blocking findings. Apply the [after-review rules](../references/delivery.md#after-review) to every later edit through handoff, including project extensions.
13. Commit only if the user or AGENTS.md allows it, in small verified units (test with or before its code). Never push.
14. Report: what was built, acceptance results, the final verify result and remaining risks using the shared delivery record.
