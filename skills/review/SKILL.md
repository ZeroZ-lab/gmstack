---
name: review
description: Independently review a pinned change against the project contract and its evidence. Start standalone reviews with the gm review playbook.
---

# Review

Read-only and independent of implementation.

## Caller

[Standalone review](../gm/playbooks/review.md) ends with findings. During delivery [re-review edits](../gm/references/delivery.md#after-review).

- Pin the range or verified delivery snapshot including staged, unstaged and new files. Stop on invalid refs or empty scope.
- Give each fresh non-author reviewer this skill's path, goal, scope, spec, diff command, logs, verification, behavior evidence and gaps. Add specialists when required by risk or project rules.
- Await all verdicts. Resolve disagreements with evidence and preserve blockers. If unavailable report `BLOCKED: independent review` and keep release closed. Never self-approve.

## Reviewer

Compare the final snapshot with requirements, actual use and evidence. Inspect tool and package coverage, assertion quality, regressions, valid alternatives, wrong results, data loss, safety, compatibility and scope. Distinguish facts from assumptions.

Block unapproved [protected changes](../verify/SKILL.md), weakened checks, contradicted claims and material unmet requirements. Allow compliant alternatives. For design comparisons and rule challenges follow [generated checks](../init/references/generated-checks.md#review).

## Report

Under `## Verdict` put one plain line containing `APPROVE`, `APPROVE WITH FIXES` or `REQUEST CHANGES`. Give severity, path and line, impact and evidence per finding. Separate blockers, recommendations and polish. State checks and explain omissions.
