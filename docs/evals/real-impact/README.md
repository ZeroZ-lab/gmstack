# Real-project evidence and plugin snapshots

See the [study report](../2026-12-26-real-impact.md) and
[collector instructions](../../../evals/real/README.md). The plugin version
number stayed at 0.19.0 throughout. Use the plugin snapshot digest in
each report to identify the actual content, including the unreleased
changes already present at the beginning.

## Reproduce one snapshot

Use a private root outside the checkout. Run in a checkout with the
historical commit available. Start each arm from a new directory. The
commands below create the initial plugin in "$out/plugin". The collector
uses the parent "$out" as its results directory.

~~~sh
set -e
here="$PWD/docs/evals/real-impact"
out=$(mktemp -d)
mkdir "$out/plugin"
git archive 280f1c607da16b42fc47f7b5bd61a77b6860d257 skills hooks .claude-plugin |
  tar -xf - -C "$out/plugin"
(
  cd "$out/plugin"
  git apply "$here/../complex-0.20/baseline.patch"
  git apply "$here/../complex-0.20/tdd-1.patch"
  git apply "$here/../resilience/checkpoint.patch"
  git apply "$here/../resilience/notes.patch"
)
~~~

Stop at this stage for the original plugin. For an experiment, apply
only the indicated patch sequence from "$out/plugin". The patches
contain skill files only. They never change the application under test.

| Snapshot | Patch sequence after the starting state | Digest prefix |
|---|---|---|
| Original | None | 677ebc246a10 |
| K1 | [k.patch](k.patch) | 023dc9271688 |
| K2 | [k2.patch](k2.patch) | 0e81e74af111 |
| K3 | [k2.patch](k2.patch), then [k3.patch](k3.patch) | 4781d5257e33 |
| Scoped | [focused.patch](focused.patch) | a4d0cfc10e3d |
| Resource check | [lifetime.patch](lifetime.patch) | c5f7e1ed39ba |
| Final path handling | [lifetime.patch](lifetime.patch), then [paths.patch](paths.patch) | f05b1999aa3c |

For example, restore K2 and verify the same file modes, paths and hashes
as the collector before a live run.

~~~sh
(cd "$out/plugin" && git apply "$here/k2.patch")
(cd evals/real && python3 -B - "$out/plugin" <<'PY'
import sys
from pathlib import Path
from collect import digest, dump, snapshot
print(digest(dump(snapshot(Path(sys.argv[1])))))
PY
)
~~~

## Reading the records

- [Calibration](calibration.json) covers historical parent, later tests,
  upstream fixes and isolated changes. [Partial controls](partial-controls.json)
  cover the additional five incomplete handoffs. The later tests were
  kept outside the participants' working directories.
- [K1](dev-k1.json) and [K2](dev-k2.json) use the same development controls.
  [Jinja repeat 2](repeat-j-2.json) and [repeat 3](repeat-j-3.json) use
  fresh controls. The [adapter substitution](jinja-cause.json) and
  [direct checks](direct-k2.json) are post-study diagnostics. The
  [combined Jinja checks](combined-jinja.json) reuse nine submissions
  under three Python hash seeds. They add no independent model trials.
- The primary confirmation comprises [round 1](reserve-1.json),
  [round 2](reserve-2.json), [round 3](reserve-3.json) and the
  [numeric decision](stability.json). A is native, B is the initial plugin
  and K is K2. K3 uses the same cases for development after confirmation,
  with results in iteration-ms-N.json and iteration-j-N.json.
- Files starting with p3- and scoped-p3- refer to the same
  [ten-item rubric](../../../evals/resilience/impact.md) on the old
  gmstack tree. P3 has one question, even when repeated. The original A
  and B traces are shared. The candidate is K2 or the scoped version
  respectively. The [review notes](p3-audit.json) record a non-blind
  assessment of the answers and sources inspected.
- scoped-j-N.json uses the shortened guidance. lifetime-JN.json and
  lifetime-DN.json isolate the resource check on the same cases. These
  comparisons do not add independent tasks. For the eight-project
  integration check use lifetime-J1, lifetime-D1 and the recheck-F,
  recheck-C and recheck-MASW reports. The later path-handling patch
  was checked separately with local tests, both file-discovery cohorts
  and the additional handoff runs.
- [Partial handoffs](handoff.json) and their [decision](handoff-summary.json)
  use B for K2 and K for K3. No answers from the main study are reused.
  [The final snapshot](hand-release.json) and its
  [summary](hand-release-summary.json) reuse those A and B controls.
  The new K runs are a final regression check on the same five projects.
  Count only the fifteen additional traces once. The [combined public
  tests](joint.json) use A for native and B for the final plugin, as
  recorded by the collector. Connect them to the paired report by
  trace digest. This replay does not change any grade.
- [File discovery](discovery-repos.json) and
  [transfer](discovery-transfer.json) use no model calls. They report
  affected filenames found and how many candidates were shown.
- [Location forecasts](location.json) compare A with the scoped B.
  [The audit](location-audit.json) identifies responses that repeated
  the known entry and records target paths absent from each answer. The
  [wording check](clarified.json) and [its audit](clarified-audit.json)
  use a fresh collector checkout with
  [one patch](clarify.patch) applied at the checkout root and the same
  plugin and grading rules. See [why](../../../evals/real/clarify.md).
  Neither file matching nor response format proves a functional repair.

Repeated trace IDs in different reports indicate paired control reuse.
Never add those observations twice. Collection uses independent CLI
processes, a temporary Codex home per session, separate Git roots and
an unrelated user draft. No history, reference solution or held-out
tests are supplied to participants. The handoff study provides the one
disclosed unfinished file. Test replays run in fresh directories.

The published records omit model answers, private machine paths, global
instructions, worktree contents and raw transcripts. Digests link summaries
to the original runs. They are not enough to recreate private logs. Fresh
model runs are stochastic. Token and command counts describe the observed
runs. They do not establish billing or future costs.
