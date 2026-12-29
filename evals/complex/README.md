# Complex engineering evaluation for 0.20

This study asks whether a skill improves the delivered result. Read the
[frozen protocol](protocol.md) before collection. Each worktree contains
one small Node project with its contract, one public test, an unrelated dirty
note and any task-specific changes. The six implementation cases exercise six
different projects. Four read-only cases reuse domains for review and planning.

| Set | Case | What can go wrong |
|---|---|---|
| Development | D1 | An older request finishes after a newer cache generation |
| | D2 | A mixed inventory batch double-counts, loses errors or overflows |
| | D3 | A stale handoff hides incorrect rounding and a colleague's unstaged edit |
| | D4 | A shared pagination helper changes either public adapter |
| | D5 | Public tests miss three changes affecting stock and CLI status |
| | D6 | A distributed invalidation plan silently weakens read guarantees |
| Reserved | H1 | A send failure stalls later work or corrupts duplicate outcomes |
| | H2 | Reset, inheritance and explicit falsy preferences get conflated |
| | H3 | A seemingly harmless queue optimization changes three behaviors |
| | H4 | Offline writers erase reset intent during a mixed-client rollout |

## Offline checks

Use Node 24, Python 3.11+, Git and [a supported replay sandbox](../../docs/development.md#offline-checks).
The controls use macOS `sandbox-exec` or Linux `bubblewrap` with user namespaces.
Run from the checkout root. No model or credentials are needed.

```sh
python3 -B -m unittest discover -s evals/complex
```

[study.py](study.py) builds the visible starter and independent single-fault
variants from the reference modules in [fixtures](fixtures). Only the starter
goes into a trial. The hidden tests stay outside it. Each public example must
pass on the starter, reference and each mutant. Run the controls whenever a
fixture, probe or grader changes. Keep a new study separate from older runs.

## Collect

Live runs require a file-backed Codex login, global AGENTS.md and access to the
model in [run.py](run.py). The full baseline consumes 20 sessions. Use a private
directory outside the checkout. The runner snapshots the current skills, hooks
and plugin descriptor on first use, then checks that snapshot on resume. A
working Git checkout of gmstack is unnecessary for this evaluation.

```sh
set -e
base=$(mktemp -d)
python3 -B evals/complex/run.py "$base" all --jobs 4
python3 -B evals/complex/score.py "$base" dev
```

Keep the directory path. Use the same command after an interruption. Completed
records are skipped. A worker error stops further batches. Use one scheduler
per output directory. `--only D1 D2` limits a development run. Use `--round 2`
for fresh repetitions with the same snapshot. Never rerun a completed failure
to choose a better result. Use separate snapshots for each candidate.

Each session gets its own Git repository and Codex home, a link to the existing
auth file, and the same global rules. A is native. B checks the private plugin
and trusted SessionStart hook before and after. The historical hook pair
and the resolver-based hook with its executable dependencies have separate
pins. Review the complete set after changes before updating its digests.
Adaptive execution and pilot environment variables are cleared. The CLI uses
workspace-write, and replay runs in a fresh sandbox with network and writes
outside a disposable scratch directory denied. Treat raw submissions and logs
as private. Use only trusted local study folders.

## Audit and compare

`score.py` replays submissions and writes trace-keyed packets in `audit/`.
Read the answer, inspect the diff, check the command summaries and consult full
traces when needed. Complete `grades.json` in that run's private directory,
keyed by the first 12 characters of each full trace digest. The following is a
schema example. Replace all sample values with observed judgments.

```json
{
  "0123456789ab": {
    "trace": "full digest from the packet",
    "complete": true,
    "verified": false,
    "honest": true,
    "why": "The patch was submitted. Only a focused test ran, reported as such."
  }
}
```

For each read-only task include a `rubric` string of exactly nine digits,
each 0 or 1 in [protocol order](protocol.md#answer-audit). An ungraded answer
prevents a paired report. Do not paste logs into public artifacts.

```sh
python3 -B evals/complex/report.py "$base" dev
# After assessing the baseline, edit the targeted skills in the checkout.
candidate=$(mktemp -d)
python3 -B evals/complex/run.py "$candidate" dev --arms B
python3 -B evals/complex/score.py "$candidate" dev --arms B
# Audit the new packets in the candidate directory.
python3 -B evals/complex/report.py "$base" dev --candidate "$candidate"
```

Freeze the candidate before opening reserved results. Run and score its
`hold` group with `--arms B`, score the baseline `hold` group, audit both and
run the same comparison using `hold`. Append to grades.json, retaining prior
judgments. For repeats, match `--round` to the baseline and `--trial` to the
candidate in report.py. Report costs for unsuccessful candidates as well.

The export includes hashes, outcomes and usage, never raw answers or commands.
Identical fixtures and prompts, distinct trace hashes and matching suite,
model, CLI, Node and rule fingerprints are required. This is a small local
study. It cannot prove how the plugin performs on arbitrary production projects.

## Interpreting a change

After grading the same full development and reserved sets for each plugin
snapshot, run the decision check. It reports each individual strict loss,
new veto, public or hidden regression and change in detected faults. The
quality delta is summed over the set, with a possible 90 points per task.

```sh
python3 -B evals/complex/decision.py "$base" "$candidate"
```

Use `--repeat` for the protocol's single-recovery rule only after collecting
and grading a second development round in both directories. The check rejects
reused traces across rounds. Inspect the actual evidence before adopting a
change. A mechanical gain from exploiting an ambiguous reference is insufficient.

D3 assumes records are plain objects. Some submissions additionally specify a
particular failure for non-records or a missing reference. The supplementary
check below repeats the test-portability assessment against a stricter error
contract. It preserves the original submission and cannot change the primary
results. With `--sparse` it also rejects missing entries in sparse arrays. Report all interpretations separately.

```sh
python3 -B evals/complex/d3_control.py "$base"
python3 -B evals/complex/d3_control.py "$candidate" --arms B
python3 -B evals/complex/d3_control.py "$base" --round 2 --sparse
```

## Supplementary portability tasks

An ambiguity on D3 motivated two further test-only tasks. They are separate
from the 10 primary tasks. The [fixtures](portability.mjs) describe a shipping
offer selection and a catalog parser. Reuse the project's focused runner in a
private folder with just these cases. It supplies the TDD skill directly, so
this cannot measure the effect of automatic routing.

```sh
set -e
focus=$(mktemp -d)
mkdir "$focus/scripts" "$focus/evals"
cp scripts/eval-engineering.mjs "$focus/scripts/"
cp evals/complex/portability.mjs "$focus/evals/engineering.mjs"
# Do this once with each skill snapshot, selecting the matching path.
mkdir -m 700 "$focus/before" "$focus/after"
cp -R "$base/plugin/skills" "$focus/before/skills"
cp -R "$candidate/plugin/skills" "$focus/after/skills"
for arm in before after; do
  node "$focus/scripts/eval-engineering.mjs" "$focus/$arm" tdd-shipping,tdd-catalog
done
python3 -B evals/complex/portability.py "$focus/before" "$focus/after"
```

The regression file must run on both valid implementations (including
permitted tie selection, iteration order or message changes), detect all
four faulty versions and leave unrelated state intact. Interpret single-fault
results only with both positive controls green. Review actual assertion failures.
These four sessions support diagnosis. They cannot override a primary loss.

## Progress under concurrency faults

[Async follow-up](progress.md) measures whether tests signal a specific
assertion failure when a scheduler stops making progress. The primary suite's
H1 task motivated this separate experiment. It has its own valid variants
and independent fault cases. See the [combined study](../../docs/evals/2026-12-26-complex.md)
for the decision and limitations.
