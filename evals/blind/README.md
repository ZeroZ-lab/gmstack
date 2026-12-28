# Design before checkout

The [study and limitations](../../docs/evals/2026-12-27-blind.md) distinguish fresh predictions, bindings and execution. Four initial library cases and a previously studied service used the [original protocol](protocol.md). Two [repeat cases](followup.md) investigated API assumptions. Then came [two unseen libraries](holdout.md) and [a multi-package service](service.md).

## Inspect without executing submissions

~~~sh
node evals/blind/packet.mjs F
node evals/blind/check.mjs
node --test tests/design.test.mjs tests/blind.test.mjs
~~~

[packet.mjs](packet.mjs) combines a single request with the generic guidance used for that trial. The [answers](answers/) are the first design JSON files from ten fresh, non-author model contexts without parent chat history. Models were instructed to read only their packet and write the submission once, with no CLI or execution feedback. The collector and the replay process have access to answers and repositories. This is a procedural single blind, with no claim of host-level isolation or protection against recognition from prior training. Use new undisclosed targets to test a new model. Replaying these public submissions is a regression check.

[frozen.json](frozen.json) records SHA-256 for each packet, answer and first CLI response. The recorded G preview used Go formatting. The offline checker needs only Node and verifies G's unformatted plan. The live checker compares the native formatting too. The Python package presence check, completion markers and default runner discovery changed after collection. [check.mjs](check.mjs) uses [the original runner text](initial-contracts.json) as data to check the historical digests. The [saved observations](../../docs/evals/2026-12-27-blind.json) also pin the current unformatted plans so inference and adoption can be compared independently of gofmt. No hash authenticates the model or the time of collection.

[Verification preview digests](verification-previews.json) pin the current checker and all ten unformatted input and bound plans separately. For the 2026-12-27 record, the checker reconstructs the former history-only scanner command and original checker digest (from commit e62c1a4) as data. It never executes the restored script. Live runs must match the current generator, and new collections use the current study and plan digests. The saved trials do not establish coverage of the new scanner.

Keep the sealed packet, answer and first preview bytes in the private study archive. If the guides have changed, recover the study snapshot before reconstructing a packet. The first commit containing `evals/blind/frozen.json` identifies this version of the guides. Use a separate checkout and compare the packet digests. Keep future trials in their own edition.

## Reproduce in a disposable environment

Read [the controls](probes.mjs), [the API bindings](bind.mjs) and the submitted sources first. The scripts run third-party code and project checks. They do not provide a sandbox. Use reviewed checkouts and isolated test dependencies without credentials, and deny external access during execution. Never run a submitted command just because a trial returned it.

Set `inputs` to a private directory with local Git clones named as in [projects.mjs](projects.mjs). Provide each listed revision. The runner creates a new checkout per attempt. Use only the module files and shipping directory in the sparse H checkout. The trainer E needs the sibling common module and a populated Go cache. Supply two disposable dependency directories or symlinks, `events-modules` and `batch-modules`. Each should point to the corresponding node_modules. This experiment prepared only the existing development dependencies from the pinned manifests, with npm 11.21.3, install scripts disabled and a dependency date cutoff of 2023-07-08 for C and 2024-12-08 for D. The packages lack committed npm locks. Resolution can differ in the future.

Use Node 24.24.0, go1.25.5, Python 3.12.9, Git, POSIX shell tools, gitleaks 8.30.1, EditorConfig Checker 3.3.0 and an isolated Import Linter 2.3 with Grimp 3.21. Set absolute GOPATH and GOCACHE. Populate the required modules without changing go.mod or go.sum, then use offline verification. Keep caches separate as needed. The runtime sets HOME to its working directory, disables Go downloads and runs npm in offline mode. It links to the prepared node_modules. It does not install packages.

| Case | Local environment |
|---|---|
| A, A2 | Enable cgo and a supported compiler for the submitted race test. Set aside time for real expiration in A. |
| B | pytest 7.4.4, pytest-cov 4.1.0, Ruff 0.7.2, mypy 1.4.1, build 1.1.1, setuptools 75.6.0, wheel 0.45.1. |
| C | TypeScript 4.9.5, ESLint 7.32.0, Prettier 2.8.8, Microbundle 0.12.4, Mocha 8.4.0 and esm 3.2.25. |
| D | AVA 5.3.1, XO 0.56.0 and tsd 0.29.0. |
| E, E2 | Use the module under internal/trainer. Run the domain test and generated architecture stage only. Full tests depend on service infrastructure. |
| F | pytest 8.3.3, pytest-asyncio 0.24.0, Ruff 0.7.3, mypy 1.13.0, build 1.2.2.post1 and flit_core 3.10.1 in a second environment. |
| G, H | H requires the shipping dependencies available to `go list -mod=readonly -deps -test ./shipping/...`. |

Set `out` to a fresh output directory. Run one ID at a time. Switch the environment before the matching trial. For C the primary run keeps Node 24 throughout. The compatibility run keeps Node 24 for the generated checks and dispatches only `npm run test` to Node 20.19.5 with its matching npm. A wrapper named npm on PATH can select the second runtime for these two arguments and delegate other commands to the original npm. Do not change any submitted command, test or lint setting.

~~~sh
mkdir -p "$out/compat"
node evals/blind/replay.mjs "$inputs" "$out" A
# Repeat with B C D E A2 E2 F G H using their environments.
# With the Node 20 test wrapper on PATH only for this command
node evals/blind/replay.mjs "$inputs" "$out/compat" C
node evals/blind/check.mjs --live "$out"
~~~

The runner records nonzero exits for genuine failures. Inspect the raw logs as well as the checker, especially when runtimes differ. Go and JavaScript timing tests were sensitive to concurrent machine load. `--live` regenerates the plans, checks revisions, CLI output, stages, native assertion or dependency diagnostics, positive controls and expected misses. It verifies the complete matrix against the saved record. Neither the outer exit alone nor a partial run is sufficient. Use `--collect "$out"` to print a new candidate record to stdout after validation. Preserve the original when comparing changes.
