---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

For planning alone, stop after the proposal. Keep chat-only or read-only plans and proposed ADRs inline, even when detailed. For design plus implementation, start with `gm`. When called by a playbook, return to its next step.

Restate the goal, constraints and non-goals. Cite applicable PRD or README requirements and derive observable acceptance criteria. Trace callers, callees, data, configuration and tests. List affected files. Resolve conflicts from evidence and state remaining assumptions. For open decisions affecting scope, compatibility or safety, recommend an option and seek confirmation before dependent changes.

## Planning depth

Choose by risk and scope, independently of project tier. Check L3 first.

- **L3**. Plan in detail for cross-module or multi-agent implementation, shared signatures, schemas or contracts, explicit requests for detail, or high risk (e.g. data loss, access changes or concurrency guarantees). Even a one-file change qualifies. In a compact chat proposal, preserve material risks and dependencies.
- **L1**. For an obvious local single-file edit, use one task line with the path, change and expected result.
- **L2**. For other single-module changes, put data, signatures, ordered tasks and acceptance checks in the proposal, tasks or PR.

When edits are allowed, save L3 plans in `.gmstack/plans/<YYYY-MM-DD>-<slug>.md`. Reuse existing plans in `docs/plans/` when resuming. At tier S and above, document lasting decisions in `docs/architecture/adr/`. Before `task.mjs start` for long deliveries, include exact plan and ADR paths alongside code, tests and docs in checkpoint `scope`. Write files only within scope. Commit plans only when requested or required by the project.

## Verification by task

Map each criterion to a task and a concrete input → expected result. Combine applicable checks. Keep predictions separate from observed evidence.

- New behavior and fixes. Specify the failing test, predicted mismatch and passing result. For fixes include the original reproduction alongside the regression test.
- Refactoring. Compare the same public inputs, outputs and errors against a green baseline. Keep tests green throughout. Prove new characterization tests can detect regressions separately.
- Pure docs or configuration. Check links and examples or validate and load the configuration.
- Performance. Compare the same workload before and after against a measurable target.
- Shared contracts, data migrations or staged deployments. Specify rollout order across readers and writers, old/new compatibility tests, conflict handling, rollback triggers and steps, and irreversible effects. Explain what can still read data written by the new version after rollback.

## Chat-only proposals

For standalone chat designs beyond L1, use this format unless the user requests a full implementation plan. Aim for one screen (about 500 Chinese characters or 300 English words). Expand for material risks. Stop after these three parts.

1. Recommend a decision. Cite existing behavior and limits at the producer and consumer. State a measurable success condition.
2. Give one compact table of ordered changes. Each row names the affected path or interface, the contract change and a concrete input → expected result. Cover both success and unsafe or ambiguous cases. Share one verification command.
3. Summarize applicable rollout and recovery steps. List only decisions still needed, with recommended defaults, approval needs and unresolved assumptions.

Keep facts in one place. Omit diagrams, full schemas and implementation bodies unless essential to a decision.

## Plan document

For saved plans and detailed implementation requests, include these sections in order.

- Goal, constraints, non-goals, assumptions and numbered acceptance criteria
- Chosen design and why. Compare material alternatives on ownership, caller impact, compatibility and reversibility. Include applicable rollout and recovery steps.
- Affected data shapes as code, then interfaces with paths, minimal signatures, returns and errors
- Review focus covering up to five likely unspecified cases, expected results and task IDs
- Required approvals per AGENTS.md and delivery rules, including protected changes and new dependencies, or none. Hold affected work pending approval. Recommend independent design review for high-risk decisions.
- Independently reviewable tasks, each with setup and docs included

Give each task an ID, criterion IDs, earlier prerequisites (`dependsOn` or none), inputs, outputs, files and relevant symbols or existing lines. Include the check, command and expected result. Give the full-suite command once. Reuse playbook criteria and checkpoint IDs. Before handing off the plan, check that every criterion has a task and a check.

For parallel work, assign one owner per write path, sequence overlapping edits and specify integration order and checks.

## Output

Return the plan or path, rationale, criteria and pending approvals. Keep L1 to one line. Track deviations, who accepted them and why. Keep disagreements visible.
