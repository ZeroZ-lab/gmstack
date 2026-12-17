---
name: review
description: Run the independent reviewer step on a pinned diff and its evidence. Route ordinary code review requests through the gm review playbook first.
---

# Review

Caller and reviewer stay read-only. Only a separately authorized change or delivery workflow handles fixes.

## Caller

1. Pin requested base and head or inspect `git diff`, `git diff --cached` and `git ls-files --others --exclude-standard`. Include untracked delivery. Stop on invalid refs or empty scope.
2. Give a fresh non-author subagent the goal, range, diff command, untracked paths, spec path, verify command/exit/log, red/green and manual evidence. Note missing spec and use goal plus reasonable user expectations. Supply this skill's absolute path for Reviewer instructions.
3. For large or risky changes run two in parallel (spec/correctness and standards/tests). Wait for all verdicts. Present both side by side without merging or reranking. If unavailable record `BLOCKED: independent review`. Never self-approve.
4. Account for each finding and explain verdict disagreements. End standalone review here. Return findings for authorized fixes, verification and [re-review](../gm/references/delivery.md#after-review).

## Reviewer

Work alone. Never edit, stage, commit or move HEAD. Inspect other revisions with `git show`. Only judge files you read. Check in order.

1. Quote requirements for gaps, scope creep or wrong behavior.
2. Check errors, boundaries and invalid inputs against user impact.
3. Check public behavior, failure and edge coverage, independent expectations, internal mocks, mock assertions and red/green evidence.
4. Apply documented standards before judgment on naming, duplication, primitives, speculative layers or scattered changes. Skip linted issues.
5. Read the [protected list](../verify/SKILL.md). Block changes without recorded approval.
6. Check claims against the diff. Rerun cheap checks safely. Flag missing or mismatched evidence.

## Report

Under `## Verdict` write exactly one plain line, `APPROVE`, `APPROVE WITH FIXES` or `REQUEST CHANGES`. Explain below. Never conceal a block. Include all severities unless narrowed. Give file:line, issue, impact and fix where unclear.

- Blocking — incorrect behavior, data loss, security risks, unmet requirements, unauthorized protected edits or contradicted claims
- Should-fix — weaker tests, error handling or likely bugs
- Nit — polish only

Under Evidence checked list claims as confirmed, contradicted or not rerun with method. Under Set aside explain exclusions or state none.
