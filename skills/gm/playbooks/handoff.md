# Playbook: handoff

**When**: pausing work for later or for someone else ("let's stop here", "hand this off", "I'll continue tomorrow"), or picking work back up ("continue where we left off", "resume").

**Start**: before step 1, create the task list and follow [gm execution](../SKILL.md#execution) for named skills and evidence.

The handoff note lives in `.gmstack/trail/<task-slug>.md`. Keep local notes outside project history. Check ignore coverage before writing. If absent, use an authorized private location or provide the note in chat.

## Pause

1. Bring the work to a safe point: no half-applied edit, nothing running in the background. If verify is red, leave it red and say so — do not hide it.
2. Run the `verify` skill when requested or required for handoff. Otherwise record the last checked snapshot, any drift and unrun checks. Respect an immediate stop.
3. Write `.gmstack/trail/<task-slug>.md` when safe, or use the fallback above. Include applicable fields.

```markdown
# <task>

- Paused: <YYYY-MM-DD HH:MM UTC> · Branch: <branch> @ <short commit>
- Uncommitted: <git status --short summary, or "none">

## Goal
<one sentence> · Playbook: <name>, at step <n>

## Done (with evidence)
- <item> — <evidence>

## Not done
- <item> — <why / what blocks it>

## Current state
verify: <command> · exit=<N> · <log path> · <failing steps, if any>

## Next steps
1. <the very next action, concrete enough to start without rereading the conversation>

## Open decisions (need the user)
- <question> — options: <a / b>

## Don't forget
<gotchas, assumptions made, things that looked wrong but were left alone>
```

4. Confirm note privacy. Never add ignore rules without approval.
5. Report the note's path and its *Next steps* and *Open decisions*.

## Resume

On an active task follow [checkpoints](../references/checkpoints.md) before edits. Check the latest user correction against the stored plan and actual files. Reconcile only confirmed external edits, then renew stale evidence. Record any remaining blocker and the real next action before leaving the task.

1. Use the supplied handoff when available. Otherwise list `.gmstack/trail/` and legacy `.gm/trail/`. Prefer the new location for duplicate names and pick the note the user means, or the most recent.
2. Read it, then **check it against reality**. Compare branch, commit, status, ongoing tasks and verification evidence. Recheck stale prerequisites before relying on them. Report drift.
3. Restate the goal and continue from the first unfinished step, honoring later decisions.
4. When the task is done, preserve the note and mark it `Status: done` if it is writable and in scope.
