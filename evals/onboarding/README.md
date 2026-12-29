# Offline onboarding replay

This check exercises the installed logic against four fixed open-source snapshots. It inspects metadata for all four. It runs generated JavaScript and Python contracts. Add the TypeScript compiler check and seven-stage Go run to reproduce the complete study. It uses no model or credentials. See the [recorded results](../../docs/evals/2026-12-29-onboarding.md).

## Prepare the inputs

Use Node 24, Git, Python 3.11 or newer and the [replay sandbox](../../docs/development.md#offline-checks). The generated Python checks call `python` on PATH. The optional Go checks need a trusted Go installation with gofmt, Gitleaks 8.30.1 and GNU or BSD tar on PATH. Keep the toolchain and projects outside the plugin checkout.

If clean pinned checkouts are already available, set `lab` to their parent directory and skip the following network step. This example downloads public sources into fresh directories and installs no project dependencies.

~~~sh
set -eu
lab=$(mktemp -d)
checkout_fixture() {
  git init -q "$lab/$1"
  git -C "$lab/$1" fetch --no-tags --depth=1 "https://github.com/$2.git" "$3"
  git -C "$lab/$1" checkout -q --detach FETCH_HEAD
}
checkout_fixture is-stream sindresorhus/is-stream 7a154e620ac1c4fabacf92af64d60e6083c6a8d1
checkout_fixture type-fest sindresorhus/type-fest 3e079170b4a928a045d02d10af7a1c5c8c044f2c
checkout_fixture itsdangerous pallets/itsdangerous 672971d66a2ef9f85151e53283113f33d642dabd
checkout_fixture uuid google/uuid 2d3c2a9cc518326daf99a383f07c4d3c44317e4d
~~~

To include the type-level checks, point `deps` at a trusted prefix containing `node_modules/typescript` and `node_modules/tagged-tag` at the versions below. To prepare a new isolated prefix, use this optional network step.

~~~sh
deps=$(mktemp -d)
npm install --prefix "$deps" --no-save --ignore-scripts --no-package-lock --no-audit --no-fund \
  typescript@6.0.3 tagged-tag@1.0.0
~~~

## Run from the gmstack checkout

~~~sh
python3 -B evals/onboarding/replay.py "$lab"
python3 -B evals/onboarding/replay.py --ts-deps "$deps/node_modules" --go "$lab"
~~~

The first command covers project metadata, streams and text conversion. The second includes all four projects. Each optional flag can also run independently. On Linux use a self-contained Go installation in a standard system location or under a dedicated prefix with a `bin` directory. Set `GOROOT` if required. The replay denies networking and keeps writes inside disposable directories. Run trusted toolchains only. The preview runs gofmt on the generated source.

- [replay.py](replay.py) checks HEAD, clean status, detected stack and literal CI hints. Each case runs in a new disposable project. The JavaScript, Python and TypeScript checks run the generated architecture script with read-only source and writable scratch space.
- [Stream contracts](streams.json) check the public JavaScript entry. [Text conversion contracts](text.json) bind the Python package's public `want_bytes` helper. The preview must retain the upstream npm test script for the Node packages and disable Ruff's automatic fixes for Python.
- [Tuple checks](tuple.json) run the pinned compiler against [a consumer](tuple.ts) that imports the public TypeScript entry. The replay requires the compiler's input list to contain the fixture, public entry and tuple declaration. A rejection must name the expected failed assertion with diagnostic TS2344. This focused check uses independent compiler options and leaves the upstream tsconfig untouched.
- [go_replay.py](go_replay.py) applies [a binary round-trip contract](uuid.json) to fresh source exports of the Go library. It runs gofmt, vet, type checks, build, the upstream test suite, the generated contract and Gitleaks. Each variant has its own build cache. The source export limits the scan to files. The [separate scanner control](../../scripts/check-scan.mjs) exercises Git staging and history.
- The Go baseline may already fail formatting. Each comparison checks for the same diagnostic and reports new failures separately. The harness requires the expected assertions, native test outcomes and continued scan coverage. It rejects unexpected failures or changes in stage coverage.

The JSON preserves stage failures. Exit 0 from the harness means the controls matched their expected results. Projects with failing stages remain unverified. Diff a new run against the [saved observations](../../docs/evals/2026-12-29-onboarding.json) only under comparable conditions. Check the saved observations and TypeScript diagnostic parser without project checkouts using `python3 -B -m unittest discover -s evals/onboarding`. Do not publish raw logs or mix the controls with agent-quality scores.
