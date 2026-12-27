# Replay the four requirement changes

See the [findings](../../docs/evals/2026-12-27-evolution.md), [outcomes](../../docs/evals/2026-12-27-evolution.json) and [changes](cases.mjs). These are controlled regressions on the existing [adaptation trials](../adapt/README.md), with no new model or blinded scoring.

## Offline

~~~sh
node evals/evolution/check.mjs
node --test tests/evolution*.test.mjs
~~~

The checker validates the fixed inputs, commits, expected stage failures and diagnostic labels. The tests also run the CLI on small disposable packages. These commands do not rerun third-party code.

## Live

Prepare the four local clones and tools described in the [adaptation replay](../adapt/README.md#live). Use the same reviewed Node dependency trees. For Python, add Black and Flake8 as in the follow-up and use the py-tools binding. Use Go 1.18.10 for gods. Keep the upstream project dependencies separate from gmstack.

Review the sources, proposed programs and commands first. Use a disposable environment with no credentials or network. The driver runs upstream code and requires a fresh output path for each project. It cannot isolate itself. Set PATH, TMPDIR, GOPATH and GOCACHE in the test environment. Use absolute paths for the existing input and output parent directories.

~~~sh
node evals/evolution/replay.mjs js "$inputs/yocto" "$out/js" "$yocto_modules"
node evals/evolution/replay.mjs ts "$inputs/extras" "$out/ts" "$extras_modules"
node evals/evolution/replay.mjs py "$inputs/tomli" "$out/py"
node evals/evolution/replay.mjs go "$inputs/gods" "$out/go"
node evals/evolution/check.mjs --live "$out"
~~~

Each project has two independent checkouts at the same commit. The driver first compares a draft with only the promise or its label changed. It then runs the approved pipeline on the original, the new fault and a previous regression. The proposed pipeline runs those three cases, a legal alternative and recovery. Each change must match the source exactly and is reverted before the next case. TypeScript rebuilds for every case.

The live checker regenerates the files, compares recorded observations with the detailed logs and checks selected test output and exact fault diagnostics. A nonzero pipeline result is retained even when expected. A successful study replay means the recorded observations were reproduced. Keep raw logs and working copies outside version control.
