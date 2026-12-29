# Feature pilot

Start the feature journal at step 2, before implementation. After the last edit and intended staging, record candidate-bound green checks, actual surface runs and verify, then obtain an independent review of that candidate.

The pilot's final check is a condition of delivery for the entire resolved playbook. Before an authorized commit, check the staged candidate. After all applicable extension actions, immediately before reporting, run `flow.mjs feature check <task>` on the worktree being handed off. In the default mode a commit changes the candidate. Refresh its runs and review. For an explicitly profiled task, apply the [portable evidence](#portable-feature-evidence) rules. If the candidate or evidence changed, repeat only the affected checks and obtain a current review. An extension that replaces or follows a numbered step still has to meet this condition.

Run the commands from the Git worktree root. Use a short task ID unique to this worktree and reuse it when resuming. Use the executing identities as they appear in the host's task or review records, including each implementation author. Define each criterion as `tdd` for behavior covered by a red and green check, `baseline` for existing behavior that must remain available, or `probe` when the project lacks a suitable test seam. For a probe, give the reviewer the seam limitation and the executable behavior check.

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

Use the declared verify command as the `verify` run. On an ungated project without that entry point, run the applicable project checks as the verify skill directs and use one command that propagates failures to record them. Record full verification through the pilot runner on the final candidate. If an eligible run exists, check [cleanup evidence](#cleanup-evidence) before reusing it. For [generated entries](../../verify/references/verify-contract.md#check-a-report), the journal also checks the observed summary. A wrapper returning zero cannot substitute for a valid report. Run the relevant green checks and every surface check on the final candidate. Keep earlier red and baseline evidence. Give the reviewer the candidate from `check` and the run logs. Pass the verdict back with the candidate they saw. `check` returns 0 for complete, 1 for blocked and 2 for usage or tool errors. The local result checks caller-supplied review identities and verdicts against the recorded authors and candidate. Keep the host result available for review.

On resuming or after a revision conflict, run `check` to get the current candidate and revision. Retry the same request ID and payload to recover its original result. Use a new request ID for a new attempt. Candidate drift or a run that changes the worktree leaves the affected evidence unaccepted. Use the report's journal path to read the logs and earlier attempts.

The reader checks numbered revisions in order and keeps only the evidence needed for this request. Missing revisions or a filename that disagrees with the record block continuation. If the candidate or journal changes during approval, completion or a reuse check, inspect the latest state and retry only if it still applies.

## Cleanup evidence

When the caller permits reuse, confirm the [delivery conditions](delivery.md#reusing-the-cleanup-run), including a complete run and unchanged toolchain, dependencies, environment, runner and external inputs. Without a profile these conditions require manual confirmation. With a profile the launcher must keep it current. If uncertain, rerun full verification.

Pass the verification request ID and the exact current verification command, including the original `--expect` if still required.

```sh
node <gmstack>/skills/gm/scripts/flow.mjs feature reuse <task> \
  --request <verify-request-id> [--expect <text>] -- <program> <args>
```

This read-only lookup runs no command and writes no journal event. Exit 0 identifies the latest successful, stable verify only if it is the most recent verify attempt and its request, arguments, expectation, candidate and log still match. Cite its command, exit and log. `evidenceRevision` identifies the original run and `revision` the journal snapshot. Exit 1 blocks reuse. Exit 2 indicates an input or tool error. Resolve errors and run full verification with a fresh request ID on a miss. Never use a replayed request as proof of freshness. Keep surface checks, independent review and final `check` separate.

## Portable feature evidence

Use this opt-in for commands whose results depend on delivered files and known verification conditions. The launcher supplies a project-specific profile ID for its command configuration, toolchains, dependencies, external inputs and environment. If a command reads branch, history, checkout path or commit metadata, include the relevant values in that profile. The ID also binds the OS, CPU architecture and exact Node version. Keep the default mode when those inputs cannot be pinned.

Export `GMSTACK_VERIFY_PROFILE` in the launcher environment. Pass its value as `--profile "$GMSTACK_VERIFY_PROFILE"` to `feature start`; continue with the same environment for every command on that task. Use a new task for a different profile, OS, architecture or Node version, including fresh red or baseline evidence. The original unprofiled commands and journals still use the 0.5.0 identity.

Run `feature check` after staging or committing. Unchanged delivered bytes and file modes retain their successful command evidence under the same conditions. An active staging selection whose full index differs from the delivery worktree is rejected. Finish staging the intended snapshot or verify an isolated checkout of it. Files affected by clean filters may require a checkout with matching raw bytes.

For `feature review`, pass both `--candidate` and `--head` using the candidate and `reviewHead` the reviewer inspected. A new commit requires a review of that commit. Detaching at the same commit within the same task preserves its review. Start a new task for a different PR, review scope or author set. The feature journal and run logs remain local to their original worktree. A separate runner can compare portable IDs; the release gate consumes its trusted host's evidence export.
