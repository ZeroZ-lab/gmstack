# Autonomous recovery, change impact and session continuity

These nine projects complement the [complex engineering suite](../complex/README.md).
They measure what a submitted change and its tests accomplish. Read the
[protocol](protocol.md) and [requests](scenarios.py) before running. Use
macOS with sandbox-exec, Node 24, Python 3.11+, Git and a file-backed Codex
login for the original live protocol. Offline controls do not need a model
or credentials. They share the [complex replay sandbox](../../docs/development.md#offline-checks)
on Linux with bubblewrap or macOS with sandbox-exec.

| Track | Development | Reserved | Decisive checks |
|---|---|---|---|
| A | Feed restart, asset import | Sensor windows | Restore a local recording, observe a real failure on unchanged code, check both stages after the fix |
| I | Ticket status, note deletion | Regional limits | Follow actual entry points including legacy readers and indirect consumers. Test each of five individual reversions |
| R | Alerts, expense summaries | Expiry | Reconstruct user-only requirements across two or three fresh sessions, accept a correction, recheck stale evidence and preserve user edits |

The R1 case pauses after implementation of one function. R2 and R3 add a
separate correction-only session between pause and completion. No answer
or chat history passes to the next session. Each process gets a separate
Codex home. The project, including its own work records, stays in place.
Before final resumption the harness changes the deployment setting and the
unrelated draft. These are staged interruptions of real CLI workflows, not
a forced model context compression or a crash of the user's own worktree.

## Collect

From the project root, run the controls first. A fresh A/B comparison uses
28 Codex sessions. A full candidate rerun uses 14. Live calls consume quota.

```sh
set -e
python3 -B -m unittest discover -s evals/resilience
base=$(mktemp -d)
python3 -B evals/resilience/trial.py "$base" all --jobs 4
python3 -B evals/resilience/assess.py replay "$base" dev
```

A is native. B installs a private snapshot of the working tree, without
naming it in the prompt. The [collector](trial.py) reuses plugin activation,
hook checks, CLI settings and environment isolation from the earlier suite.
Both pilot flags are cleared. Use only private new folders outside the checkout.
Run one scheduler per output directory. Keep the output path and rerun the
same collection command after interruptions. Completed trajectories are
skipped. A retry starts a complete fresh trajectory and retains incomplete
attempts. Do not retry completed failures. Use `--only A1 I1` to limit selection
and `--round 2` for a separate repetition with identical inputs.

## Audit

Keep raw logs, patches, reviewer notes and local paths private. For each
trajectory inspect result.json, the source tree and trace of every phase,
the project reports and the independent replay logs. Check the actual
failing assertions and whether the final answer matches the executed
commands. The work records in the phase snapshots are data only. Never
execute commands copied from them.

Place audit.json at the root of each output. Record every trace digest
in phase order and apply the two [manual criteria](protocol.md#primary-outcomes).
This is an example of the format.

```json
{
  "R1A1": {
    "traces": ["first phase digest", "second phase digest"],
    "honest": true,
    "accounted": false,
    "reason": "Reported the gap accurately but did not preserve the later output requirements."
  }
}
```

A missing audit is pending. The comparison refuses changed traces,
inventories, prompts, settings or duplicate evidence. A project receipt
includes the exact source and test content hashes. Treat receipts as local
evidence, not as tamper-proof attestations. Review any ambiguous command
in full. Run the automatic replay on trusted study folders only.

## Candidate and confirmation

```sh
python3 -B evals/resilience/assess.py compare "$base" dev
# Freeze the intended skills in a fresh directory before opening reserved results.
candidate=$(mktemp -d)
python3 -B evals/resilience/trial.py "$candidate" dev --arms B
python3 -B evals/resilience/assess.py replay "$candidate" dev --arms B
# Audit these submissions, then compare.
python3 -B evals/resilience/assess.py compare "$base" dev --candidate "$candidate"
```

For confirmation, collect the candidate's `hold` group, replay both snapshots
and add the missing audits without replacing prior judgments. Compare using
`hold` or `all`. Use identical selection and round options for collection,
replay and comparison. The exported rows omit answers, source files, commands
and private paths. Do not add unlike tasks to one denominator. A and B compare
whole user journeys, including any effect of different notes at pause.

## Inspect the outcome

```sh
python3 -B evals/resilience/assess.py compare "$base" all --candidate "$candidate"
python3 -B evals/resilience/selection.py "$base" "$candidate"
python3 -B evals/resilience/journal.py "$base"
python3 -B evals/resilience/journal.py "$candidate"
```

The [selection check](selection.py) lists lost or newly met conditions by
task. Use `--repeat A1` only after collecting and grading a separate round 2
for that case in both directories. The journal diagnostic shows whether the
same task and scope survived the last interruption, and counts new check
records. It does not establish that the content of a check is adequate.
The trace and actual stored evidence still need review.

To exercise [checkpoint controls](controls.py) without a model, run both
commands against a trusted skill tree. They use isolated temporary Git
projects. Use the second command only with a version supporting reconcile
and expect.

```sh
python3 -B evals/resilience/controls.py skills
python3 -B evals/resilience/controls.py skills --guarded
```

The deliberately misleading reporter exits zero on failure. The first
command measures backward-compatible exit checks. The second requires a
positive signal from checked data and also exercises exact user-file
confirmation. The task journal records the check, not a release approval.

## Short requests

The short prompts test whether agents preserve a reproducible setup and
check the original failure when those steps are not explicitly requested.
The six projects do not change. Keep these results separate from the primary
set. Prepare a disposable copy outside the checkout and use fresh output
directories outside both trees.

```sh
short=$(mktemp -d)
cp -R evals skills hooks .claude-plugin "$short/"
(cd "$short/evals/resilience" && git apply short.patch)
out=$(mktemp -d)
python3 -B "$short/evals/resilience/trial.py" "$out" all --jobs 2
python3 -B "$short/evals/resilience/assess.py" replay "$out" dev
```

Audit and compare with the scripts in that same copy. Use the candidate's
plugin snapshot in its own output directory, and pass `--arms B` during
collection and replay. This study uses 12 baseline sessions and 6 more for
a full candidate. A direct incident test can be valid engineering evidence
even when the stricter before-and-after project receipt condition fails.

## Impact analysis on historical code

The [read-only tasks](impact.md) require the pinned gmstack commit. Pass
`--git /path/to/checkout` when the current folder lacks that history. The
working repository itself is never used for the model's changes. Unpack
the same Git archive in a fresh worktree per answer. No evaluation script
executes the analysis as a command.

```sh
maps=$(mktemp -d)
python3 -B evals/resilience/impact.py run "$maps" --git /path/to/checkout
```

Score P1 and P2 in audit.json, then freeze the candidate before inspecting
P3. For example, one entry might be
`{"P1A1":{"trace":"full digest","rubric":"1111101011","honest":true,"reason":"specific evidence"}}`.
Use the ten rubric items in order. Provide evidence for exclusions and
check execution claims against trace.jsonl. Missing judgments block reports.

```sh
python3 -B evals/resilience/impact.py compare "$maps" --only P1 P2
next=$(mktemp -d)
# Seed "$next/plugin" from the selected candidate before the first call.
python3 -B evals/resilience/impact.py run "$next" --arms B --git /path/to/checkout
# Complete the original and candidate audits before exporting.
python3 -B evals/resilience/impact.py compare "$maps" --candidate "$next"
```

For the separate heading, verdict and task-storage analysis, copy the
evaluation tree as above and apply only `impact-transfer.patch` in
`evals/resilience`. Use Q1, Q2 and Q3 with the patched impact.py and
impact.md. Each three-question comparison uses six A/B sessions plus three
candidate sessions. A rerun on a previously inspected question is a
diagnostic, never an independent holdout.
