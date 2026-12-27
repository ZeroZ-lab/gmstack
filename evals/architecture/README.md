# Architecture rule replay

The [six cases](cases.mjs) pin Git revisions, a proposed layout, additional project decisions, executable behavior checks and controlled edits. [Results](../../docs/evals/2026-12-27-architecture.md) describe coverage and limits.

## Verify the saved measurements

~~~sh
node evals/architecture/check.mjs
node --test tests/architecture-library.test.mjs tests/architecture-projects.test.mjs
~~~

The checker regenerates each planned architecture stage and compares its digest, revision, complete control set, expected exit codes and diagnostics with the [record](../../docs/evals/2026-12-27-architecture.json). It checks the study inputs too. This is an offline consistency check. It cannot authenticate the original machine or replace a live run.

## Reproduce locally

Review the upstream code and run in a disposable environment without credentials. The driver runs third-party tools and tests. It supplies no sandbox and installs nothing.

1. Set `inputs` to a directory containing local Git repositories named `cosmic`, `workouts`, `chalk`, `ky`, `click` and `chi`. Each needs the revision in `cases.mjs`. The driver reads Git archives and ignores worktree changes. Wild Workouts needs its whole archive for the sibling Go module.
2. Provide `$inputs/chalk-modules` and `$inputs/ky-modules` pointing to prepared `node_modules` directories. The study reused the [earlier Node dependency trees](../blueprint/README.md) with AVA 3.15.0 and tsx 4.19.2. Ky needs its TypeScript config dependencies. The focused strategy test replaces fetch locally and uses no browser.
3. Put Node, dependency-cruiser, Go, awk, Git, tar, Python with pytest and an isolated `lint-imports` on PATH. The Python fixture uses the upstream test dependencies, including SQLAlchemy 1.4.54, Redis, Flask, requests, tenacity and psycopg2. Keep Import Linter separate from the application environment to avoid loading incompatible Click versions. Prepopulate the Go module cache for `internal/trainer` and `internal/common`. Export absolute `GOPATH` and `GOCACHE`. The runner sets a fresh HOME, disables Go downloads and runs tests without external services.
4. From gmstack set `run` to a **new** directory outside the repository. Its parent must exist.

~~~sh
node evals/architecture/replay.mjs "$inputs" "$run"
node evals/architecture/check.mjs --live "$run"
~~~

The driver compares generated files before and after inspecting the package. It writes them and any additional contracts into disposable trees, runs `sh scripts/architecture.sh` on each original, applies one change at a time, restores the affected files and runs the clean check again. For debugging, add a case name to the replay command. A partial run cannot pass the six-project checker.

Inspect each log and the exit from the live checker. It checks the case name, changed paths and diagnostic lines against `results.json`. Each behavior command must supply its own success or failure markers. Graph violations must identify the expected endpoints and any reported intermediate hops. The checker compares the complete Import Linter contract titles with the generated configuration. If the analyzer reports only the endpoints, the replay also checks the injected file contents and records the affected paths. Keep private logs out of source control. Review changes to cases, generated rules, runtime versions and results together before replacing a saved record.

## Additional live checks

With the four native toolchains on PATH, run `node evals/architecture/matrix.mjs`. It creates temporary packages for all graph rules and checks legal imports, direct violations, violations through helpers and restoration.

For complete pipelines use the [Chalk and Click tools](../blueprint/README.md) including the existing Node dependencies, editorconfig-checker, gitleaks, Ruff, mypy, the Python build backend and Click's test dependencies. Keep the isolated `lint-imports` first on PATH. The Click suite here uses a separate Python environment from Cosmic Python. Use one new output directory per test.

~~~sh
node evals/architecture/pipeline.mjs click "$inputs" "$run/full-click"
node evals/architecture/pipeline.mjs chalk "$inputs" "$run/full-chalk"
~~~

Set `GMSTACK_SKILLS` to an absolute unpacked skills directory to test the packaged CLI. This test compares the entire generated pipeline, runs the clean and restored versions and requires both the verifier and report checker to reject a facade bypass. Only `arch` may fail on the bypass. Check the individual logs for any upstream skips.
