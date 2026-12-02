# Playbook: feature

**When**: adding new behavior — a feature, an option, an endpoint, a screen.

**Start**: before step 1, create the task list from the steps below: one `TaskCreate` per step, verbatim. If `TaskCreate` is listed but not loaded, load it first with `ToolSearch` (`select:TaskCreate,TaskUpdate,TaskList`). A step that names a skill invokes it with the Skill tool, even when the change looks trivial.

Start a [field observation](../references/delivery.md#field-observations) when taking the task and include it in the delivery report.

With `GMSTACK_PILOT=1` or an explicit pilot request, apply the [feature pilot](#feature-pilot) to the numbered steps and to all project extensions. Start its journal at step 2, before implementation. After the last edit and intended staging, record candidate-bound green checks, actual surface runs and verify, then obtain an independent review of that candidate.

The pilot's final check is a condition of delivery for the entire resolved playbook. Before an authorized commit, check the staged candidate. After all applicable extension actions, immediately before reporting, run `flow.mjs feature check <task>` on the worktree being handed off. In the default mode a commit changes the candidate. Refresh its runs and review. For an explicitly profiled task, apply the [portable evidence](#portable-feature-evidence) rules. If the candidate or evidence changed, repeat only the affected checks and obtain a current review. An extension that replaces or follows a numbered step still has to meet this condition.

1. Restate the goal and the smallest change that delivers it.
2. Write the acceptance criteria as observable behavior. Take them from the PRD or README requirements if they exist; otherwise write them and add them there (PRD-02). Unclear criteria with the user around → ask once; user away → state your assumption and continue.
3. Investigate: read the code the feature touches — callers, callees, data, config, existing tests.
4. Plan with the `plan` skill, sized to the change. A change that crosses a module boundary or alters a shared signature, schema, or contract gets a plan document. Flag anything that needs approval (protected files, new dependencies) and stop for it before implementing that part.
5. Implement with the `tdd` skill, one vertical slice per acceptance criterion. Keep each slice's red and green evidence.
6. Update docs the feature changes (README usage, CHANGELOG `Unreleased`).
7. Record: update CHECKLIST.md rows this work moves (PRD-02, QA-01, QA-02, and any others) with the `checklist` skill, then run its *Count* script. Record only evidence already obtained.
8. Run the `deslop` skill on the diff.
9. Run the `verify` skill. Reuse the [successful cleanup run](../references/delivery.md#reusing-the-cleanup-run) if its log covers the final snapshot, command and environment. Otherwise run the full checks and record why.
10. Run the program on the real surface (CLI invocation, HTTP request, browser) for each acceptance criterion and record the command and output.
11. Independent review with the `review` skill, giving the reviewer the acceptance criteria, the full delivery diff and its verification and real-surface results.
12. Fix blocking findings. Apply the [after-review rules](../references/delivery.md#after-review) to every later edit through handoff, including project extensions.
13. Commit only if the user or AGENTS.md allows it, in small verified units (test with or before its code). Never push.
14. Report: what was built; a table of acceptance criteria, each with its test (tdd red/green line) and its real-surface run (command → output); the chosen shape and why; the final verify result; review verdict and how each finding was resolved; CHECKLIST rows changed and the *Count* output; principles applied; what is not done or not verified.

## Feature pilot

Enable this local check when the user opts in or the project sets `GMSTACK_PILOT=1`. Run the commands from the Git worktree root. Use a short task ID unique to this worktree and reuse it when resuming. Use the executing identities as they appear in the host's task or review records, including each implementation author. Define each criterion as `tdd` for behavior covered by a red and green check, `baseline` for existing behavior that must remain available, or `probe` when the project lacks a suitable test seam. For a probe, give the reviewer the seam limitation and the executable behavior check.

```sh
node <gmstack>/skills/gm/scripts/flow.mjs feature start <task> \
  --author <host-author-id> --ac 'AC-1:tdd:CLI prints its new option' \
  --ac 'AC-2:baseline:CLI preserves its default output'
node <gmstack>/skills/gm/scripts/flow.mjs feature check <task>
```

Record `baseline` before changing the candidate. Record `red` with `--expect '<observed assertion mismatch>'`, then `green` after the fix. The CLI requires a nonzero exit and the expected text for red. It requires a zero exit for green, baseline, surface and verify. Each result includes the actual command, exit code, log path and log hash. The check rejects changed or missing logs. A surface command must assert or show the expected result from the actual entry point. Use `--expect` to check output when a command's exit code does not establish the expected behavior. The reviewer checks what the command and its output prove.

```sh
node <gmstack>/skills/gm/scripts/flow.mjs feature run <task> <kind> \
  --revision <revision> --request <new-request-id> [--ac <id>] [--expect <text>] -- <program> <args>
node <gmstack>/skills/gm/scripts/flow.mjs feature review <task> \
  --revision <revision> --request <new-request-id> --candidate <checked-candidate> \
  --reviewer <host-reviewer-id> --reference <host-result-reference> --verdict <approve-or-block>
node <gmstack>/skills/gm/scripts/flow.mjs feature check <task>
```

Use the declared verify command as the `verify` run. On an ungated project without that entry point, run the applicable project checks as the verify skill directs and use one command that propagates failures to record them. Record the cleanup verify through the pilot runner on the final candidate. Use that accepted verify record at step 9 while it remains current. Run the relevant green checks and every surface check on the final candidate. Keep earlier red and baseline evidence. Give the reviewer the candidate from `check` and the run logs. Pass the verdict back with the candidate they saw. `check` returns 0 for complete, 1 for blocked and 2 for usage or tool errors. The local result checks caller-supplied review identities and verdicts against the recorded authors and candidate. Keep the host result available for review.

On resuming or after a revision conflict, run `check` to get the current candidate and revision. Retry the same request ID and payload to recover its original result. Use a new request ID for a new attempt. Candidate drift or a run that changes the worktree leaves the affected evidence unaccepted. Use the report's journal path to read the logs and earlier attempts.

## Portable feature evidence

Use this opt-in for commands whose results depend on delivered files and known verification conditions. The launcher supplies a project-specific profile ID for its command configuration, toolchains, dependencies, external inputs and environment. If a command reads branch, history, checkout path or commit metadata, include the relevant values in that profile. The ID also binds the OS, CPU architecture and exact Node version. Keep the default mode when those inputs cannot be pinned.

Export `GMSTACK_VERIFY_PROFILE` in the launcher environment. Pass its value as `--profile "$GMSTACK_VERIFY_PROFILE"` to `feature start`; continue with the same environment for every command on that task. Use a new task for a different profile, OS, architecture or Node version, including fresh red or baseline evidence. The original unprofiled commands and journals still use the 0.5.0 identity.

Run `feature check` after staging or committing. Unchanged delivered bytes and file modes retain their successful command evidence under the same conditions. An active staging selection whose full index differs from the delivery worktree is rejected. Finish staging the intended snapshot or verify an isolated checkout of it. Files affected by clean filters may require a checkout with matching raw bytes.

For `feature review`, pass both `--candidate` and `--head` using the candidate and `reviewHead` the reviewer inspected. A new commit requires a review of that commit. Detaching at the same commit within the same task preserves its review. Start a new task for a different PR, review scope or author set. The feature journal and run logs remain local to their original worktree. A separate runner can compare portable IDs; the release gate consumes its trusted host's evidence export.
