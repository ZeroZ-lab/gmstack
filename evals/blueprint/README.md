# Project pipeline replay

This study checks code generated before a checkout exists. [The five cases](cases.mjs) hold real Git revisions, project-specific inputs and controlled changes. They describe proposed constraints for the experiment. No maintainer approval is implied. See the [results and limitations](../../docs/evals/2026-12-26-blueprint.md).

## Fast checks

~~~sh
node --test tests/blueprint.test.mjs tests/blueprint-architecture.test.mjs
node evals/blueprint/check.mjs
node evals/blueprint/domain.mjs
~~~

The second command validates saved summaries and regenerates the expected project files. Each result includes a digest of the cases, replay driver and factory probe. Changes to those inputs require fresh trials. Exit 0 means the observations are consistent, including any recorded pipeline failures. It cannot authenticate private logs or rerun the third-party projects. The last command needs a local Go toolchain. It creates a disposable [inventory example](inventory.json) and checks both access restrictions and a behavioral invariant. It runs separately from the five upstream cases.

## Live checks

Use a private scratch directory outside the gmstack checkout, Git, Node 24 and a POSIX shell. Review upstream code and scripts first. Run inside a disposable environment without credentials. The live driver runs third-party code and tests, including local HTTP servers and browsers. It does not install dependencies or provide sandboxing. Keep raw logs private.

1. Prepare local Git clones of the five listed repositories with the pinned commits. Create a separate dependency directory for each Node project. Keep it outside the upstream clone. Copy the matching package manifest and npm settings into it. For this run we used `npm install --ignore-scripts --no-audit --no-fund --before=2025-01-20` there. For Ky, install `playwright@1.57.0` into a separate, empty temporary npm prefix. In the temporary Ky dependency tree move the historical `node_modules/playwright` and `node_modules/playwright-core` outside that tree. Replace both with absolute symlinks to the corresponding directories in the new prefix. Keep those targets available during replay. Set `PLAYWRIGHT_BROWSERS_PATH` to the matching local Chromium, Firefox and WebKit cache.
2. Put gitleaks, the project tools and the architecture checker on PATH. Use Node 24 for gmstack and dependency-cruiser. For Ky use an npm launcher that selects Node 18.20.5 for its upstream scripts. Use a Python 3.12.9 environment with Click's pinned test dependencies, Ruff 0.8.1, mypy 1.13.0, build 1.2.2.post1 and flit_core 3.10.1. Put an isolated Import Linter 2.7 compatible with Click 8.1.8 on PATH. See the report for the remaining versions.
3. From the gmstack root set `repos`, `lab` and `deps` to those directories. Create `lab` with no previous trials. Change PATH per case as needed. Use the original spelling of the case names.

~~~sh
node evals/blueprint/replay.mjs chalk "$repos/chalk" "$lab/chalk" "$deps/chalk/node_modules"
node evals/blueprint/replay.mjs ky "$repos/ky" "$lab/ky" "$deps/ky/node_modules"
node evals/blueprint/replay.mjs click "$repos/click" "$lab/click"
node evals/blueprint/replay.mjs chi "$repos/chi" "$lab/chi"
node evals/blueprint/replay.mjs sync "$repos/sync" "$lab/sync"
node evals/blueprint/check.mjs --collect "$lab" > "$lab/summary.json"
~~~

The replay renders the planned input before cloning. It checks out the exact commit, inspects the project and requires the same files in both previews. Only the files from the first preview are applied to the disposable clone. Each case runs the generated architecture command against the original source, a similar legal name, direct and transitive violations, a legal public entry, a direct bypass and a bypass via a helper. Click also runs the [factory contract](check_factory.py) with a deliberate regression. Each edit is restored. The driver checks tracked files and runs the complete generated pipeline on the restored tree. The reporter checks the stage results against the real process exit.

Set `GMSTACK_SKILLS` to an absolute unpacked skills directory to check packaged output. `check.mjs` uses the repository generator to detect drift between builds. The collector also compares both previews and checks the observation and pipeline log digests in the lab. Retain each full trial directory until collection. The input clones stay unchanged. The driver exit alone does not establish success. Inspect each stage and require an explicit diagnostic from the intended rule for every rejected example.
