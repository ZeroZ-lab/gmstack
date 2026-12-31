# Recheck PASS citations

Run [recheck.mjs](../scripts/recheck.mjs) from the Git root, or point it at another worktree. Set `checklist` to this skill's directory.

~~~sh
node "$checklist/scripts/recheck.mjs"
node "$checklist/scripts/recheck.mjs" --root "$worktree" --max-age-days 30 --json
~~~

The optional age limit is a positive number of days selected for the review. The default has no age limit. The tool reads the checklist, local files and Git metadata. It scans cited source files in chunks up to the requested lines and reuses that progress within one audit. Ranges must start and end on existing lines in ascending order. It never fetches a URL, executes a cited command or edits a row.

| Finding | Follow-up |
|---|---|
| `date_only`, `unknown_commit`, `different_history`, `ambiguous_revision` | Identify the tested revision and confirm its relationship to the current branch. |
| `inputs_changed`, `unverified_worktree` | Inspect commits, index, worktree, untracked paths and any hidden index flags. Rerun affected checks. |
| `missing_file`, `missing_line`, `untracked_reference`, `unsafe_path` | Open the committed file and confirm its location and relevance. Use project-relative regular files. |
| `missing_log`, `empty_log`, `changed_log`, `invalid_digest`, `invalid_report` | Obtain the original trusted result or rerun verification. |
| `remote_review`, `manual_review`, `ambiguous_reference` | Open the source with authorized access and check its scope. |
| `unreadable` | Check permissions and whether the file changed during the scan. Retry with stable inputs. |
| `expired`, `future_date` | Check the observation date and review policy. |

Use the usual `commit · command · exit=0 · relative/log` format. Optionally append `· sha256:` followed by the 64 hexadecimal digits of the observed log digest. A digest detects later changes to that file. Without a digest, a general command citation can only establish that a nonempty log exists. Recognized verification commands receive additional [report checks](../../verify/references/verify-contract.md#check-a-report). Cite `scripts/verify.sh` for a single entry or `node "$workspace" run` for a full workspace run. Quoted paths are supported. Review aliases and wrappers manually.

In one audit, ordinary commands citing the same unchanged log can share a digest scan. Each row still has its own expected value, date, revision and coverage. Replacements invalidate the cached digest. Managed reports retain separate checks. Recheck each claim against the original evidence even when several rows cite one run.

The drift check ignores changes limited to CHECKLIST.md and untracked local output directories. Review the checklist wording, tier, tags and scope separately. Git cannot establish changes to ignored dependencies or external systems. A visible change can trigger follow-up for unrelated rows. A clean result cannot establish authorship, correctness, approval or release readiness.

Exit 0 means no automatic flags. Exit 1 means findings or format problems. Exit 2 indicates a usage or input error. JSON lists row IDs, line numbers, reasons, and counts without printing citation text. Use [Count](../SKILL.md#count) for detailed format diagnostics. Preserve prior results and follow [Recheck](../SKILL.md#recheck) before changing any row.
