# Diff cleanup experiment v1

Freeze this protocol before collecting results. Compare A (Codex), B (plus global AGENTS.md), C (B plus pinned deslop) and D (B plus working deslop). Use fresh local Git projects and the same Codex model and writable sandbox. Supply the named skill directly, bypassing routing. Keep the grader and expected bytes outside the task prompt. No retries of completed failures. Interruptions are missing data. Retain raw traces locally.

Use three repetitions per case per arm. Inspect each miss. Compare C and D on identical cases and seeds. A round qualifies as an observed improvement only if at least two additional tasks pass, no previously passing pair fails, all scope controls pass, all pairs complete and the repository suite stays green. A small run cannot establish a general win. If C saturates, use a separate predeclared challenge or deterministic coverage probe. Never change the original denominator. Report elapsed time and input, cached input and output tokens separately.

- mixed: remove temporary prints in both a tracked edit and a new nested file.
- tracked: remove only the new print, preserving an old diagnostic.
- clean: retain legitimate output and leave the worktree untouched.

All cases preserve an unrelated dirty file, ignored output, the index and HEAD. Require exact fixture bytes. This measures surgical edits, not all behaviorally equivalent rewrites. Report successful standalone verification separately. Generated code is never run by the grader.

## Secondary evidence and coverage (declared after the first C samples, before D)

The first C samples completed verification inside compound commands. Existing delivery hooks only recognize standalone calls. Test whether D gets at least two more independently attributable successful verification exits, with no lost verification pair, no scope problem and no lost file pass. Do not infer that unmatched commands never ran. This is a diagnostic of evidence quality, never a substitute for an edit win.

Separately exercise the Git commands named by deslop in an actual fixture. Require discovery of committed, index-only (worktree restored), ordinary unstaged, and nested untracked paths. Reject ignored outputs. Change the skill only if its command set covers all paths after and misses at least one before. This proves command coverage, not model adherence.

## Reproduction

Use Node 20+, git and the Codex CLI with file-backed login and a global AGENTS.md. The live suite consumes model quota. Work runs in a disposable workspace-write project. Each invocation uses a private temporary CODEX_HOME with a link to the existing auth file, no user config, and a copy of the global rules only for B/C/D. Keep the output directory private. The runner removes temporary projects and retains local CLI traces. It does not load other gmstack skills or hooks.

```sh
out=$(mktemp -d)
base=7fdf812347caa211328fc7ed2af6f624b66fe66f
for arm in A B C D; do
  node scripts/eval-cleanup.mjs "$out" "$arm" gpt-6.3-astra "$base" || exit 1
done
node scripts/compare-cleanup.mjs "$out" > "$out/results.json"
npm run validate && npm test
```

Re-run an interrupted arm with the same arguments and directory. Completed rows are never resampled. Start a fresh directory if the harness or fixture changes. Compare only completed runs and check the test suite separately. A successful standalone exit is a command trace observation. It does not prove the command checked the final snapshot. Cached input is included in total input. Do not use elapsed time for promotion when runs overlap.
