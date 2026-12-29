# Cross-module changes in open source projects

The [main protocol](protocol.md) measures executable fixes and regression
protection on eight pinned historical changes. Read the
[partial-fix protocol](partial.md) separately. It hands an agent one real
uncommitted file from a larger upstream change. [Discovery](discovery.py)
is an offline, file-level diagnostic. Finding a filename contributes no
points to either implementation study.

The [published evidence](../../docs/evals/real-impact/README.md) includes
snapshot instructions, traces by digest, aggregate measures and known
limitations. The development tasks are Flask, Click and Jinja. The five
reserved tasks are Django, Python-Markdown, attrs, SQLGlot and Werkzeug.
[Further iteration](iteration.md) treats seen projects as development data.

## Offline checks

Run these from the project root. They need no credentials, network or model calls.
Use [macOS sandbox-exec or Linux bubblewrap](../../docs/development.md#offline-checks)
for isolated replays. Historical results have distinct suite and handoff
fingerprints. The offline checker pins both the captured and current runners.

~~~sh
python3 -B -m unittest discover -s evals/real
node --test tests/impact.test.mjs
python3 -B evals/real/verify_saved.py
~~~

The evidence check recomputes paired totals and deduplicates the published
records by trace. It does not rerun private trials or assess the prose
of a model answer.

## Preparing historical tests

Use a private temporary root outside this checkout, Git, Node, a supported
sandbox and CPython 3.12.9. The original study used macOS with sandbox-exec.
Preserve platform and dependency information when collecting new results. The driver and the pinned test environments
can use different interpreters. The two wheel inventories are intentionally
separate. Store local Git clones under "$lab/repos", named after the final
component of the GitHub slug. The clone must contain each listed fix and
its first parent. Both [case lists](projects.py) and [partial cases](partial.py)
use full object IDs. The optional static transfer run also needs 1,400
commits of history at each tip listed in [discovery.py](discovery.py).

Review the upstreams and the commands first. Use a disposable development
environment for unfamiliar code. The historical replay blocks network and
limits writes to scratch space. It does not isolate reads. Live model runs
use workspace-write and consume Codex quota. Keep raw directories private.
They hold transcripts, task files and model changes. The collector uses the
local file-backed Codex login and copies the same global AGENTS.md to each
temporary Codex home. Only the plugin condition enables the reviewed hook.
The existing [collector](../complex/run.py) checks its source and hashes.
There is no global plugin installation.

~~~sh
set -e
lab=$(mktemp -d)
mkdir "$lab/repos"
d="$PWD/evals/real"
uv venv --no-project --no-python-downloads --python 3.12.9 "$lab/main"
uv venv --no-project --no-python-downloads --python 3.12.9 "$lab/partial"
py="$lab/main/bin/python"
pp="$lab/partial/bin/python"
uv pip install --only-binary :all: --python "$py" -r "$d/requirements.txt"
uv pip install --only-binary :all: --python "$pp" -r "$d/partial-requirements.txt"

# Print the repository names and pins, without fetching them.
(cd "$d" && python3 -B - <<'PY'
from projects import PROJECTS
from partial import CASES
from discovery import TRANSFER
from locate import CASES as REVIEWS
for spec in (*PROJECTS.values(), *CASES.values()):
    print(spec.slug, spec.fix)
for slug, (tip, *_) in TRANSFER.items():
    print(slug, tip)
for spec in REVIEWS.values():
    print(spec.slug, spec.commit)
PY
)
~~~

For each printed pair, fetch a reviewed repository and the required history.
For example, with shell variables slug and pin set from the list, use a
fresh directory per repository or reuse an existing clone for a second pin.

~~~sh
repo="$lab/repos/${slug##*/}"
test -d "$repo" || git init -q "$repo"
git -C "$repo" fetch --no-tags --depth=1400 "https://github.com/$slug.git" "$pin"
git -C "$repo" rev-parse "$pin^"
~~~

Confirm every old and later control before collecting. The main suite
replays 34 isolated faults. Babel copies only the CLDR data files from
the pinned wheel into the historical source, and Werkzeug receives an
exception class required for test collection. Tests target specified
upstream modules. No claim is made about the full upstream suites.

~~~sh
python3 -B "$d/corpus.py" "$lab/repos" "$py" "$lab/controls"
python3 -B "$d/partial.py" calibrate "$lab/repos" "$pp" "$lab/partial-controls"
python3 -B "$d/discovery.py" "$lab/repos" > "$lab/discovery.json"
python3 -B "$d/discovery.py" "$lab/repos" --transfer > "$lab/transfer.json"
~~~

The discovery runner reads the bundled helper's versioned JSON. It checks roots, completeness, unique file paths and the candidate budget before scoring. A trusted older `--tool` without `--json` in its help uses the original text reader. Use the bundled helper for paths containing colons or the input label separator.

## Collecting and replaying

Use separate private folders for each snapshot and the development and
reserved groups. Prepare the plugin subdirectories as described in the
[evidence instructions](../../docs/evals/real-impact/README.md).
A is native. B is the initial plugin. The candidate runs as arm B in a
second folder and is labelled K only in the main paired report.
Use the same absolute interpreter path throughout. The study checks the
prompt, plugin, fixture, environment, trace, patch and replay identity.
Never change a frozen snapshot or inspect a reserved answer during tuning.

The following example runs the development comparison. For confirmation
switch the group to hold, use its own output roots and repeat with round
numbers 1, 2 and 3. Use --only J for the additional development repeats.

~~~sh
group=dev
n=1
base="$lab/base"
candidate="$lab/k2"
python3 -B "$d/collect.py" "$lab/repos" "$py" "$base" "$group" --round "$n"
python3 -B "$d/scorecard.py" "$lab/repos" "$py" "$base" "$group" --round "$n"
python3 -B "$d/collect.py" "$lab/repos" "$py" "$candidate" "$group" --arms B --round "$n"
python3 -B "$d/scorecard.py" "$lab/repos" "$py" "$candidate" "$group" --arms B --round "$n"
python3 -B "$d/scorecard.py" "$lab/repos" "$py" "$base" "$group" --round "$n" \
  --report --candidate "$candidate" > "$lab/$group-$n.json"
~~~

After all three reserved rounds, run the decision check.

~~~sh
python3 -B "$d/stability.py" "$lab/hold-1.json" "$lab/hold-2.json" "$lab/hold-3.json"
~~~

The partial-fix run uses different labels. B is the second workflow and K
is the third revision. Both are compared with the same native A. Use
fresh folders. Each full A/B round launches ten separate model sessions.
A candidate-only round launches five.

~~~sh
for n in 1 2 3; do
  for step in collect replay; do
    python3 -B "$d/partial.py" "$step" "$lab/repos" "$pp" "$lab/hand" --round "$n"
    python3 -B "$d/partial.py" "$step" "$lab/repos" "$pp" "$lab/revision" --arms B --round "$n"
  done
done
python3 -B "$d/partial.py" report "$lab/repos" "$pp" "$lab/hand" \
  --candidate "$lab/revision" > "$lab/handoff.json"
python3 -B "$d/partial_scores.py" "$lab/handoff.json"
~~~

For infrastructure interruptions, keep the raw attempt and rerun the
same collector on the same private directory and round. Completed
answers, including failed changes, are retained. Replay must finish before
reporting. Inspect the saved commands, implementation and assertions behind
any proposed win. Timeouts and collection errors give no detection credit.
Do not equate a failure against an upstream repair with proof that a model
introduced a defect. The repair may implement a narrower contract.

## Follow-up checks

Use the private output root with the second workflow's three completed
Jinja submissions to diagnose the adapter change in disposable copies.
The script substitutes only the historical function and repeats both the
upstream tests and the submitted tests after restoring the implementation.
This diagnostic leaves the original scores unchanged.

~~~sh
python3 -B "$d/mechanism.py" "$lab/repos" "$py" "$lab/k2" "$lab/adapter-logs" > "$lab/adapter.json"
python3 -B "$d/mechanism.py" "$lab/repos" "$py" "$lab/k2" "$lab/direct-logs" --direct > "$lab/direct.json"
~~~

The direct diagnostic selects top-level test functions with a call to
the adapter, including calls in a nested function. Review possible aliases
and indirect tests in the submission. A missing direct test is recorded
as a gap. A teardown error earns no failed-test credit.

For a separate repeatability check on the same submissions, run the
later upstream tests and the new tests together under three fixed hash
seeds. The base and lifetime directories must contain all three paired
Jinja rounds. This does not call a model or change the published scores.

~~~sh
python3 -B "$d/repeatability.py" "$lab/repos" "$py" "$lab/base" "$lab/lifetime" "$lab/combined-logs" > "$lab/combined.json"
~~~

For the [read-only location check](locate.md), put the scoped plugin in
its own private directory under "$lab/loc/plugin". Check the parent
archives and historical file sets before collecting. The three rounds
below consume 36 model sessions. Run the separate [P3 review](../resilience/impact.md)
with the original impact runner and its human audit, using a checkout
that contains the historical gmstack commit.

~~~sh
python3 -B "$d/locate.py" check "$lab/repos" "$lab/loc"
for n in 1 2 3; do
  python3 -B "$d/locate.py" run "$lab/repos" "$lab/loc" --round "$n"
done
python3 -B "$d/locate.py" report "$lab/repos" "$lab/loc" > "$lab/location.json"
~~~

The [scoped checks](targeted.md) use the same three Jinja and P3 controls.
Do not add the controls to the session count again. The historical
implementation requests and the read-only file forecasts have different
outcomes and are reported separately.

For [the resource-specific regression check](lifetime.md), collect and
replay candidate arm B with `dev --only J` and `hold --only D` for
rounds 1 through 3. Complete round one with `dev --only F`,
`dev --only C` and `hold --only MASW`. Use the original matching
controls for the reports. Reproduce the [location sensitivity check](clarify.md)
in a fresh copy, applying its patch at the checkout root and using
a fresh output directory with the unchanged scoped plugin.

The final plugin also runs through three partial-fix rounds. Use a new
private output root with that snapshot, the partial-fix commands above
with `--arms B`, and `partial.py report` against the same original
handoff controls. Interpret this as a regression check on known cases.
To check whether participants' tests interfere with existing tests,
run the public command on each native and final submission in new
scratch directories. With the final snapshot stored in "$lab/release",
run

~~~sh
python3 -B "$d/repeatability.py" "$lab/repos" "$pp" "$lab/hand" "$lab/release" "$lab/joint-logs" --partial > "$lab/joint.json"
~~~
