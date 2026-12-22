# Plan quality and usage

Optimize the installed skill source against c929526. Preserve read-only proposals, L1 brevity, approval and migration rules. No release, new dependencies or checkpoint schema changes. No protected changes.

1. **quality / AC1**. Exercise the tinycalc chat fixture through stepPasses in tests/flow-score.test.mjs. Two examples alone currently pass. Require a located change and runnable check in evals/flow.json. Check feature-context.mjs for the new delivery guidance via tests/check-playbooks.test.mjs. Run node --test tests/flow-score.test.mjs tests/check-playbooks.test.mjs. Keep the existing chat and migration controls.
2. **study / AC2**, dependsOn quality for final analysis. Freeze evals/plan-study.json and rubric before new trials. Compare original and revised skills/plan/SKILL.md with isolated Codex sessions. Keep examples on demand. Require unique traces, matching scenarios and versions, unchanged workspaces, separate semantic grades and token totals. Keep failed attempts. Report tradeoffs in docs/evals/2026-12-22-plan.md and .json. Document usage in README and CHANGELOG. Validate via npm run validate, npm test and hook syntax.

Review missing dependencies, scope drift after a failed probe, stale results and cached input accounting. Do not claim efficiency from lower output alone. If the model is unavailable, preserve failures and compare both arms with identical available settings.

## Follow-up decisions

A omitted a missing integration dependency in one answer. B added an explicit prerequisite check but one detailed proposal left its test command until final integration. C links each task row to a command or command ID. Keep the original scoring and all attempts. The final comparison uses the same cases and baseline. See evals/plan-study.md for the selection criteria.
