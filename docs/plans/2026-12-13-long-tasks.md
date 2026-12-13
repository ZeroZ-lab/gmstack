# Long tasks across sessions

Keep the nine skills and all playbook anchors. For multi-stage work preserve user goals, constraints, exclusions, scope and acceptance across compact/resume. Keep the host's task list. A checkpoint cannot approve scope expansion, stand in for final verification or authorize a release.

## Interfaces

- Store one active task per worktree under Git's private gmstack directory. Use immutable revisions. No new dependency or commit. An intentional archive keeps old evidence and allows a new definition.
- `skills/gm/scripts/task.mjs start ID` takes a JSON goal, constraints, nonGoals, repo-relative scope and ordered steps (id, acceptance, optional dependsOn). `check` returns the current state. `save ID REV` records next and blocker from JSON. `run ID REV STEP -- command` records a foreground check. `close ID REV` requires current evidence. `archive ID REV` retires unfinished work. Exit 1 signals blockers and 2 invalid input or unavailable state.
- The existing SessionStart hook reads a bounded summary. The CLI checks branch, index, committed and working changes including preexisting edits. Use Git deltas so large clean files need no manual reread. Keep full verification and independent review at delivery.

## Tasks and review focus

1. Strengthen handoff-resume in evals/flow.json and scripts/eval-{flow,delivery}.mjs. In tests/eval-delivery.test.mjs reject unrelated edits, missing or incorrect precision behavior and stale acceptance. Require the actual JSON integer and fixed precision string before review.
2. Exercise task.mjs through tests/task.test.mjs with temporary Git worktrees. Reject redefinition, stale updates and path escapes. Distinguish user changes from new drift. Require dependency checks, invalidate old results and refuse incomplete closure.
3. Wire hooks/session-start.sh and gm instructions. Exercise compact/resume, routing off, inactive and broken state. Document commands and verify against the real hook and CLI.

Run node --test on the affected suite per slice, npm test, npm run validate and shell syntax checks. Compare pre-existing and final changes separately. No test removals or weaker expectations. Model-level improvement needs separate live measurements.
