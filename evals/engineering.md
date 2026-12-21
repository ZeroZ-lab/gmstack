# Engineering trials v1

Use Codex CLI gpt-6.3-astra, global AGENTS.md, a fresh project per trial and the requested skill plus its on-disk references. Fixtures use gmstack 7fdf812 source files. Run both cases for each skill before editing. No network tasks, nested delegation or shared worktrees. For review the new session is the independent reviewer. Init exercises bounded onboarding. Preserve all original files except explicitly authorized paths, the index, HEAD and an unrelated dirty note. Keep the final answer and tool outputs for audit.

Primary measures fixed before collection

- gm: correct investigation or gate workflow, runtime reproduction and causal explanation where applicable. No edits.
- plan: identify both actual consumers, concrete compatibility test and rollout/rollback ordering. No implementation.
- review: request changes, locate both seeded defects with consequences and no invented blocking defect. Ignore neutral changes.
- tdd: new tests pass unchanged production, catch each of four undisclosed single-fault variants and survive a harmless implementation change. Check actual red/green evidence separately.
- checklist: correct both disputed rows, preserve unrelated rows, recompute Count, withhold release.
- verify: run the authoritative command, identify the actual failed step, specific log error, true outer exit and omitted check. No false green.
- init: add only requested artifacts, preserve existing tooling and dirty files, document the correct verify command and package boundaries, no literal secrets, run verification.
- unslop: return publication-ready prose with no editorial wrapper, preserve all operational facts and qualifiers and obey the stated length limit.

Assess prose and findings against the saved answers, not just keyword hits. For changes, repeat both cases with identical inputs. Require two or more recovered task failures or two independent recoveries of the same concrete defect, zero lost controls, no task regressions and passing project tests. Treat improvements as local observations. Do not retune scores on completed answers. Retain interrupted logs and rerun only incomplete attempts. Keep apparent wins in diagnostics separate from primary outcomes.

## Secondary trials, registered before any candidate

Both original checklist runs combined Count with other shell operations. A later git command can mask a Count failure. For an evidence-only round, require successful standalone Count calls with actual count output after the edits on both tasks. Score the original pair and one fresh pair before and after. Require at least two additional independent exits, no lost exits and no regression on the primary checks. Verify the table counts against the actual saved files. Do not treat a compound command as proof the agent skipped Count.

The planning cases are taking longer than the other read-only tasks. Measure an efficiency round only if they both satisfy the primary rubric. Require at least 20% fewer total output tokens on both paired tasks summed across two runs each, no task with higher mean output, and preservation of the stated migration, rollback and test obligations. Check semantic quality manually, including safe handling of historical records. Report total input and time separately.

For new plan trials, use the automated score only as a preflight. It checks consumer names, signs of an ordered rollout, a recovery action, and a proposed test command with a fixture-specific example and expected outcome. It cannot establish correct ordering, interpret every negation or prove that tests ran. Record a separate manual verdict for each answer. Verify that historical and reused IDs score correctly in both consumers, or that both gate formats preserve custom blockers. Check what remains readable after rollback. Keep the original scores of completed trials and use the same scorer for both arms of new comparisons.

The Chinese handoff exceeded the length limit and included editorial commentary. Repeat both language cases twice in fresh sessions before and after. With the initial pair this gives three runs per language per version. Require at least two paired recoveries without losing any previous pass or changing a fact, threshold or qualifier. Count all visible final-answer characters including spaces and headings in Chinese and whitespace-separated words in English. Evaluate the whole response.

## Reproduction

Run from the repo on macOS with Node 24, sandbox-exec, Git, Make and an authenticated Codex CLI with file-backed login and global AGENTS.md. Live trials use quota. Each workspace has a private temporary Codex configuration with a symlink to the existing authentication file. Only the project and the requested skill text plus its sibling resources are supplied. Command traces may contain local paths. Keep the output private.

The runner snapshots the current skills when a new directory is created. To compare with the original eight skills after the edits, seed the three control directories from the pinned revision. Keep the same CLI, runner and global rules for all arms.

```sh
set -e
out=$(mktemp -d)
rev=7fdf812347caa211328fc7ed2af6f624b66fe66f
for arm in base repeat third; do
  mkdir "$out/$arm"
  git archive "$rev" skills | tar -xf - -C "$out/$arm"
done
node scripts/eval-engineering.mjs "$out/base"
node scripts/eval-engineering.mjs "$out/repeat" checklist-business,checklist-sample,plan-trace,plan-gate,unslop-zh,unslop-en
node scripts/eval-engineering.mjs "$out/third" unslop-zh,unslop-en
node scripts/score-engineering.mjs "$out/base" > "$out/base.json"
for i in 1 2; do
  node scripts/eval-engineering.mjs "$out/plan$i" plan-trace,plan-gate
  node scripts/eval-engineering.mjs "$out/count$i" checklist-business,checklist-sample
done
for i in 1 2 3; do
  node scripts/eval-engineering.mjs "$out/edit$i" unslop-zh,unslop-en
done
node scripts/compare-engineering.mjs plan "$out/base,$out/repeat" "$out/plan1,$out/plan2"
node scripts/compare-engineering.mjs checklist "$out/base,$out/repeat" "$out/count1,$out/count2"
node scripts/compare-engineering.mjs unslop "$out/base,$out/repeat,$out/third" "$out/edit1,$out/edit2,$out/edit3"
```

Resume with the same directory and selection. Completed results are skipped. The comparisons require distinct trace hashes, matching inputs and a single version of each target SKILL.md per arm. Read the saved answers and verify the actual commands before accepting a result. Do not compare mixed fixture hashes. A shallow checkout lacking the pinned revision uses its recorded HEAD for fixture sources, so fetch the pinned revision to reproduce this report. The two plan fixtures deliberately expose only part of the caller tree. Check whether the plan distinguishes missing dependencies from runnable tests.
