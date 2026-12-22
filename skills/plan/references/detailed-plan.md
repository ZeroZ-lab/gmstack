# Detailed plan

1. Goal, constraints, non-goals, assumptions and numbered acceptance criteria.
2. Decision and rationale. Compare viable alternatives by ownership, caller impact, compatibility and reversibility. Include applicable rollout and recovery.
3. Data shapes as code. List interfaces by path, minimal signature, return and errors.
4. Up to five likely unspecified cases with expected results and task IDs.
5. Approvals under AGENTS.md and delivery rules (protected changes, new dependencies) or none. Hold affected work until approved. Recommend independent design review for high risk.
6. One row per reviewable task with ID, criterion, dependencies, inputs, outputs, paths and symbols or lines, check, command and expected result. Reuse playbook and checkpoint IDs. Define shared commands and the full suite once.

For parallel work assign one owner per write path, serialize overlaps and specify integration order and checks. Before handoff verify each criterion has a check, each task cites a criterion and command, and dependencies resolve in order.

Return the plan or path, rationale, criteria and pending approvals. See [examples](examples.md) if needed.
