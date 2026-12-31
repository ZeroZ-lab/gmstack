# Development and evaluation

## Offline checks

Run in a checkout. The published npm package contains plugin resources, while development scripts and study fixtures live in the repository. Use Node 24, Python 3.11 or newer, Git and a POSIX shell for the full offline suite.

Replay needs macOS `sandbox-exec` or Linux `bubblewrap` with permission to create user and network namespaces. On Debian or Ubuntu, the package name is `bubblewrap`. A host policy can block the namespace even with the binary installed. Use a host that supports isolation. The runner never retries outside the sandbox. The complex suite tests scratch writes, source protection and isolation from a host listener. On Windows use a Linux environment with those capabilities. Native Windows support for the POSIX entry and replay has not been verified.

```sh
for suite in grid real complex resilience onboarding; do
  python3 -B -m unittest discover -s "evals/$suite" || exit 1
done
python3 -B evals/real/verify_saved.py
for suite in adapt architecture blind blueprint challenge evolution; do
  node "evals/$suite/check.mjs" || exit 1
done
for file in hooks/*.sh skills/verify/references/verify.sh; do sh -n "$file" || exit 1; done
```

Keep local release archives and install copies out of task snapshots. Prefer `npm pack --pack-destination <existing-directory-outside-the-repo>`. The narrow root ignore rules leave scripts and unrelated files under `dist/` visible. Preserve local journals before cleaning ignored files.


```bash
npm run validate
npm test
```

`validate` checks the manifest, skill frontmatter, relative links in skills, that `gm` lists every playbook and principle, checklist item IDs, the hook config, that every bundled playbook has numbered steps, and the eval suites' shape. `npm test` runs all Node tests. CI ([.github/workflows/ci.yml](../.github/workflows/ci.yml)) runs both on Node 20, 22, 24 and 26, plus shell syntax checks. New commits to the same pull request cancel superseded runs. Main branch pushes run independently. A second matrix runs offline controls and saved evidence checks on Linux and macOS. The Linux job downloads a checksum-pinned Gitleaks, runs synthetic controls and tests the installed npm archive. The macOS job also exercises the generated entry and workspace with BSD tar.

Import [the Git test setup](../tests/git-env.mjs) in suites that create disposable repositories. It clears inherited Git variables in the test process, ignores personal Git settings and disables background maintenance for fixtures. Use the [fixture helper](../scripts/fixture-git.mjs) with a private environment object in standalone checks. Neither changes the developer’s Git configuration.

### Scanner controls and benchmarks

The [scanner control](../scripts/check-scan.mjs) uses an installed Gitleaks supporting `detect`, `git --staged`, `dir` and `--gitleaks-ignore-path`. It adds a synthetic rule to the default rules and puts the temporary copy under `node_modules`. It checks an empty inventory, redaction, project ignores and relative configuration, untracked files, sibling package coverage, staged-only changes, current files and history.

~~~sh
node scripts/check-scan.mjs
node scripts/check-package.mjs
node scripts/bench-scan.mjs 3000 5
node scripts/bench-workspace.mjs 5 100
node scripts/bench-workspace.mjs 5 0
node scripts/bench-logs.mjs 96 5
node scripts/bench-source.mjs 5
~~~

The [package smoke test](../scripts/check-package.mjs) packs and installs the plugin offline in a disposable path with spaces. It exercises skill discovery, routing, source selection, Go impact tracing, TypeScript aliases and declarations, workspace evidence, reuse and a synthetic finding under a child package. Pass the path to a trusted local npm archive to check an existing build.

Before importing the plugin, the smoke test runs Gitleaks from inside the installation. An archive or an absolute path under `node_modules` can produce a successful scan of zero bytes. The [package scan rules](../scripts/package-scan.toml) extend the default rules with two coverage checks for public text in `package.json` and `skills/gm/SKILL.md`. Both must appear exactly once in the redacted JSON report. Scanner errors, missing controls and additional findings fail the check. For a finding, unpack the trusted archive into a fresh directory, enter `package/` and run `gitleaks dir --redact --ignore-gitleaks-allow .` to investigate with the default rules. CI uses Gitleaks 8.30.1.

The [scan preparation benchmark](../scripts/bench-scan.mjs) requires one fixture scan of all sample files on every trial and times the whole shell entry with other commands stubbed. Pass an older trusted template as the third argument to compare on the same machine. Keep timing comparisons separate from scan coverage. Performance depends on filesystem, process startup cost, file size and cache state.

