---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

For a standalone planning request, stop after the proposal. If the user requests a chat response only or forbids file edits, return the plan and any proposed ADR inline. Within a delivery playbook, return to its next step after planning.

Restate the goal. Quote PRD or README requirements, or write observable acceptance criteria. Trace callers, callees, data, configuration and tests. List affected files.

Use one task line for an obvious single-file edit. Within one module, put data, signatures and acceptance criteria in tasks or the PR.

For work across modules or agents, or changes to shared signatures, schemas or contracts, write a plan document. When file edits are allowed, save it in `.gmstack/plans/<YYYY-MM-DD>-<slug>.md`. Reuse existing plans in `docs/plans/` when resuming. At tier S and above, document lasting decisions in `docs/architecture/adr/`. Commit plans only when requested or required by the project.

## Plan document

Include these sections in order. For chat-only plans, lead with the decision and keep each fact in one place. Use a compact task table, share commands across rows and reference task IDs for review and rollback. Show only changed shapes and signatures, not implementation bodies. Keep concrete failure cases, migration order, rollback limits and unknowns. Expand on request.

- Goal and acceptance criteria
- Chosen design and why. Compare ownership, interfaces and caller impact for material alternatives.
- Data shapes as code, then interfaces with paths, names, parameters, returns and errors
- Review focus covering up to five likely unspecified cases, expected results and task IDs
- Approvals per AGENTS.md including protected changes and new dependencies, or none
- Independently reviewable tasks, each with setup and docs included

For each task name files and lines to create, modify and test, inputs and outputs across tasks, one failing test with exact values, command and predicted failure, minimal implementation signature, passing command and full suite.

## Output

Return plan or path, design rationale, criteria and pending approvals. Track deviations, who accepted them and why. Keep disagreements visible.
