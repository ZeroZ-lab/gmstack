# Playbook: gate

**When**: the user asks whether the project can be released, is ready to ship, or wants a pre-release check.

**Start**: before step 1, create the task list and follow [gm execution](../SKILL.md#execution) for named skills and evidence.

In all modes resolve `--show gate` after any discovery error. Apply the resolved gate extensions. If resolution fails, a required extension cannot run or its applicability is unclear, report **not releasable** with the cause. Do not fall back to a bundled-only release decision.

The answer is **releasable** or **not releasable**, with the blockers. There is no "mostly releasable".

When the project enables `GMSTACK_PILOT=1` or the user requests the pilot, read the [gate pilot](../references/gate-pilot.md) before step 1. In pilot mode, collect the final verification and review in step 8 under the pilot's evidence contract. Compare the Count output against the checklist's blocking row statuses. For this pilot the final release verdict comes from `gate.mjs`: even six PASS rows require current verify and review evidence. Run it after all applicable project-extension actions and immediately before reporting. Changes after evidence collection require a new candidate check. An unavailable required project extension or trusted evidence source blocks the pilot.

1. Restate the goal: decide whether `<project>` at `<commit>` can be released.
2. Read CHECKLIST.md. Missing → the answer is **not releasable: no CHECKLIST.md**; offer the init playbook and stop.
3. Run the `verify` skill. Keep the exit code and log path; GATE-03 depends on it. Record the snapshot covered by this initial run.
4. Recheck every stale PASS row via the `checklist` skill's *Recheck* operation. Confirm the tier, tags and project blocking policy against the actual project and prior checklist. Treat missing applicable items or invalid Count output as release blockers. Check source access and revision for every PASS first. Treat inaccessible logs and mismatched CI results as stale.
5. Check that no protected verification file changed since the last release (or the first commit, if none) without recorded approval: `git log --format='%h %cs %s' <base>..HEAD -- <verify entry> <CI config> <lint/test/coverage config> CODEOWNERS`. List each change and whether its approval is on record. An unapproved loosening fails GATE-03.
   - **No baseline** (not a git repo, or no commits yet) → this check is **BLOCKED: no baseline commit**, never passed. Absence of history proves nothing, so GATE-03 cannot be PASS until a baseline commit exists.
   - Inspect staged, unstaged and untracked changes to protected files for the candidate as well. Reapply this audit when the candidate changes.
   - Include architecture rules in the protected paths. Check that required lint and architecture rules actually ran across the intended packages. Missing enforcement or an unjustified skip blocks GATE-03 even on exit 0.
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