The [workspace benchmark](../scripts/bench-workspace.mjs) needs Gitleaks. It alternates serial and four-worker runs of twelve packages in four dependency chains, with a separate root scan. Each sample checks the stage outcomes, result order, scan count and reuse state. The second argument sets a simulated wait in milliseconds per package. Use zero to measure the fixture without that delay. Results include process startup, Git and the scanner.

The [source benchmark](../scripts/bench-source.mjs) measures a range after four million blank lines, a million adjacent matches and one import after 1.8 million blank lines. It checks stdout, stderr and exit status for every fresh process, including the expected omission warning. The first argument sets the trial count. Pass a trusted checkout’s `skills/gm/scripts` directory as the second argument for a comparison. Compare median elapsed and CPU time in milliseconds and peak resident memory in KiB on the same Node version and machine.

The [log benchmark](../scripts/bench-logs.mjs) generates a passing report with a single long diagnostic line. It measures standalone validation, detailed comparison and a whole-file digest with a marker near the end. Each sample starts a fresh Node process and reports elapsed time and CPU time in milliseconds and peak resident memory in KiB. The first argument sets the diagnostic size in MiB, the second sets the trial count. Pass the `skills/verify/scripts` directory of a trusted older checkout as the third argument to compare two implementations. This runs the checkers and the sibling `skills/gm/scripts/journal.mjs` from that checkout. Keep the runtime and machine consistent across the two measurements.

### Pinned project checks

Use the [onboarding replay](../evals/onboarding/README.md) to inspect four pinned repositories and exercise JavaScript and Python behavior checks. Optional trials compile a TypeScript consumer and compare Go verification logs. The [observations](evals/2026-12-29-onboarding.md) cover two introduced regressions per package and the original Go format failure. These deterministic controls require no model quota.

## Live evaluations

These commands use the configured host and consume quota. Use a disposable fixture.

```bash
node scripts/eval-routing.mjs --fixture /path/to/a/gmstack-managed/project
```

Routing eval: runs each prompt in [evals/routing.json](../evals/routing.json) through headless Claude Code with read-only tools and checks which skill and playbook it chose. English and Chinese cases include standalone validation, tests, checklist counts, code cleanup and prose editing. Compare a named `review` of a diff with a named `plan` followed by implementation. The grader checks the first successfully selected skill or playbook after routing, in request order. For extensions, use a standalone `node <path>/check-playbooks.mjs --show <name>` command. The grader checks its output and rejects ambiguous shell commands. Failed routing attempts cannot earn credit or qualify as a direct answer. Compare the Chinese diagnosis and fix cases with `--only zh-diagnosis,zh-fix`. Some cases add project playbooks from [evals/overlays/](../evals/overlays/), including one with a broken anchor.

Both graders recognize `--context-ids` and repeated `--seen-context ID` before `--start`. The new workflow must appear with matching content IDs. A shared delivery block may be marked seen. A marker alone adds no read. The routing report lists repeated successful top-level skill or playbook loads separately, including a direct file read after a CLI load. Repeats do not change the first choice or prove a wasted call. Check for changed content and intentional refreshes.

```bash
node scripts/eval-flow.mjs --fixture /path/to/a/gmstack-managed/git/repo
```

Use `--only plan-chat-detail,plan-then-build` to exercise planning. The first case checks for both JSON examples, a source path, a verification command and no writes. The second checks that a foreground plan invocation and saved plan precede the first observed TypeScript test or source edit. These markers cannot establish semantic quality. The [Plan study](../evals/plan-study.md) pairs model runs and checks the answers for compatibility, uncertain dependencies and replanning.

Report optional task-tool use and manual cleanup separately. Required steps determine completion. Keep the final delivery, verification, regression and independent review checks. Compare only reports with the same required steps. The progress fixture requests verification and a checklist audit.

Both runners reject invalid selections and numeric settings before launching. Exit 0 means the selected checks passed, 1 means a scored miss, 2 means invalid arguments and 3 means incomplete evidence. A discovery listing alone cannot earn a workflow step. A project override requires confirmed `--show`.

