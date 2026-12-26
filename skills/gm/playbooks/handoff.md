# Playbook: handoff

**When**: pausing work for later or for someone else ("let's stop here", "hand this off", "I'll continue tomorrow"), or picking work back up ("continue where we left off", "resume").

**Start**: before step 1, create the task list and follow [gm execution](../SKILL.md#execution) for named skills and evidence.

The handoff note lives in `.gmstack/trail/<task-slug>.md`. `.gmstack/trail/` is git-ignored: notes are local working state, not project history.

## Pause

1. Bring the work to a safe point: no half-applied edit, nothing running in the background. If verify is red, leave it red and say so — do not hide it.
2. Run the `verify` skill so the note records the real current state.
3. Write `.gmstack/trail/<task-slug>.md`:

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

4. Make sure `.gmstack/trail/` is in `.gitignore`; add it if missing.
5. Report the note's path and its *Next steps* and *Open decisions*.

## Resume

On an active task follow [checkpoints](../references/checkpoints.md) before edits. Check the latest user correction against the stored plan and actual files. Reconcile only confirmed external edits, then renew stale evidence. Record any remaining blocker and the real next action before leaving the task.

1. List `.gmstack/trail/` and legacy `.gm/trail/`. Prefer the new location for duplicate names and pick the note the user means, or the most recent.
2. Read it, then **check it against reality**: `git status`, current branch and commit, and a fresh `verify` run. The note is a claim; the repo is the fact. Report any drift (new commits, changed files, a different verify result).
3. Restate the goal and continue from the note's playbook step, copying the remaining steps into the task list.
4. When the task is done, preserve the note and mark it `Status: done` at the top.
