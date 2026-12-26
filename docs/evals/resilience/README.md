# Reproducing the plugin snapshots

The starting plugin B is the working tree after the first 0.20 TDD study.
It includes an earlier optional workflow. The runner clears pilot and adaptive
environment variables. A is native. K denotes a fresh automatic plugin run.
No skill was explicitly named in the study prompts.

For each snapshot, use its own new private output directory. Run these commands
from a checkout that has the historical release.

```sh
set -e
old="$PWD/docs/evals/complex-0.20"
here="$PWD/docs/evals/resilience"
out=$(mktemp -d)
mkdir "$out/plugin"
git archive 280f1c607da16b42fc47f7b5bd61a77b6860d257 skills hooks .claude-plugin | tar -xf - -C "$out/plugin"
(cd "$out/plugin" && git apply "$old/baseline.patch" && git apply "$old/tdd-1.patch")
```

Stop here for B. For the main candidate K apply [checkpoint.patch](checkpoint.patch)
to that private plugin before collection.

```sh
(cd "$out/plugin" && git apply "$here/checkpoint.patch")
```

[notes.patch](notes.patch) is the later manual-note safeguard on top of K.
[impact.patch](impact.patch) is a separate planning experiment on top of K,
without notes.patch. Never combine the experimental and safeguard patches for
these reproductions. Do not change a snapshot while collecting or scoring.

The [runner guide](../../../evals/resilience/README.md) explains collection,
scoring and confirmation. The fixture for the historical planning study always
comes from the original commit, independently of the installed plugin.

## Interpretation

- [Primary](primary.json) and [shorter prompts](short.json) use different
  inputs. The second reuses the six non-resume projects without process
  reminders. Each export counts whole journeys. A journey has one to three
  separate ephemeral sessions, with matching user prompts across arms.
- [Checkpoint comparison](journals.json) is a supplementary diagnostic.
  An advanced revision alone does not establish correctness. A new contract
  can legitimately require a replacement task.
- [Original](control-original.json), [backward-compatible](control-compatible.json)
  and [guarded](control-guarded.json) CLI controls exercise local snapshot,
  dependency and output behavior. Only the guarded arm requires a literal
  printed after the actual report passes its checks.
- The note-path checks reuse prior controls. Compare the before and after
  snapshots of the named cases, without adding these controls to primary
  totals a second time.

No raw command outputs, user-specific paths, credentials, private worktrees
or model answers are included. Trace digests let the owner match exported
results to private logs. Manual audits were not blinded. Read the limits in
the [study report](../2026-12-26-resilience.md).

## Additional results

[Primary eligibility](primary-decision.json) is false because all primary
scores were already at ceiling. [Short-request eligibility](short-decision.json)
tracks the two improved development tasks and one confirmation. The separate
[manual note control](guard-short.json) and [two other smoke cases](guard-main.json)
cover the subsequent directory diagnostic, without overwriting the original runs.

[Impact analysis](impact.json) uses the historical source with A, B and K.
[Transfer](impact-transfer.json) uses the additional chat planning instruction
for its K arm. [The single observed recheck](impact-repeat.json) uses the
same additional instruction. A rubric bit corresponds to the criterion in
[impact.md](../../../evals/resilience/impact.md) or its
[transfer supplement](../../../evals/resilience/impact-transfer.patch).
Both the question and the grading rule must match before comparing scores.
