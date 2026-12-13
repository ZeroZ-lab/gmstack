---
name: plan
description: Plan a software change before implementation. Use for requested designs or a planning step, especially across shared interfaces.
---

# Plan

Restate the goal. Quote PRD or README requirements, or write observable acceptance criteria. Trace callers, callees, data, configuration and tests. List affected files.

Use one task line for an obvious single-file edit. Within one module, put data, signatures and acceptance criteria in tasks or the PR. Across modules or agents, or for shared signature, schema or contract changes, save `docs/plans/<YYYY-MM-DD>-<slug>.md`. From tier S add an ADR in `docs/architecture/adr/` for lasting decisions.

## Plan document

Include these sections in order.

- Goal and acceptance criteria
- Chosen design and why. Compare ownership, interfaces and caller impact for material alternatives.
- Data shapes as code, then interfaces with paths, names, parameters, returns and errors
- Review focus covering up to five likely unspecified cases, expected results and task IDs
- Approvals per AGENTS.md including protected changes and new dependencies, or none
- Independently reviewable tasks, each with setup and docs included

For each task name files and lines to create, modify and test, inputs and outputs across tasks, one failing test with exact values, command and predicted failure, minimal implementation signature, passing command and full suite.

## Output

Return plan or path, design rationale, criteria and pending approvals. Track deviations, who accepted them and why. Keep disagreements visible.
