# Playbook: feature

**When**: adding new behavior — a feature, an option, an endpoint, a screen.

**Start**: before step 1, create the task list and note UTC start. Follow gm execution and [shared delivery](../references/delivery.md#shared-delivery) throughout. Read it now if absent below. Defer cleanup and reporting skills until their first use.

Use one row per criterion from step 2 through handoff. Keep the expected result, test and separate real-entry evidence together. Reference it in the plan and report. Preserve every required artifact.

Step 3: use known paths or git grep -l, then run node <gm directory>/scripts/source.mjs before any direct source read. Use explicit symbol or range reads. It emits merged, bounded windows with file and line provenance, deduplicates repeated blocks and exits nonzero for missing matches, unsafe paths, binary input or omitted ranges. Read the relevant definitions, callers, configuration and tests together. Follow gaps with narrower requests. Reuse visible evidence through steps 4–5. A missing tool or nonzero result is an incomplete investigation. Narrow the request, or record the omission and its impact before using a direct read.

On shell hosts include `node <gm directory>/scripts/feature-context.mjs` in that batch. Apply the full plan, TDD and good-test rules in order. Read originals if missing or truncated. Native hosts invoke skills normally.

Keep edits, red/green runs and real-entry checks distinct. Inspect the fresh diff. Run final verification alone in the foreground with its own exit status and log, or cite an eligible standalone cleanup run.

If `GMSTACK_PILOT=1` or the user requests the pilot, read the [feature pilot](../references/feature-pilot.md) before step 1. Start the journal at step 2. Its candidate checks apply to all extensions, before an authorized commit and again immediately before reporting.

1. Restate the goal and the smallest change that delivers it.
2. Write the acceptance criteria as observable behavior. Use PRD or README requirements when available. Flag missing criteria in the task list for step 6 (PRD-02). Ask once about material ambiguity before affected work. State assumptions for reversible details.
3. Investigate: read the code the feature touches — callers, callees, data, config, existing tests.
4. Plan with the `plan` skill, sized to the change. Write a plan document for high-risk work, changes spanning modules or implementation agents, or changes to shared signatures, schemas or contracts. Flag anything that needs approval (protected files, new dependencies) and stop for it before implementing that part.
5. Implement with the `tdd` skill, one vertical slice per acceptance criterion. Keep each slice's red and green evidence.
6. Update docs the feature changes (README usage, CHANGELOG `Unreleased`). Add missing acceptance criteria to the PRD or README.
7. Record: update CHECKLIST.md rows this work moves (PRD-02, QA-01, QA-02, and any others) with the `checklist` skill, then run its *Count* script. Record only evidence already obtained.
8. Run the `deslop` skill on the diff.
9. Run the `verify` skill. Reuse the [successful cleanup run](../references/delivery.md#reusing-the-cleanup-run) if its log covers the final snapshot, command and environment. Otherwise run the full checks and record why.
10. Run the program on the real surface (CLI invocation, HTTP request, browser) for each acceptance criterion and record the command and output.
11. Independent review with the `review` skill, giving the reviewer the acceptance criteria, the full delivery diff and its verification and real-surface results.
12. Fix blocking findings. Apply the [after-review rules](../references/delivery.md#after-review) to every later edit through handoff, including project extensions.
13. Commit only if the user or AGENTS.md allows it, in small verified units (test with or before its code). Never push.
14. Report: what was built; a table of acceptance criteria, each with its test (tdd red/green line) and its real-surface run (command → output); the chosen shape and why; the final verify result; review verdict and how each finding was resolved; CHECKLIST rows changed and the *Count* output; principles applied; what is not done or not verified.
