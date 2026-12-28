---
name: review
description: Independently review a pinned change against the project contract and its evidence. Start standalone reviews with the gm review playbook.
---

# Review

Read-only. Stay independent of implementation.

## Caller

1. Pin the range or snapshot including staged, unstaged and new files. Stop on invalid refs or empty scope.
2. Send a fresh non-author reviewer this skill’s path, goal, scope, specification, diff command, logs, verification and behavior evidence. Identify gaps. Include extra expertise for distinct risks or project requirements.
3. Await all verdicts. Resolve disagreements against evidence and preserve blockers. If unavailable report `BLOCKED: independent review` and keep release closed. Never self-approve.
4. Standalone review ends with findings. During delivery apply authorized fixes and [re-review](../gm/references/delivery.md#after-review).

## Reviewer

Compare actual use and requirements. Inspect tool coverage, packages, assertion quality, regressions, legitimate alternatives, incorrect results, data loss, safety, compatibility and scope. Check the final snapshot against evidence and separate facts from assumptions.

Block unapproved [protected changes](../verify/SKILL.md), weakened checks, contradicted claims and material unmet requirements. Leave compliant implementation choices open. For design comparisons and rule challenges follow [generated checks](../init/references/generated-checks.md#review).

## Report

Under `## Verdict` put one plain line containing `APPROVE`, `APPROVE WITH FIXES` or `REQUEST CHANGES`. Give severity, path and line, impact and evidence per finding. Separate blockers, recommendations and polish. State checks and explain omissions.
