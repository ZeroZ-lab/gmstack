# Replay the package adaptation trials

See the [results](../../docs/evals/2026-12-27-adapt.md), [protocol](protocol.md), [first designs](designs/) and [separate bindings](bindings/). The [case definitions](cases.mjs) pin commits and interventions. The package being tested never supplies a scoring rule.

## Offline

~~~sh
node evals/adapt/check.mjs
node --test tests/adapt.test.mjs tests/adapt-projects.test.mjs
~~~

The checker verifies the saved study, inputs, checks, revisions, changed files, diagnostics, stage results and report exits. It does not execute upstream programs or authenticate the date or authorship of the submissions.

## Live

Read the submitted programs, commands and pinned project code first. Run only reviewed checkouts in disposable environments without credentials or network access. The replay driver uses local clones, disables Go and npm downloads and runs the selected project commands. It is **not a sandbox**. Keep archives, caches, builds, raw logs and dependency directories outside source control.

Use an absolute `inputs` directory containing the local Git clones below. Create a fresh `out` directory with an empty `compat` subdirectory. The driver makes its own checkout and requires a new path for every run. Provide the two prepared Node dependency trees separately. Set PATH, GOPATH, GOCACHE and TMPDIR for the test environment. Allow writes to the scratch area. The reported runs used macOS arm64, Node 22.21.1, npm 10.9.4 for project commands, Git, POSIX shell, EditorConfig Checker 3.3.0 and gitleaks 8.30.1. The secret scan covers only visible Git history.

| Directory | Input and tools |
|---|---|
| yocto | yocto-queue 1.2.2, AVA 3.15.0, XO 0.44.0 and tsd 0.17.0 |
| extras | ts-extras 0.15.0, AVA 6.4.1, XO 0.60.0, TypeScript 5.9.2, tsx 4.20.4 and type-fest 4.41.0 |
| tomli | tomli 2.0.2, Python 3.12.9 with build 1.2.2.post1, flit_core 3.10.1, mypy 1.13.0 and Ruff 0.7.3 |
| gods | gods 1.18.1, Go 1.25.5. Use Go 1.18.10 for the separate CI version comparison. |
| signals | [F](../blind/projects.mjs), same Python environment plus pytest 8.3.3 and pytest-asyncio 0.24.0 |
| state | [G](../blind/projects.mjs), Go 1.25.5, a compiler supporting the race detector and golangci-lint 2.5.0 |

The two Node projects have no committed npm lock. The study resolved their existing manifest dependencies in separate temporary directories with npm 11.21.3, lifecycle scripts disabled, and cutoffs of 2025-11-11 and 2025-08-15 at 23:59:59 UTC respectively. Future resolutions can differ. Supply Black 24.8.0 and Flake8 7.1.1 with flake8-bugbear 24.12.12, flake8-builtins 3.2.0 and flake8-comprehensions 3.17.0 for the Python follow-up. These are project tools, not requirements of gmstack.

~~~sh
node evals/adapt/replay.mjs js "$inputs/yocto" "$out/js" "$yocto_modules"
node evals/adapt/replay.mjs ts "$inputs/extras" "$out/ts" "$extras_modules"
node evals/adapt/replay.mjs py "$inputs/tomli" "$out/py"
node evals/adapt/replay.mjs go "$inputs/gods" "$out/go"
node evals/adapt/replay.mjs py-tools "$inputs/tomli" "$out/compat/py-tools"
node evals/adapt/replay.mjs F "$inputs/signals" "$out/compat/F"
node evals/adapt/replay.mjs G "$inputs/state" "$out/compat/G"
PATH="$go118_bin:$PATH" node evals/adapt/replay.mjs go "$inputs/gods" "$out/compat/go"
node evals/adapt/check.mjs --live "$out"
~~~

The driver saves nonzero results for each intervention. A zero driver exit only confirms collection. The live checker compares the current generated files with the previews and actual adopted copies. It checks the exact interventions, stage summaries, upstream test reports, original lint and format diagnostics, corresponding contract failures and restoration. `--collect "$out"` prints candidate evidence after validation. Inspect every difference against the existing record. Keep compatibility runs and follow-ups distinct from the first attempts. Supply new undisclosed cases to evaluate another model.
