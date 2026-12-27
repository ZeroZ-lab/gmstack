---
name: review
description: Independently review a pinned change against the project contract and its evidence. Start standalone reviews with the gm review playbook.
---

# Review

Read-only. Keep the review independent of implementation.

## Caller

1. Pin the requested range or working snapshot including staged, unstaged and new delivery files. Stop on bad refs or an empty scope.
2. Send a fresh non-author reviewer this skill's path, goal, scope, specification, diff command, verification results, logs and applicable behavior evidence. Identify missing inputs. Use additional independent expertise for distinct risks or when project policy requires it.
3. Await every verdict. If unavailable report `BLOCKED: independent review` and keep release closed. Never self-approve. Resolve disagreements against evidence and preserve blocking findings.
4. Stop standalone reviews after reporting. For delivery, handle authorized fixes and [re-review](../gm/references/delivery.md#after-review) on the updated snapshot.

## Reviewer

Compare the change with requirements, project boundaries and actual usage. Use tool output for mechanical checks. Inspect what automation misses, especially whether rules cover the right packages and whether tests distinguish a regression from a valid alternative. Investigate incorrect results, data loss, safety risks, scope and compatibility.

Check that approval exists for [protected changes](../verify/SKILL.md). Block unapproved changes, weakened checks, contradicted claims and material unmet requirements. Check the final snapshot against evidence. Separate verified facts from assumptions. Leave implementation choices open when they meet the contract.

For a [design comparison](../init/references/evolution.md), verify the reviewed baseline independently. Trace retired checks, shared diagnostics and manual work to their original promises. Inspect the actual assertions, helper and both runs even when the comparison reports no gaps.

For [rule challenges](../verify/references/challenge.md), confirm that the alternative is legal, the fault changes the relevant behavior and the expected diagnostic actually fired. Verify the tested files and fingerprints. Review duplicate and unprobed obligations individually.

## Report

Under `## Verdict` put one plain line containing `APPROVE`, `APPROVE WITH FIXES` or `REQUEST CHANGES`. For each finding give severity, path and line, impact and supporting evidence. Distinguish blocking issues, recommendations and optional polish. State what was checked, what was not rerun and why.
