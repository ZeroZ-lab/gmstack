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

## Six paired implementation tasks

`GRID_PLUGIN_REV` selects a trusted local Git commit for the plugin only. The
default remains 44065ea (0.11.0). The fixture and allowed executable hooks stay
pinned to 44065ea. A different hook implementation needs separate review.
Use a fresh private directory for each snapshot. Keep the same revision on
resume. Older manifests require their original runner. The plugin file hashes
capture any candidate edits made before the first run.

Run from the repo root. These commands consume quota for 12 sessions. Each
batch skips completed records. Repeat the same commands with the existing
output path after an interruption.

```sh
set -e
out=$(mktemp -d)
export GRID_PLUGIN_REV=c0a27c19293b0fe59e6debfbffd087e0d6b39582
python3 -B evals/grid/run.py "$out" F1A1 F1B1 F3A1 F3B1
python3 -B evals/grid/run.py "$out" B1A1 B1B1 B3A1 B3B1
python3 -B evals/grid/run.py "$out" R1A1 R1B1 R2A1 R2B1
python3 -B evals/grid/score.py "$out"
python3 -B evals/grid/efficiency.py "$out" > "$out/efficiency.json"
```

The report requires matching prompts and fixtures, distinct traces and the
full set of scored first attempts. A is native and B uses automatic routing.
For an optimized plugin use B again in a separate directory. Grid arm C
explicitly requests a skill and would change the prompt.

Token counts come from turn usage. Uncached input equals input minus cached
input. Command counts include nonzero exits. File changes are separate events.
Return sizes count Unicode characters in recorded command output. Each compound
command is classified once in priority order (tests, source helper, plugin
instructions, Git status/diff, inspection, other). Duplicate characters count
exact repeated nonempty outputs within a trial. These diagnostics cannot assign
token costs to stages or establish whether a repeated check was necessary.
Run offline tests with `python3 -B -m unittest discover -s evals/grid`. Replay supports [macOS sandbox-exec and Linux bubblewrap](../../docs/development.md#offline-checks). The grid sandbox allows writes inside its disposable project. Grading now includes the sandbox helper in the cache fingerprint. The live grid protocol retains its original executable hook pair.

## P3 paired confirmation

Use the six automatic-routing B tasks above and four private directories.
Each session consumes quota. Prepare a baseline with the unmodified 1.3.0
plugin and a candidate with the same release plus the exact changes under
test. Keep the fixture and executable hooks pinned. Run the following from
the checkout containing the candidate skills and hooks. Copy the original
plugin descriptor from the baseline so that a later version bump leaves the
pilot's installation path unchanged. This starts a new study. The archived
experiment selected local delivery automatically, while the current hook
requires an explicit request. Use the archived measurements for offline
recalculation.

```sh
set -eu
umask 077
study=$(mktemp -d)
export GRID_PLUGIN_REV=48c45c52a12513540ebcbb4095c95b1d9d470b5b
collect_gmstack_grid_group() {
  python3 -B evals/grid/run.py "$1" F1B1 B1B1 R1B1
  python3 -B evals/grid/run.py "$1" F3B1 B3B1 R2B1
  python3 -B evals/grid/score.py "$1"
}
collect_gmstack_grid_group "$study/base"
mkdir -p "$study/change/plugin"
cp -Rp skills hooks "$study/base/plugin/.claude-plugin" "$study/change/plugin/"
collect_gmstack_grid_group "$study/change"
python3 -B evals/grid/compare.py "$study/base" "$study/change" F1B1 F3B1 B1B1 B3B1 R1B1 R2B1
```

Use `p3.collect` and `p3.compare_round` to check all three targets before
spending quota on confirmation. The frozen comparator checks output only.

```sh
PYTHONPATH=evals/grid python3 -B - "$study" <<'PY'
from pathlib import Path
from p3 import collect, compare_round
import sys
root = Path(sys.argv[1])
result = compare_round(collect(root / 'base'), collect(root / 'change'))
print(result)
sys.exit(0 if result['accepted'] else 1)
PY
mkdir "$study/repeat-change"
cp -Rp "$study/change/plugin" "$study/repeat-change/"
collect_gmstack_grid_group "$study/repeat-change"
collect_gmstack_grid_group "$study/repeat-base"
python3 -B evals/grid/p3.py "$study/base" "$study/change" "$study/repeat-base" "$study/repeat-change"
```

Both rounds must pass every strict replay, hidden probe and route and reduce
uncached input, output and completed shell calls by at least 20% each.
The report checks trace digests, paired prompts, fixtures, settings and
snapshot continuity. Run the scorer on the original private data first.
Inspect the patch and behavior controls separately. These repeated tasks
measure in-sample performance. They forbid delegation and cannot establish
whether an independent review happened in a different project.

For arm B, `matched_chars` sums exact occurrences of the trimmed gm entry,
task playbook and shared delivery text in completed command outputs. Match
counts are separate from command classification. Partial reads and modified
renderings can be missed. Keep the plugin snapshot unchanged during analysis.

The [P3 report](../../docs/evals/2026-12-27-efficiency.md) separates two stored comparisons. The historical reference (iteration 28) passed the efficiency gate. Iteration 32 missed it. Preserve both results. Run `python3 -B -m unittest discover -s evals/grid` to recheck the two archived decisions offline. The examples above collect fresh measurements. The shipped hook now requires an explicit request for local delivery. To test that mode directly use the documented `--local` entry. Changing prompts or plugin contents is a new study.
