# Codex three-arm trials

Read [the frozen rubric](protocol.md) and [requests](cases.py). These are tasks designed for a pinned source slice of one project. Two review patches contain seeded faults. They are not sampled production tickets. All arms use the same global AGENTS.md, no delegated review, and isolated Git repositories. B and C install a private copy with no marketplace refresh. C requests gm or plan by name. The wrapper checks SessionStart trust before and after each plugin run. The fixture includes an unrelated dirty file.

Run on macOS with sandbox-exec, Node 24, Python 3, Git, the pinned revision and authenticated Codex CLI with file login. Model runs consume quota. Use a private output directory outside the checkout. The runner links auth only into disposable Codex homes. Never publish raw logs. The commands below work for a fresh run or an existing directory with its original manifest. Do not run two schedulers on one directory.

```sh
out=$(mktemp -d)
python3 -B evals/grid/resume.py "$out"
python3 -B evals/grid/score.py "$out"
python3 -B evals/grid/summary.py "$out"
```

Resume by keeping the same out path. The wrapper stops after an interrupted group of five. Completed result files are skipped. The manifest rejects changes to the runner, fixtures, probes, plugin, CLI and global rules. Each successful run has a trace digest. Inspect answer text in result.json and command output in the corresponding JSONL before grading J and P. Save manual.json in the private directory, keyed by trial ID such as J1B1 with boolean pass and a short evidence field. Rerun score and summary. Pending grades stay out of paired comparisons.

Strict results use the predeclared file list. For changes outside it, fullPatch also tests the submitted production changes together while keeping existing tests pinned. This diagnostic preserves the strict score. Report related changes separately from unrelated edits. Missing probe output is a failure. Review compound shell commands manually when a later nonzero exit masks an earlier workflow read. Strict route requires a successful command containing a workflow heading. This measures observable reads and cannot prove every instruction was followed.

For a candidate, use a new output directory. Copy the baseline plugin directory into it and edit only the targeted instructions before first run. The runner checks the executable hook against the pinned release. Use run.py with individual IDs after the output path for paired trials. Never combine different plugin snapshots in the same arm.

After collection we tightened two checks. Missing, malformed or non-object probe output fails all expected probes for the task. The regression file now runs separately with Node's TAP reporter. It must exit successfully and report at least one passing test. An empty file, comments alone or only skipped tests cannot qualify. This checks execution but cannot establish that a test would fail before the fix. In the export, `regression` describes the full patch alongside `fullTests`. The strict verdict still uses the restricted replay.

For this study the private archive has sibling directories v11, plan and review. From the repository checkout, run score.py on each directory, then run `python3 -B evals/grid/export.py /path/to/parent` for the combined report. Use `python3 -B evals/grid/test_evidence.py` to check missing probes, regression execution, paired acceptance, trace validation and patch fingerprints. Grading caches depend on the original record, patch contents, scoring code, manifest and Node version. Keep the original trace for every graded run.
