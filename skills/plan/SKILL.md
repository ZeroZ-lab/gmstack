---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

Planning alone ends at the proposal. Keep chat-only or read-only plans and proposed ADRs inline. For design plus implementation start with `gm`. Within a playbook return to its next step.

Derive observable acceptance criteria from the goal, constraints and applicable PRD or README. Identify non-goals. Trace actual callers, callees, data, config and tests. Reuse working behavior. Cite affected paths, resolve conflicts from evidence and flag missing context. For open scope, compatibility or safety decisions, recommend a default and confirm before dependent changes.

## Planning depth

Check L3 first, independently of project tier.

- **L3**. Cross-module or multi-agent implementation, shared signatures, schemas or contracts, explicit detail requests or high risk (data loss, access changes, concurrency). Even one file qualifies.
- **L1**. Obvious local single-file edit with no material unknowns. Return one line with path, change and expected result.
- **L2**. Other single-module changes. Give data, signatures, ordered tasks and acceptance checks inline, in tasks or PR.

When edits are allowed save L3 in `.gmstack/plans/<YYYY-MM-DD>-<slug>.md`. Resume existing `docs/plans/` in place. At tier S and above record lasting decisions in `docs/architecture/adr/`. Before `task.mjs start` include exact plan and ADR paths alongside code, tests and docs in checkpoint scope. Write only within scope. Commit plans only on request or project requirement.

## Sequencing

If an unknown could invalidate the design, put the cheapest decisive probe before dependent work. Specify input, pass condition and fallback on failure or inconclusive evidence. In planning alone propose the experiment without running it.

Prefer vertical slices. Pair each behavior with its check and necessary setup and docs. Separate only real prerequisites. For long work detail the next milestone first. Keep later outcomes, dependencies, risks and checks explicit. Refine before execution.

Replan when evidence contradicts an assumption, scope shifts or failures repeat. Pause affected work, replace obsolete steps, preserve valid results and recheck affected criteria. Record the decision, rationale, approver and disagreements. Reuse existing checkpoints for the next action. Respect fixed scope and approvals.

## Verification by task

Map each criterion to a task and concrete input → expected result. Check prerequisites for proposed commands. Flag missing dependencies and state where blocked checks can run. Separate predictions from evidence. Combine applicable checks.

- Features and fixes. Failing test, predicted mismatch and passing result. For fixes also replay the original reproduction.
- Refactor. Compare public outputs and errors on identical inputs to a green baseline throughout. Separately prove characterization tests catch regressions.
- Docs or config. Check links and examples or validate and load configuration.
- Performance. Compare identical workloads against a measurable target.
- Shared contracts, migrations or staged deployment. Cover reader/writer rollout order, old/new compatibility tests, conflicts, rollback triggers, steps, irreversible effects and readability of new data after rollback.

## Chat-only proposals

Beyond L1, unless asked for a detailed implementation plan, aim for one screen (about 500 Chinese characters or 300 English words). Expand for material risks. Stop after these three parts.

1. One sentence on the decision, current producer and consumer limits and measurable success.
2. One ordered table, typically 2–4 rows. Group related paths by outcome. Give the change and input → expected result. Cover success and unsafe or ambiguous cases, dependencies and one shared verification command.
3. One short paragraph on applicable rollout and recovery, unresolved assumptions, approvals and decisions with defaults.

State each fact once. Omit implementation bodies, diagrams and full schemas unless essential.

## Plan document

For saved or detailed plans, cover in order:

- Goal, constraints, non-goals, assumptions and numbered criteria
- Decision and rationale. Compare material alternatives on ownership, caller impact, compatibility and reversibility. Include applicable rollout and recovery.
- Affected data shapes as code and interfaces by path, minimal signature, return and errors
- Up to five likely unspecified cases with expected results and task IDs
- Approvals per AGENTS.md and delivery rules (protected changes, new dependencies) or none. Hold affected work until approved. Recommend independent design review for high risk.
- Independently reviewable tasks. Use one row per task with ID, criteria, earlier prerequisites (`dependsOn` or none), inputs, outputs, paths and symbols or existing lines, check, command and expected result. Define shared commands and the full suite once.

Reuse playbook and checkpoint IDs. For parallel tasks assign one owner per write path, sequence overlaps and specify integration order and checks. Before handoff verify coverage in both directions. Every criterion has a check. Each task names its criterion and a runnable command or command ID. Dependencies resolve in order.

Return the plan or path, rationale, criteria and pending approvals. For optional worked examples see [examples](references/examples.md).
