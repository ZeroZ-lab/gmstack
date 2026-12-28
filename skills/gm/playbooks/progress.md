# Playbook: progress

**When**: the user asks how far along the project is, to check progress, or what to do next.

**Start**: before step 1, create the task list and follow [gm execution](../SKILL.md#execution) for named skills and evidence.

Status requests are read-only by default. Separate a progress update from an explicit audit, checklist update or release decision.

1. Restate the goal: identify the milestone and its acceptance criteria.
2. Read CHECKLIST.md when present. Also inspect relevant task records, changes, commits, releases and available test or CI results. Without a checklist, report what the evidence supports and mark gate status unavailable.
3. Run the `verify` skill for requested verification. For status alone cite dated results, flag stale evidence and avoid writes or expensive reruns.
4. Run the `checklist` skill's *Audit* operation for an explicit audit. For a snapshot use Count when applicable. Never infer a passed release gate from counts or a version bump. Flag inaccessible logs and mismatched CI results as stale.
5. Check the open risks and owners against project records. Note decisions that block the next milestone.
6. Update CHECKLIST.md only when requested or required by a separate delivery. Preserve failures and cite changes. Run Count again after edits.
7. Report the current stage first, then completed work, evidence, blockers, unknowns and next actions. Include relevant counts when available.