Flow eval: runs whole tasks from [evals/flow.json](../evals/flow.json) on a throwaway copy of the fixture, with edits allowed, and checks required markers (tdd invoked, verify run, a reviewer subagent spawned, CHECKLIST.md changed, no source file touched, and so on). Every playbook has at least one case; `init` starts from an empty repo, and the handoff cases plant uncommitted work or a saved note. The handoff-resume case also requires a TypeScript implementation change under `src/`, numeric JSON and fixed-precision string output, successful verification and review on the same files. Feature, bug-fix and refactor cases also check that a successful verify run, CLI evidence and an independent APPROVE verdict cover the final worktree. The tinycalc fixture uses foreground calls. Feature checks exercise `--json` with integer operands. The bug-fix check observes `1.50` before the fix and `-1.50` on the final worktree for `--precision 2 -1.5`. The refactor check requires verification on both snapshots and compares exit status, stdout and stderr for ordinary output, precision formatting and invalid input. The eval reports missing or unrecognized evidence as a failed step. It prints each case's completion rate. Slow: several minutes and real tokens per case. The agent's Bash runs inside Claude Code's sandbox ([scripts/eval-sandbox.mjs](../scripts/eval-sandbox.mjs)): it can write only to the throwaway copy, a temp dir, and a per-eval npm cache, reach only the npm registry, and never retry outside the sandbox; `sudo`, `brew`, global installs, and `git push` are denied outright. The run fails at startup if the sandbox can't start. macOS needs nothing extra; Linux needs `bubblewrap` and `socat`. Both evals take `--unsandboxed` to turn it off (native Windows has no sandbox).

```bash
node scripts/probe-sandbox.mjs
```

Sandbox probe: one short headless run with the flow eval's exact permissions that tries to write outside the working copy (Write tool and Bash), reach a non-allowlisted host, reach the npm registry, and write inside the copy, then checks the filesystem for what actually happened. Run it after changing [scripts/eval-sandbox.mjs](../scripts/eval-sandbox.mjs).

### Focused Codex evaluation

The [real-project suite](../evals/real/README.md) compares native Codex and gmstack on historical changes, partial repairs and read-only impact analysis. The [results](evals/2026-12-26-real-impact.md) separate fixes, regression checks, test portability and file discovery.

The [resilience suite](../evals/resilience/README.md) checks local recovery, single-consumer regressions, and continuity across fresh sessions. [Study results](evals/2026-12-26-resilience.md) distinguish working code, reproducible evidence and checkpoint continuity.

The [0.20 complex engineering evaluation](../evals/complex/README.md) compares native Codex with automatic skill routing. It checks concurrency, migration, handoff, refactoring and review outcomes. It also tests whether submitted regression suites catch independent faults on a reference implementation. See the [paired results and limits](evals/2026-12-26-complex.md). Run the offline controls before spending quota on live comparisons.

The [three-arm experiment](evals/2026-12-18-grid.md) compares native Codex, automatic routing and explicit skill requests on 12 tasks from this repository. All three groups passed every hidden implementation check. The shorter chat proposal format reduced output tokens by 58.8% across six paired runs on two design tasks. See the [per-run data](evals/2026-12-18-grid.json) and [reproduction guide](../evals/grid/README.md) for the scoring rules and limits.

The [engineering suite](../evals/engineering.md) covers eight skills using repository slices and isolated Codex sessions. The [baseline and paired results](evals/2026-12-17-engineering.md) separate task outcomes, evidence collection and output size. Live trials consume quota. Hidden mutation checks currently require macOS and Node 24.


The [cleanup experiment](../evals/cleanup.md) compares the base model, global instructions, the pinned deslop skill and a local revision on the same Git fixtures. It grades file contents, unrelated work, HEAD and index independently of the model's report. Run it separately from the Claude Code suites above. See the [v0.10.0 baseline and first comparison](evals/2026-12-17.md).

The flow report distinguishes loading TDD from observing a red/green cycle. The diagnostic recognizes a foreground TypeScript test edit, a failed test command with assertion output, an implementation edit under src and the same command reporting a positive pass count. It cannot prove which assertion changed, and shell edits or unrecognized runners may leave the cycle unobserved. It does not change the step denominator. Review's no-fix step checks every path reported by Git and fails if that evidence is unavailable.

For previously captured one-command-per-file Codex routing sessions, run `node scripts/replay-routing.mjs <session-directory>`. The directory must still contain each case's original folder, request (.prompt) and event stream (.jsonl). This regrades stored decisions without invoking a model. For older captures, select the original IDs explicitly with `--only id,id`. The default requires the entire current suite. Missing selected traces or changed requests fail replay.

Original design and historical decisions in [docs/DESIGN.md](DESIGN.md).
