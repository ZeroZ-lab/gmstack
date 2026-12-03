# Playbook: gate

**When**: the user asks whether the project can be released, is ready to ship, or wants a pre-release check.

**Start**: before step 1, create the task list from the steps below: one `TaskCreate` per step, verbatim. If `TaskCreate` is listed but not loaded, load it first with `ToolSearch` (`select:TaskCreate,TaskUpdate,TaskList`). A step that names a skill invokes it with the Skill tool, even when the change looks trivial.

The answer is **releasable** or **not releasable**, with the blockers. There is no "mostly releasable".

When the project enables `GMSTACK_PILOT=1` or the user requests the [gate pilot](#gate-pilot), collect the final verification and review in step 8 under the pilot's evidence contract. Compare the Count output against the checklist's blocking row statuses. For this pilot the final release verdict comes from `gate.mjs`: even six PASS rows require current verify and review evidence. Run it after all applicable project-extension actions and immediately before reporting. Changes after evidence collection require a new candidate check. An unavailable required project extension or trusted evidence source blocks the pilot.

1. Restate the goal: decide whether `<project>` at `<commit>` can be released.
2. Read CHECKLIST.md. Missing → the answer is **not releasable: no CHECKLIST.md**; offer the init playbook and stop.
3. Run the `verify` skill. Keep the exit code and log path; GATE-03 depends on it. Record the snapshot covered by this initial run.
4. Recheck every stale PASS row via the `checklist` skill's *Recheck* operation.
5. Check that no protected verification file changed since the last release (or the first commit, if none) without recorded approval: `git log --format='%h %cs %s' <base>..HEAD -- <verify entry> <CI config> <lint/test/coverage config> CODEOWNERS`. List each change and whether its approval is on record. An unapproved loosening fails GATE-03.
   - **No baseline** (not a git repo, or no commits yet) → this check is **BLOCKED: no baseline commit**, never passed. Absence of history proves nothing, so GATE-03 cannot be PASS until a baseline commit exists.
   - Inspect staged, unstaged and untracked changes to protected files for the candidate as well. Reapply this audit when the candidate changes.
6. Evaluate each GATE row against fresh evidence. Write the evidence for each; a row without fresh evidence is not PASS.
7. Update CHECKLIST.md: GATE rows and any rows changed in step 4. Then run the `checklist` skill's *Count* script; its release verdict must agree with yours. If they disagree, find out why before reporting.
8. Pin the completed checklist and all staged, unstaged and untracked release files. Cite the initial verify run if all required checks passed, its log is available and its snapshot, command and inputs still match. Otherwise use the verification skill to run the full project checks on the completed snapshot. Confirm that verify left the release snapshot intact. Use the final result for GATE-03 and cite its log in the report. A failed final run blocks release.
   Independent review: spawn a fresh subagent with the goal, CHECKLIST.md, the verify log path, and your gate verdicts. Ask it to try to refute each PASS on a **blocking** gate item from the evidence alone. Any refuted item is not PASS. Give the reviewer the pinned snapshot and use its final verify log.
   Reconcile the gate rows with final verification and review. If final verify failed, update GATE-03 to reflect the failure even when the initial run passed. Apply any refuted PASS findings to their rows. After any later edit to the release files, including a checklist or extension edit, verify and review the updated snapshot before reporting it as releasable. Keep unresolved blocking findings in the verdict.
9. Report:
   - Verdict: **releasable** or **not releasable**, with the script's status counts
   - Blocking gate items not PASS, each with the reason and what would clear it
   - Non-blocking gate items not PASS
   - verify summary
   - Protected-file changes found in step 5
   - Independent review verdict
   - The final verified and reviewed snapshot. Before reporting, run Count on its checklist and compare the release verdict with the final evidence. Resolve disagreements before reporting a releasable verdict.

## Gate pilot

Update `CHECKLIST.md` before collecting evidence for the final candidate. The `Release gate — GATE` section uses the [v1.2 checklist format](../../checklist/SKILL.md#file-format). Its `Blocking` cells use `Yes` or `No`. GATE-01 through GATE-06 require `Yes`. Every row marked `Yes` requires PASS with a dated evidence reference and a separate confirmation from the reviewer.

Check protected verification files from the release baseline through the candidate, including staged, unstaged, and new files. The reviewer checks this audit and the verify result for GATE-03. When a required project gate extension could not be applied, resolve it before accepting a review. Keep release evidence outside the checkout or in untracked, excluded report directories. Changes to the checklist after collection require evidence for the new candidate.

The trusted launcher should capture the candidate before and after verify. Set `gmstack_dir` to the trusted gmstack installation and `release_artifacts` to a host-controlled artifact directory. Run from the candidate worktree root. Replace `./scripts/verify.sh` with the project's approved verify entry point when it differs.

```sh
candidate_before=$(node "$gmstack_dir/skills/gm/scripts/candidate.mjs") || exit 2
verify_exit=0
./scripts/verify.sh > "$release_artifacts/verify-console.log" 2>&1 || verify_exit=$?
candidate_after=$(node "$gmstack_dir/skills/gm/scripts/candidate.mjs") || exit 2
test "$candidate_before" = "$candidate_after" || exit 1
```

The host or CI exporter records the observed exit code, the actual command arguments, a unique run identifier, and the retained verify log and its SHA-256 digest. Use the verify entry point's own log when it writes one. Obtain an independent review of that exact candidate and verify run after the final checklist update. The host records the reviewer and all candidate authors using canonical identities from one namespace. Each finding and cited artifact remains available through the source reference.

The gate accepts a version 1 JSON file from the trusted exporter. The candidate and digest values below are placeholders. Use the candidate ID captured at each observation, including the independent review. For `source.kind`, use `host` or `ci`.

```json
{
  "version": 1,
  "verify": {
    "candidate": "sha256:<candidate hex>",
    "source": { "kind": "ci", "reference": "ci:project/verify/42" },
    "runId": "project/verify/42",
    "command": ["./scripts/verify.sh"],
    "exitCode": 0,
    "log": { "path": "verify.log", "digest": "sha256:<verify log hex>" }
  },
  "review": {
    "candidate": "sha256:<candidate hex>",
    "source": { "kind": "host", "reference": "host:reviews/77" },
    "verifyRunId": "project/verify/42",
    "verifyLogDigest": "sha256:<verify log hex>",
    "identities": { "source": "host:project", "authors": ["author-id"], "reviewer": "reviewer-id" },
    "verdict": "pass",
    "blockingFindings": [],
    "gates": {
      "GATE-01": { "verdict": "pass", "reference": "host:reviews/77#GATE-01" },
      "GATE-02": { "verdict": "pass", "reference": "host:reviews/77#GATE-02" },
      "GATE-03": { "verdict": "pass", "reference": "host:reviews/77#GATE-03" },
      "GATE-04": { "verdict": "pass", "reference": "host:reviews/77#GATE-04" },
      "GATE-05": { "verdict": "pass", "reference": "host:reviews/77#GATE-05" },
      "GATE-06": { "verdict": "pass", "reference": "host:reviews/77#GATE-06" }
    }
  }
}
```

The verify log path can be absolute or relative to the evidence file's directory. By default, the checkout used by the reviewer must match the candidate fingerprint, which includes the branch, HEAD, Git index and delivery files. If the checkout changes during collection, restart the affected checks. Reuse earlier evidence only where both records still match.

```sh
node "$gmstack_dir/skills/checklist/scripts/count.mjs" CHECKLIST.md
node "$gmstack_dir/skills/checklist/scripts/gate.mjs" --json \
  --evidence "$release_artifacts/gate.json"
```

Run the commands from the worktree root or pass `--root <worktree-root>` to `gate.mjs`. The gate returns `0` for `releasable`, `1` for `not_releasable`, and `2` for `indeterminate` on usage or evaluation errors. Both nonzero exits close the gate. JSON includes the verdict, evaluated candidate when available, and blockers with reasons. Keep the `count.mjs` output for the checklist summary.

The launcher supplies `--evidence` directly and authenticates the exporter and identity data before calling the gate. Keep the export under host control outside the candidate process's write access. The CLI checks evidence structure, candidate and run bindings, and the retained verify log's contents against its digest. When the trusted host or CI cannot supply the records, run the gate without evidence and report the resulting blocker. An active pilot closes on missing records or an indeterminate result. Release authorization stays with the release system.

### Portable verification

The trusted launcher may enable portable verification when its verification conditions can be reproduced across worktrees. It supplies a verification profile ID covering the approved command, resolved dependencies and tools, relevant configuration and environment, and any other inputs that affect verification. Candidate computation also binds Node, platform, architecture, and the Git delivery files it observes. If verification depends on the worktree path, current branch, commit metadata, or history, include those inputs in the profile. Change the profile ID when a verification condition changes. Use the same profile when capturing the candidate before and after verify, during independent review, and at the gate.

For each portable observation, use this candidate command from the worktree being observed.

```sh
node "$gmstack_dir/skills/gm/scripts/candidate.mjs" --profile "$verification_profile"
```

Portable release requires a clean checkout of the exact commit to ship. Commit checklist updates before collecting evidence. The gate allows excluded untracked files and untracked reports under `reports/` or `.gm/trail/`. The host must cover any inputs verification reads from those locations or from outside the checkout in the profile. Use the project’s ordinary gate when working with an uncommitted candidate.

Two clean worktrees for the same commit can use the same verify run and review, including when one is detached. If two commits have the same portable candidate, the verify run may carry forward under the same profile. The host must collect a review for the new release commit and its review context. The review still cites the reused verify run and its log digest.

The trusted host captures the review context from the actual review target. Use a stable identifier for the repository and release scope, including the PR and review baseline when applicable, or the release target and release baseline. The launcher independently supplies the expected context for the intended release. The host authenticates that the review covered that exact context and commit, and records the full author set for that specific target from the same identity namespace as the reviewer.

The version 1 evidence for a portable decision includes three additional fields.

- `verify.profile` contains the profile ID the launcher used to capture the run.
- `review.commit` contains the full Git commit ID captured at review.
- `review.context` contains the authenticated review context ID.

The launcher supplies both IDs from trusted configuration for the release target.

```sh
node "$gmstack_dir/skills/checklist/scripts/gate.mjs" --json \
  --profile "$verification_profile" --review-context "$review_context" \
  --evidence "$release_artifacts/gate.json"
```

The gate checks the portable candidate and full Git commit again before returning `releasable` and reports the evaluated `commit` in JSON. The release system uses that commit ID for its release operation.
