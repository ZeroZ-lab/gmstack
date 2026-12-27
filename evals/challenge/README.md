# Reproduce rule effectiveness trials

Read the [results](../../docs/evals/2026-12-27-challenge.md), [probe sites](cases.mjs) and [control variants](experiments.mjs). These are controlled tests on known examples. All altered checks are separate in-memory inputs to the runner.

## Offline checks

~~~sh
node evals/challenge/check.mjs
node --test tests/challenge*.test.mjs
~~~

These check the saved input digests, outcomes, control inventory, scoring conditions and disposable CLI examples. They do not recreate upstream projects or authenticate a previous run.

## Live replay

Prepare the local package copies from the [evolution trials](../evolution/README.md#live). Use their completed output directory as `evolution`. Each package must still be on its pinned commit with the original implementation restored. Keep the TypeScript distribution from that build. The selected files in [cases.mjs](cases.mjs) are sufficient for the isolated runs. The compiler and project test dependencies from the earlier build are unnecessary during replay.

Use a disposable offline environment without credentials. Review the application files, programs, test helpers, generated cases and runtime tools before execution. Provide an existing output parent and absolute paths. Put the following tools on PATH. The recorded runs used macOS arm64, Node 24.24.0, Python 3.12.9, Go 1.25.5, dependency-cruiser 17.3.8, Import Linter 2.7, sh and awk.

~~~sh
node evals/challenge/replay.mjs graph "$out/graph"
node evals/challenge/replay.mjs projects "$out/projects" "$evolution"
node evals/challenge/check.mjs --live "$out" "$evolution"
~~~

The driver invokes the shipped CLI in planning and execution modes. It checks the exits, compares trial fingerprints and verifies the selected project files after each run. The checker rereads plans, probes, stage outputs and assertion counts. It rejects different or missing controls, unrelated failures, altered outcomes and a recovery with different inputs. The evidence digest covers trial identity, input hashes, signals, exits and assertion counts. Raw child output is discarded. Individual output digests can differ across temporary paths or tool versions.

For a new study, `--collect "$out" "$evolution"` prints the candidate record after the same stage checks. Review any differences. Keep the original record available. Do not count the two Go package boundaries repeated across program variants as additional independent graph templates.
