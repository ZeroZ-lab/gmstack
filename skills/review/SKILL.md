---
name: review
description: Run the independent reviewer step on a pinned diff and its evidence. Route ordinary code review requests through the gm review playbook first.
---

# Review

Read-only. Leave fixes to an authorized workflow.

## Caller

1. Pin base/head or inspect `git diff`, `git diff --cached` and `git ls-files --others --exclude-standard`. Include untracked delivery. Stop on bad refs or empty scope.
2. Send a fresh non-author subagent this skill's absolute path, goal, range, diff command, untracked paths, spec path, verify command/exit/log, red/green and manual evidence. Missing spec → note it and use goal plus reasonable user expectations.
3. Large or risky → two parallel reviewers (spec/correctness and standards/tests). Await all verdicts. If unavailable report `BLOCKED: independent review`. Never self-approve.
4. Keep both reports side by side without merging or reranking. Address each finding and explain disagreements. Stop standalone reviews here. Return findings for authorized fixes, verification and [re-review](../gm/references/delivery.md#after-review).

## Reviewer

Work alone. Never edit, stage, commit or move HEAD. Inspect revisions via `git show`. Check only files read, in order.

1. Quote requirements for omissions, overreach or wrong behavior.
2. Assess user impact of errors, boundaries and invalid inputs.
3. Check public behavior, failure and edge coverage, independent expectations, internal mocks, mock assertions and red/green.
4. Apply documented standards first to names, duplication, primitives, speculative layers and scattered changes. Skip linted issues.
5. Block [protected edits](../verify/SKILL.md) lacking recorded approval.
6. Check claims against diffs and safe, cheap reruns. Flag gaps and contradictions.

## Report

`## Verdict` requires one plain line (`APPROVE`, `APPROVE WITH FIXES` or `REQUEST CHANGES`). Explain below. Include file:line, issue, impact and nonobvious fixes. Unless narrowed report all severities.

- Blocking (always disclose) — incorrect behavior, data loss, security risk, unmet requirements, unauthorized protected edits or contradicted claims
- Should-fix — weak tests, error handling or likely bugs
- Nit — polish

Evidence checked — per claim give method and status (confirmed, contradicted, not rerun).

Set aside — exclusions with reasons or none.
