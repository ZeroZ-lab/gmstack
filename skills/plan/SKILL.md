---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

For planning alone, stop at the proposal. Keep read-only or chat-only plans and ADRs inline. For design plus implementation start with `gm`. Inside a playbook resume its next step.

Derive observable criteria and non-goals from the request, constraints and PRD or README. Trace callers, callees, data, config and tests. Cite paths, reuse working behavior and resolve conflicts from evidence. Flag gaps. Recommend defaults for open scope, compatibility or safety decisions and confirm before dependent changes.

For an impact assessment or an uncertain shared boundary, [trace indirect consumers](references/impact.md). Distinguish necessary edits from callers that inherit the change and need verification.

## Planning depth

- **L3**. Check first at any tier, even for one file. Cross-module or multi-agent implementation, shared signatures, schemas or contracts, explicit detail requests or high risk (data loss, access changes, concurrency).
- **L1**. Obvious local single-file edit without material unknowns. Give one line with path, change and expected result.
- **L2**. Other single-module work. Give data, signatures, ordered tasks and checks inline, in tasks or PR.

## Sequencing

- If an unknown could change the design, put the cheapest decisive probe first. Give input, pass condition and fallback on failure or uncertainty. For planning alone propose it without running it.
- Prefer vertical slices pairing behavior, checks, setup and docs. Separate only real prerequisites. Detail the next milestone, outline later outcomes, dependencies, risks and checks, then refine before execution.
- Replan on contrary evidence, scope changes or repeated failures. Pause affected work, replace obsolete steps, preserve valid results and recheck affected criteria. Record decision, rationale, approver and disagreements. Reuse checkpoints within approved scope.

## Verification by task

Map each criterion to a task and input → expected result. Check command prerequisites. Name missing dependencies and where blocked checks can run. Separate predictions from evidence. Combine applicable checks.

- Features and fixes. Plan a failing test, predicted mismatch and passing result. For fixes replay the original bug.
- Refactor. Compare public outputs and errors on identical inputs to a green baseline throughout. Prove characterization tests catch regressions.
- Docs or config. Check links and examples or validate and load configuration.
- Performance. Compare identical workloads against a measurable target.
- Shared contracts, migrations or staged releases. Cover reader/writer rollout order, old/new compatibility tests, conflicts, rollback triggers and steps, irreversible effects and new data readability after rollback.

## Chat-only proposals

For L1 keep one line. For detailed requests follow the plan document below. Otherwise aim for one screen (500 Chinese characters or 300 English words). Expand for material risks. Avoid repetition and unnecessary code, diagrams or schemas.

1. One sentence on the decision, producer and consumer limits and measurable success.
2. One ordered table (usually 2–4 rows) grouping paths by outcome. Include changes, dependencies, input → expected result for success and unsafe or ambiguous cases, and one shared verification command.
3. One short paragraph on applicable rollout, recovery, assumptions, approvals and decisions with defaults.

## Plan document

For saved or detailed plans, read the plan skill’s [detailed format](references/detailed-plan.md). Each task names its criterion, earlier prerequisites (`dependsOn` or none) and a runnable command or command ID.

When edits are allowed, save L3 in `.gmstack/plans/<YYYY-MM-DD>-<slug>.md`. Resume existing `docs/plans/` in place. At tier S or above record lasting decisions in `docs/architecture/adr/`. Before `task.mjs start` scope exact plan and ADR paths alongside code, tests and docs. Write only in scope. Commit plans only on request or project requirement.
