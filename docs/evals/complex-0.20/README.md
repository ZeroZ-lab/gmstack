# Study artifacts

The baseline is the local snapshot at study start. The plugin descriptor
still says 0.19.0. No global plugin cache or live project is needed to
reconstruct the plugin snapshots. From a checkout containing the release
history, create an empty private output directory for each snapshot. For example:

```sh
set -e
out=$(mktemp -d)
mkdir "$out/plugin"
git archive 280f1c607da16b42fc47f7b5bd61a77b6860d257 skills hooks .claude-plugin | tar -x -C "$out/plugin"
artifacts="$PWD/docs/evals/complex-0.20"
(cd "$out/plugin" && git apply "$artifacts/baseline.patch")
# For K, also apply the following before first use.
(cd "$out/plugin" && git apply "$artifacts/tdd-1.patch")
```

baseline.patch includes the previous experiment's opt-in flag. The collector
clears that flag for every arm. Keep the two output directories separate.
Use the [study guide](../../../evals/complex/README.md) for the live commands
and manual criteria. The suite includes fixed study code hashes. Different
versions of that code are different experiments. Reconstructing a plugin
snapshot cannot reproduce a stochastic model response.

A is native, B the baseline plugin, K the first candidate. `caught` refers to
qualification under the two positive controls. If `reference` is false then
no kills are credited. This does not imply every seeded fault survived.
`routed` for A is a diagnostic only. Timestamps in local reports are not used
as evidence of service speed or billing.

## What to compare

- [Development](development.json), [second development run](repeat.json)
  and [reserved](reserved.json) contain distinct paired traces. Compare B and
  K against the [decision](decision.json). The second run is in-sample.
- [D3 diagnostics](d3.json) test the same regression files on an extended
  implementation, then on one that also rejects sparse arrays. The old
  scores are retained.
- [Portability](portability.json) has the original TDD skill and the first
  candidate in that order. These test-only tasks use a different runner and
  are excluded from main scores.
- [Async v1](progress-v1.json) compares K with a further [experimental paragraph](async.patch).
  [Async v2](progress-v2.json) replaces the mirror pair following the callback
  correction. [Transfer](transfer.json) compares K with a [revised paragraph](async-revised.patch)
  on two new tasks. [Mirror diagnostic](diagnostic.json) reuses the corrected
  K control for the revised paragraph. Do not count it as a new control trial.
- [End-to-end diagnostics](async-replay.json) use the same automatic plugin
  harness on observed D1 and H1. K1 means the first candidate, K2 and K3
  mean each later paragraph applied independently on top of K1. K1 rows
  here are already included in the main comparison.

To reproduce a focused async comparison, apply exactly one async patch to
a fresh K1 plugin copy before installing its skills in the private focused
runner. Neither patch is part of the default workflow. [Evaluation details](../../../evals/complex/progress.md)
document the correction and selection rules. The corrected version is the
source to use for new runs.

The [real repository checks](project.json) use the existing
[engineering runner](../../../evals/engineering.md) with
`tdd-route,tdd-trace` on the original and K1 TDD skills. These four fresh
sessions use the pinned source slice from 7fdf812 and contribute no points
to the main comparison.
