---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

For a standalone planning request, stop after the proposal. If the user requests a chat response only or forbids file edits, return the plan and any proposed ADR inline. Within a delivery playbook, return to its next step after planning.

Restate the goal. Quote PRD or README requirements, or write observable acceptance criteria. Trace callers, callees, data, configuration and tests. List affected files.

Use one task line for an obvious single-file edit. Within one module, put data, signatures and acceptance criteria in tasks or the PR.

For work across modules or agents, or changes to shared signatures, schemas or contracts, write a plan document. When file edits are allowed, save it in `.gmstack/plans/<YYYY-MM-DD>-<slug>.md`. Reuse existing plans in `docs/plans/` when resuming. At tier S and above, document lasting decisions in `docs/architecture/adr/`. Commit plans only when requested or required by the project.

## Chat-only proposals

For a standalone design in chat, use this shorter format unless the user requests a full implementation plan. Aim for one screen (about 500 Chinese characters or 300 English words). Expand for material risks. Stop after these three parts.

1. Recommend a decision. Cite existing behavior and limits at the producer and consumer. State a measurable success condition.
2. Give one compact table of ordered changes. Each row names the affected path or interface, the contract change and a concrete input → expected result. Cover both success and unsafe or ambiguous cases. Share one verification command.
3. Give the rollout order, how to roll back and what cannot be recovered. List only decisions still needed, with recommended defaults, approval needs and unresolved assumptions.

Keep facts in one place. Omit diagrams, full schemas and implementation bodies unless essential to a decision.

## Plan document

For saved plans and detailed implementation requests, include these sections in order.

- Goal and acceptance criteria
- Chosen design and why. Compare ownership, interfaces and caller impact for material alternatives.
- Data shapes as code, then interfaces with paths, names, parameters, returns and errors
- Review focus covering up to five likely unspecified cases, expected results and task IDs
- Approvals per AGENTS.md including protected changes and new dependencies, or none
- Independently reviewable tasks, each with setup and docs included

For each task name files and lines to create, modify and test, inputs and outputs across tasks, one failing test with exact values, command and predicted failure, minimal implementation signature, passing command and full suite.

## Output

Return plan or path, design rationale, criteria and pending approvals. Track deviations, who accepted them and why. Keep disagreements visible.
