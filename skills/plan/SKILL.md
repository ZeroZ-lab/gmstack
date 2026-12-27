---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

For planning alone, stop at the proposal. Keep read-only or chat-only plans and ADRs inline. For design plus implementation start with `gm`. Inside a playbook resume its next step.

Derive observable criteria and non-goals from the request, constraints and PRD or README. Identify project boundaries, affected callers and enforcing checks. Cite paths, reuse working behavior and resolve conflicts from evidence. Flag gaps. Recommend defaults for open scope, compatibility or safety decisions and confirm before dependent changes.

For an impact assessment or an uncertain shared boundary, [trace indirect consumers](references/impact.md). Distinguish necessary edits from callers that inherit the change and need verification.

When a project boundary changes, check the approved brief and existing rules. Use the [architecture rule library](../init/references/rule-library.md) to propose a missing check. For a new project, [trace requirements to checks](../init/references/design.md) before choosing a layout. Identify the allowed change and the counterexample that would distinguish it.

When taking a design into an existing package, [check its bindings](../init/references/adaptation.md). Separate a public API or tooling mismatch from a change to the promised behavior. Plan the baseline, violation and recovery against the same project revision.

For a reviewed design, [compare the proposal](../init/references/evolution.md) with `--evolve`. Keep unchanged IDs, trace changed paths on both sides and plan a discriminating test for each coverage gap. Resolve conflicting or retired obligations with the owner.

For generated checks, [plan a rule challenge](../verify/references/challenge.md). Choose a plausible defect, its first expected failure and a different legal implementation. Flag duplicates and obligations without a control.

## Planning depth

- **L3**. Check first at any tier, even for one file. Cross-module or multi-agent implementation, shared signatures, schemas or contracts, explicit detail requests or high risk (data loss, access changes, concurrency).
- **L1**. Clear local edit with no material unknowns. Identify the change and check.
- **L2**. Other single-module work. Include relevant contracts, dependencies and checks.

## Sequencing

- If an unknown could change the design, put the cheapest decisive probe first. Give input, pass condition and fallback on failure or uncertainty. For planning alone propose it without running it.
- Connect each outcome to a check. Use a vertical slice when useful. Order work by real dependencies and risks.
- Replan on contrary evidence, scope changes or repeated failures. Pause affected work, replace obsolete steps, preserve valid results and recheck affected criteria. Record decision, rationale, approver and disagreements. Reuse checkpoints within approved scope.

## Verification by task

Map each criterion to a task and input → expected result. Check command prerequisites. Name missing dependencies and where blocked checks can run. Separate predictions from evidence. Combine applicable checks.

- Features and fixes. Identify the observable mismatch and expected result. Honor any test-first requirement. For fixes replay the original bug.
- Refactor. Compare public outputs and errors on identical inputs to a green baseline throughout. Prove characterization tests catch regressions.
- Docs or config. Check links and examples or validate and load configuration.
- Performance. Compare identical workloads against a measurable target.
- Shared contracts, migrations or staged releases. Cover reader/writer rollout order, old/new compatibility tests, conflicts, rollback triggers and steps, irreversible effects and new data readability after rollback.

## Chat-only proposals

Match detail to the decision and the user's format. Include the recommendation, material tradeoffs, risks and acceptance checks. Keep requested detailed plans in chat when asked.

## Plan document

For saved or detailed plans, read the plan skill’s [detailed format](references/detailed-plan.md). Each task names its criterion, earlier prerequisites (`dependsOn` or none) and a runnable command or command ID.

When edits are allowed, save L3 in `.gmstack/plans/<YYYY-MM-DD>-<slug>.md`. Resume existing `docs/plans/` in place. At tier S or above record lasting decisions in `docs/architecture/adr/`. Before `task.mjs start` scope exact plan and ADR paths alongside code, tests and docs. Write only in scope. Commit plans only on request or project requirement.
