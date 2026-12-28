---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

For planning alone stop at the proposal. With implementation start in `gm` and return to its next step. Keep chat-only and read-only plans and ADRs inline.

Derive observable criteria and non-goals from the request, constraints and PRD or README. Cite project boundaries, callers and existing checks. Reuse working behavior. [Trace indirect consumers](references/impact.md) for impact assessments or uncertain interfaces. Resolve conflicts from evidence, flag gaps and confirm material decisions before dependent work.

For new projects, changed boundaries, bindings or generated checks consult the [rule library](../init/references/rule-library.md) and follow [design planning](../init/references/generated-checks.md#plan).

## Planning depth

- **L3** first, even for one file. Cross-module or multi-agent implementation, shared interfaces, schemas or contracts, requested detail or high risk (data loss, access, concurrency).
- **L1** clear local edit. Name the change and check.
- **L2** other single-module changes. Include contracts, dependencies and checks.

## Sequencing

- For design-changing unknowns, give the cheapest decisive probe, input, pass condition and fallback. For planning alone leave it unrun.
- Order tasks by dependency and risk. Prefer a vertical slice where useful. Replan on contrary evidence, repeated failure or scope change. Pause affected work, preserve valid evidence, revise steps and record rationale, approver and disagreements. Reuse in-scope checkpoints.

## Verification by task

Map each criterion to a task and input → expected result. Check prerequisites, missing dependencies and where blocked checks can run. Combine compatible checks. Separate predictions from evidence.

- Features and fixes need an observable regression check. Honor test-first rules. Replay original failures.
- Refactors need identical public probes against a green baseline, including errors. Prove tests detect faults.
- Docs and config need link, example or load checks. Measure performance on identical workloads against a target.
- Shared contracts, migrations and staged releases need reader/writer rollout order, compatibility both ways, rollback triggers, irreversible effects and data readability after rollback.

## Chat-only proposals

Match the requested format. Include recommendation, tradeoffs, risks and acceptance checks.

## Plan document

Use the [detailed format](references/detailed-plan.md) for saved or detailed plans. Each task names its criterion, prerequisites (`dependsOn` or none) and runnable command or ID.

When writes are allowed, save L3 under `.gmstack/plans/<YYYY-MM-DD>-<slug>.md`. Resume existing `docs/plans/` in place. For S/C keep lasting decisions in `docs/architecture/adr/`. Scope exact plan, ADR and delivery paths before `task.mjs start`. Write only in scope. Commit plans only if required or requested.
