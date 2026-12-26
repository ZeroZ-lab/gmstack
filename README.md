# <img src="./assets/icon.png" width="40" height="40" align="center" alt=""> gmstack

An evidence-first skill stack for AI-assisted software development, for Claude Code.

Tell `/gmstack:gm` what you want. It routes the task to a playbook, runs it step by step, and backs every "done" with verifiable evidence tracked in the repo's `CHECKLIST.md` — command + exit code + log path, CI link, file:line, or PR number.

## Skills

| Skill | What it does |
|---|---|
| `gm` | Routes tasks to a playbook and uses the [default loop](skills/gm/SKILL.md#default-loop) when none applies |
| `init` | Creates or onboards a project under engineering checklist v1.3: tier (M/S/C), tags, skeleton, AGENTS.md, CHECKLIST.md, verify entry point, CI |
| `checklist` | Owns CHECKLIST.md: statuses, evidence format, staleness rechecks, audits |
| `verify` | Runs the project's single verify entry point and reports per-step PASS/FAIL/SKIPPED |
| `plan` | Sizes the plan by risk and scope. Maps acceptance criteria to tasks, dependencies and verification steps |
| `tdd` | Test one behavior at a time. Capture red/green evidence, run related tests per slice and the full suite before delivery |
| `review` | A fresh reviewer checks the diff and its evidence. Standalone review is read-only. The delivery workflow handles authorized fixes |
| `deslop` | Removes AI code slop from the current diff before commit, behavior unchanged, verify after |
| `unslop` | Edits prose (reports, docs, PRs, commits; English and Chinese) to remove AI writing patterns |

Playbooks live in `skills/gm/playbooks/`; the index in [skills/gm/references/playbook-index.md](skills/gm/references/playbook-index.md) lists each with when it applies.

## Automatic routing

A SessionStart hook tells Claude to use `gm` for multi-file changes, bug reports, reviews, refactors, investigations, prototypes, and pause/resume, so you can describe the task without naming a skill. In a repo with `CHECKLIST.md`, it also notes that the repo is managed by gmstack, and it lists any project playbooks (below) with their `when` lines.

A design-only request goes directly to `plan` and stops with the proposal. If the user asks for both design and implementation, `gm` selects the delivery playbook even when the request names `plan`. For a lookup with one authoritative source, read it and cite the field or line. A request to diagnose a failure without edits goes to investigation. A request to fix the same failure goes to bug-fix and requires a reproduction. A standalone review ends with findings.

The [execution rules](skills/gm/SKILL.md#execution) cover all playbooks. On hosts without Claude Code's task or skill tools, track numbered steps in the session and read the named skill files directly. Independent review still requires a fresh reviewer. The bundled live evaluation runners use Claude Code.

It is on by default. To turn it off:

| Scope | How |
|---|---|
| One session | `GMSTACK_ROUTING=off claude` |
| One project | `mkdir -p .gmstack && echo off > .gmstack/routing` at the repo root |
| All projects | `mkdir -p ~/.config/gmstack && echo off > ~/.config/gmstack/routing` |

## Planning

[Plan](skills/plan/SKILL.md) chooses the depth of a proposal independently of the project's checklist tier. Check L3 first. Changing a shared schema can require a full plan even when it touches one file.

| Depth | When to use it | Output |
|---|---|---|
| L1 | Obvious local single-file edit with no material unknowns | One line with the path, change and expected result |
| L2 | Other changes inside one module | Data, signatures, ordered tasks and acceptance checks |
| L3 | Cross-module or multi-agent implementation, shared contracts, high risk or an explicit request for detail | Criteria mapped to tasks, dependencies, ownership, approvals and checks |

Chat-only requests keep the plan and any proposed architecture decision record (ADR) inline. Ask for a detailed plan to get the full structure in chat. For long tasks, include the exact paths of any plan and ADR in the checkpoint scope before starting it.

If a missing fact could change the design, propose the smallest check that could settle it before dependent work. State what to do if it fails or remains inconclusive. A planning-only request stops at the proposal. Group work by observable behavior, pairing each change with its checks. Detail the next milestone and keep later outcomes and dependencies visible. When evidence changes, revise affected steps and recheck their results. See [worked examples](skills/plan/references/examples.md).

Plan a failing test for new behavior or a bug fix. For a refactor, compare public behavior against the original baseline. For migrations, specify the rollout order, compatibility tests, rollback conditions and how to handle data already written by the new version. In a detailed plan, link each task to a criterion and a verification command. Name missing dependencies and the environment needed to run any blocked checks.

### Following a change across modules

Use the [impact guide](skills/plan/references/impact.md) when the consumer list is uncertain. At a Git root, point the helper at the shared code and identifiers that cross its boundary. To trace gmstack's own local-output policy, run

```sh
node skills/gm/scripts/impact.mjs -s isLocalOutput,candidateId skills/gm/scripts/local-output.mjs
```

The helper reads JS, TS and Python sources without loading project modules. It lists possible importers, direct dependencies and literal matches. Follow each lead to the actual behavior before deciding which files need edits. A match can be a comment. Runtime registration, aliases and generated calls can be absent.

Use `--callers-only` to omit direct dependency hints and `-t` for a literal such as a field operation. Exit 1 signals omitted paths or skipped files. Exit 2 signals invalid input or unavailable data. Outside Git, provide a NUL-separated inventory of relative paths, for example

```sh
rg --files -0 skills scripts tests | node skills/gm/scripts/impact.mjs --files0 skills/gm/scripts/local-output.mjs
```

## Project files

gmstack creates directories under `.gmstack/` as needed. Share `routing` and `playbooks/` with the team. Commit `plans/` when required. Ignore `tasks/`, `trail/` and `reports/` individually so configuration stays visible. Local checkpoints and feature journals (`tasks/flow/<id>/`) can be lost when cleaning ignored files. Keep CHECKLIST.md at the root and product and architecture documents in docs/.

Existing projects can resume plans in `docs/plans/` and handoffs in `.gm/trail/`. Project playbooks in `.gm/playbooks/` still load unless a new file has the same name. Active legacy checkpoints and existing feature journals continue in place. Existing verify scripts can keep writing to `reports/`. No automatic migration is needed.

## Long tasks

For changes across modules, agents or sessions, gm follows [checkpoints](skills/gm/references/checkpoints.md). The agent records the goal, constraints, non-goals, scope and ordered acceptance checks before delivery edits. Records are local to one Git worktree. No additional service is required.

SessionStart shows a short reminder after startup, resume, clear or compact when routing is enabled. On any host, run `node <plugin>/skills/gm/scripts/task.mjs check` to inspect the active task, changed scope, next action and missing evidence. A zero exit from this inspection can still have pending work. The agent checkpoints at stage boundaries. It must still run the project's verification and obtain independent review.

`check` lists changed paths and explains each pending criterion in `pendingReasons`. Rechecking a producer makes dependent checks pending even when source files stay identical. Real file changes still invalidate evidence for the whole snapshot. Dependencies are declared in the plan. The tool does not infer the module graph.

When an exit code alone cannot prove success, declare a distinctive literal `expect` on the step. For example, `{"id":"replay","acceptance":"Replay and tests passed","expect":"REPLAY_ACCEPTED"}` requires a zero exit and that marker in the combined log. The checker must emit it only after validating all required results on the current snapshot. The CLI matches text and cannot interpret arbitrary report formats. Existing steps keep their exit-code behavior.

For confirmed user changes outside scope, follow [external edits on resume](skills/gm/references/checkpoints.md#external-edits-on-resume). `reconcile ID REV` records the reviewed fingerprint, exact paths and reason. It never edits those files, expands the plan or authorizes release. All prior checks must be rerun. The caller must verify ownership. The command cannot authenticate a reason. Preserve the journal and keep a compatible reader for new records. Older clients reject steps with `expect` and may report reconciled paths as drift.

## Delivery and follow-up

Feature, bug-fix and refactor use [shared delivery](skills/gm/references/delivery.md#shared-delivery). Record time and evidence from intake. Load each instruction at first use. Use the shared delivery rules from intake. Defer cleanup and reporting skills until first use. Keep the pre-change refactor verification, early pilot and checkpoint checks. Refresh missing, truncated or changed instructions. Cleanup runs full verification. The final step cites that run only when its log, snapshot, command and inputs still match. Each workflow keeps its numbered extension anchors, behavioral checks and independent review. After approval inspect the entire delta. Read the [prose exception](skills/gm/references/prose-exception.md) before skipping reruns for spelling, punctuation or layout edits. If the rule is unavailable, rerun the checks.

Chat summaries give the outcome, checks, review verdict, blockers and a link to the evidence. Detailed records include timing, repeat runs and review findings. Ask for the full report to see it inline. If a record cannot be saved and linked, the full report stays in chat.

In the feature pilot, [check cleanup evidence](skills/gm/references/feature-pilot.md#cleanup-evidence) with `flow.mjs feature reuse` before citing the original verification log.

### Feature implementation

In step 3, use known paths or list matches first. On shell hosts, combine planning and test guidance with the first bounded source read. For example, with `gm` pointing to the installed gm skill directory, adapt the symbol and paths to your project.

```sh
node "$gm/scripts/feature-context.mjs" --ids -s parse src/parser.js tests/parser.test.js
```

The command loads the installed plan, TDD and good-test rules, then runs `source.mjs` with the same arguments. With no arguments it still prints guidance and an example only. Native skill hosts invoke skills normally and run `source.mjs` directly.

Reuse visible rules and source in steps 4–5. For gaps, call `source.mjs` alone. Pass `--seen ID` for each still-visible block that may overlap. Identical blocks retain file and line references. Changed content prints again. A nonzero exit or truncated output requires follow-up. The byte budget covers source blocks only. Inspect the fresh diff and verify separately.

Use one row per acceptance criterion from planning through delivery. Keep the expected behavior, red and green test results and separate real-entry evidence together. Reference the rows in required plans and reports.

## Project playbooks

A project can change a bundled playbook or add its own in `.gmstack/playbooks/` (or, for one user across every repo, `~/.config/gmstack/playbooks/`). A change is anchored on a quoted run of the bundled step's own words:

```markdown
---
extends: feature
when: the change adds or changes a command-line flag
---

- **After** "Update docs the feature changes": Add the flag's entry to `docs/flags.md`.
```

On hosts without native Skill/Read tools, a clear bundled match can start with `node skills/gm/scripts/check-playbooks.mjs --start feature` (substitute the bundled name). It validates project and user workflows first. With no custom files it reads only the selected bundled workflow and appends the shared delivery rules for feature, bug-fix and refactor. With any custom workflow it lists the choices so a matching standalone workflow can take precedence. Unknown bundled names exit 2. Invalid extensions exit 1 without printing a workflow.

For native Skill/Read hosts or uncertain matches, run the script without arguments for discovery. Read the shared delivery rules separately when the selected workflow requires them and they are absent. After a listing, select the workflow and run the script with `--show <name>` to read every applicable change. When a gmstack upgrade rewords a step and an anchor no longer matches, the script fails and `gm` reports it instead of guessing. Format: [skills/gm/references/project-playbooks.md](skills/gm/references/project-playbooks.md). Run the check in CI to catch a broken anchor on upgrade.

Principles (in `skills/gm/references/principles.md`): 12 short rules the playbooks cite — smallest change, data shape first, prove it works, fix root causes, and more.

## Experimental adaptive execution

Set `GMSTACK_ADAPTIVE=1` in the environment of the shell running `check-playbooks.mjs --start`. Clean feature, bug-fix and refactor starts append [adaptive guidance](skills/gm/references/adaptive.md) when the repository has no root CHECKLIST.md and `GMSTACK_PILOT=1` is absent. Custom workflows retain normal discovery. Omit the variable for the default workflow.

The agent checks scope and risk. A local change with one known verification entry can group reads by phase and reuse an executable probe at separate checkpoints. A pilot request, a required plan document, uncertainty or expanding scope calls for full execution. Every numbered step, full verification and independent review still apply. The CLI supplies instructions only. It cannot enforce the agent's choice.

## Feature and release-gate pilots

Set `GMSTACK_PILOT=1` in the session running gmstack to opt into the feature and gate checks. You can also run either checker directly from a project. The switch guides the agent through the playbooks. A required CI check is a separate project configuration.

- The [feature playbook](skills/gm/playbooks/feature.md) records acceptance criteria, actual command outcomes and a candidate-bound review. Use its final check before calling the feature complete.
- The [gate playbook](skills/gm/playbooks/gate.md) takes evidence supplied by the project's trusted host or CI. The release command returns 0 for releasable, 1 for a blocked release and 2 for a checker or input error. Missing trusted evidence keeps the pilot gate closed. The existing `count.mjs` command continues to report checklist counts with its original exit codes.

By default, both pilots use the same [candidate ID](skills/gm/scripts/candidate.mjs). Run `node <plugin>/skills/gm/scripts/candidate.mjs` at the Git worktree root to inspect it. It includes the branch (or detached HEAD), commit, index, working files and non-ignored new files. Untracked `.gmstack/tasks/`, `.gmstack/trail/`, `.gmstack/reports/`, legacy `reports/` and `.gm/trail/` are reserved for evidence; tracked files there remain included. Use the same checkout state when comparing evidence. Submodules, nested repositories and unresolved merges need a separate check and currently block these pilots. Projects using external inputs, ignored source files or dependencies reached through symlinks must verify those inputs separately in their trusted build.

For opt-in reuse across Git checkouts, supply a verification profile describing the project's command and external conditions. The portable ID binds the delivered content, modes, OS, architecture, Node version and that profile. Identical staged, committed and detached content can share run evidence. Feature reviews stay bound to their task and commit; release reviews also need the trusted launcher's exact review context. See [portable feature evidence](skills/gm/references/feature-pilot.md#portable-feature-evidence) and the [gate pilot](skills/gm/references/gate-pilot.md). Switching between macOS and Linux, or between Node versions, calls for fresh runs.

The [upgrade plan](docs/plans/2026-12-01-gmstack-workflow-upgrade.md) describes the rollout and acceptance criteria.

## Engineering checklist v1.3

Use the [catalog](skills/checklist/references/checklist-v1.3.md) to select checks. For example, `node skills/checklist/scripts/catalog.mjs S LIB I18N` prints the 92 IDs for a standard multilingual library. Use just the tier for an untagged project. Higher tiers include lower tiers. Any matching row tag qualifies, and the LLM and mobile sections pass their tags to every item.

Count and the release gate require one declaration each for `- Tier: S`, `- Tags: [LIB] [I18N]` (or `none`) and `- Checklist version: v1.3`, adjusted for the project. Every applicable ID must appear. Only the first six gates and additional gates marked Yes block on status. Keep all gates together with no blank lines. Invalid structure, missing checks and incomplete PASS or N/A evidence block release.

Complete v1.2 checklists remain readable. Follow the [upgrade and evidence rules](skills/checklist/SKILL.md#file-format) before changing the version. Preserve project gates and recheck existing evidence.

## Count checklist rows

Run `node skills/checklist/scripts/count.mjs` to count rows in `./CHECKLIST.md`. Pass a file path to count a different checklist, or pass `-` to read Markdown from standard input.

```sh
generate-checklist | node skills/checklist/scripts/count.mjs -
```

Exit 0 means the checklist parsed successfully, even if a blocking gate is open. Exit 1 indicates checklist problems and exit 2 indicates unreadable input. Use the release workflow for the final decision.

## Install from GitHub

In Claude Code, add this repo as a plugin marketplace and install the plugin:

```text
/plugin marketplace add ZeroZ-lab/gmstack
/plugin install gmstack@gmstack
```

Restart Claude Code (or run `/reload-plugins`) so the skills and the SessionStart hook load. To upgrade later:

```text
/plugin marketplace update gmstack
```

Or from a shell, without opening Claude Code:

```bash
claude plugin marketplace add ZeroZ-lab/gmstack
```

```bash
claude plugin install gmstack@gmstack
```

It is also listed in the [gm-skills](https://github.com/ZeroZ-lab/gm-skills) marketplace: `/plugin marketplace add ZeroZ-lab/gm-skills`, then `/plugin install gmstack@gm-skills`.

## Install in DeepSeek Harness

This repository is also a DeepSeek Harness bundle. The Claude Code plugin files stay as they are; the DSH bundle adds a Host plugin (`dsh/index.js`) that reads the same `skills/` files and runs the same [SessionStart hook](hooks/session-start.sh).

In DeepSeek Harness, open **Plugins**, choose **Add plugin**, then **Install a third-party plugin** and enter the npm package name:

```text
dsh-gmstack
```

The GitHub repository URL (`https://github.com/ZeroZ-lab/gmstack.git`) and a local checkout directory also work. The bundle becomes available to every session in the profile. It requires DSH `^0.3.0-rc.4`, as declared in `engines.dsh`.

The Host plugin registers all nine skills with DSH's skill registry and registers the hook's routing context as a per-agent system prompt section when an agent starts, resumes, clears or compacts. DSH skill names have no plugin prefix, so routing text and loaded skill bodies use `gm`/`plan`/`review` instead of `gmstack:gm`/`gmstack:plan`/`gmstack:review`. The hook's off switches still apply: `GMSTACK_ROUTING=off`, a `.gmstack/routing` file at the repo root, or `~/.config/gmstack/routing`. Session-start routing runs through `/bin/sh` and is skipped on Windows; the skills still load.

## Try it locally

To run a checkout without installing it:

```bash
git clone https://github.com/ZeroZ-lab/gmstack.git
```

```bash
claude --plugin-dir /path/to/gmstack
```

Then, in a new or existing project:

```text
/gmstack:gm create a new project here
/gmstack:gm add a --json flag to the CLI
/gmstack:gm `calc 0.1 0.2` prints 0.30000000000000004
/gmstack:gm review the changes since main
/gmstack:gm can we release?
/gmstack:gm how far along are we?
```

## Compact Node test output

For a verbose standalone test run, prefix the original command with the installed helper. For example, from the gmstack root:

```sh
node skills/verify/scripts/test-output.mjs -- node --test tests/*.test.mjs
```

The helper runs the argument list once without a shell. It writes combined stdout and stderr to a private temporary log, then prints the exit status, log path and signal as JSON on stderr. Keep the log for review. The OS may eventually clear temporary files.

On success it omits ordinary Node spec pass lines and flat TAP passes with timing metadata. Totals, warnings, skips and TODOs stay visible. Unrecognized formats, invalid UTF-8, logs over 8 MiB and failures pass through in full. The helper returns the child exit code, 128 plus the signal number on termination, 127 for a missing executable or 126 for other launch failures. Use the original runner for interactive checks, live output, required verification entry points and journaled runs.

## Develop

```bash
npm run validate
npm test
```

`validate` checks the manifest, skill frontmatter, every relative link, that `gm` lists every playbook and principle, checklist item IDs, the hook config, that every bundled playbook has numbered steps, and the eval suites' shape. `npm test` runs the playbook and pilot CLI tests. CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs both on Node 20, 22, and 24, plus a syntax check of the hook scripts.

```bash
node scripts/eval-routing.mjs --fixture /path/to/a/gmstack-managed/project
```

Routing eval: runs each prompt in [evals/routing.json](evals/routing.json) through headless Claude Code with read-only tools and checks which skill and playbook it chose. English and Chinese cases cover both implicit routing and requests naming `plan` alongside implementation. The grader checks the first successfully selected skill or playbook after routing, in request order. For extensions, use a standalone `node <path>/check-playbooks.mjs --show <name>` command. The grader checks its output and rejects ambiguous shell commands. Failed routing attempts cannot earn credit or qualify as a direct answer. Compare the Chinese diagnosis and fix cases with `--only zh-diagnosis,zh-fix`. Some cases add project playbooks from [evals/overlays/](evals/overlays/), including one with a broken anchor.

```bash
node scripts/eval-flow.mjs --fixture /path/to/a/gmstack-managed/git/repo
```

Use `--only plan-chat-detail,plan-then-build` to exercise planning. The first case checks for both JSON examples, a source path, a verification command and no writes. The second checks that a foreground plan invocation and saved plan precede the first observed TypeScript test or source edit. These markers cannot establish semantic quality. The [Plan study](evals/plan-study.md) pairs model runs and checks the answers for compatibility, uncertain dependencies and replanning.

Flow eval: runs whole tasks from [evals/flow.json](evals/flow.json) on a throwaway copy of the fixture, with edits allowed, and checks one marker per playbook step (tdd invoked, verify run, a reviewer subagent spawned, CHECKLIST.md changed, no source file touched, and so on). Every playbook has at least one case; `init` starts from an empty repo, and the handoff cases plant uncommitted work or a saved note. The handoff-resume case also requires a TypeScript implementation change under `src/`, numeric JSON and fixed-precision string output, successful verification and review on the same files. Feature, bug-fix and refactor cases also check that a successful verify run, CLI evidence and an independent APPROVE verdict cover the final worktree. The tinycalc fixture uses foreground calls. Feature checks exercise `--json` with integer operands. The bug-fix check observes `1.50` before the fix and `-1.50` on the final worktree for `--precision 2 -1.5`. The refactor check requires verification on both snapshots and compares exit status, stdout and stderr for ordinary output, precision formatting and invalid input. The eval reports missing or unrecognized evidence as a failed step. It prints each case's completion rate. Slow: several minutes and real tokens per case. The agent's Bash runs inside Claude Code's sandbox ([scripts/eval-sandbox.mjs](scripts/eval-sandbox.mjs)): it can write only to the throwaway copy, a temp dir, and a per-eval npm cache, reach only the npm registry, and never retry outside the sandbox; `sudo`, `brew`, global installs, and `git push` are denied outright. The run fails at startup if the sandbox can't start. macOS needs nothing extra; Linux needs `bubblewrap` and `socat`. Both evals take `--unsandboxed` to turn it off (native Windows has no sandbox).

```bash
node scripts/probe-sandbox.mjs
```

Sandbox probe: one short headless run with the flow eval's exact permissions that tries to write outside the working copy (Write tool and Bash), reach a non-allowlisted host, reach the npm registry, and write inside the copy, then checks the filesystem for what actually happened. Run it after changing [scripts/eval-sandbox.mjs](scripts/eval-sandbox.mjs).

### Focused Codex evaluation

The [real-project suite](evals/real/README.md) compares native Codex and gmstack on historical changes, partial repairs and read-only impact analysis. The [results](docs/evals/2026-12-26-real-impact.md) separate fixes, regression checks, test portability and file discovery.

The [resilience suite](evals/resilience/README.md) checks local recovery, single-consumer regressions, and continuity across fresh sessions. [Study results](docs/evals/2026-12-26-resilience.md) distinguish working code, reproducible evidence and checkpoint continuity.

The [0.20 complex engineering evaluation](evals/complex/README.md) compares native Codex with automatic skill routing. It checks concurrency, migration, handoff, refactoring and review outcomes. It also tests whether submitted regression suites catch independent faults on a reference implementation. See the [paired results and limits](docs/evals/2026-12-26-complex.md). Run the offline controls before spending quota on live comparisons.

The [three-arm experiment](docs/evals/2026-12-18-grid.md) compares native Codex, automatic routing and explicit skill requests on 12 tasks from this repository. All three groups passed every hidden implementation check. The shorter chat proposal format reduced output tokens by 58.8% across six paired runs on two design tasks. See the [per-run data](docs/evals/2026-12-18-grid.json) and [reproduction guide](evals/grid/README.md) for the scoring rules and limits.

The [engineering suite](evals/engineering.md) covers eight skills using repository slices and isolated Codex sessions. The [baseline and paired results](docs/evals/2026-12-17-engineering.md) separate task outcomes, evidence collection and output size. Live trials consume quota. Hidden mutation checks currently require macOS and Node 24.


The [cleanup experiment](evals/cleanup.md) compares the base model, global instructions, the pinned deslop skill and a local revision on the same Git fixtures. It grades file contents, unrelated work, HEAD and index independently of the model's report. Run it separately from the Claude Code suites above. See the [v0.10.0 baseline and first comparison](docs/evals/2026-12-17.md).

The flow report distinguishes loading TDD from observing a red/green cycle. The diagnostic recognizes a foreground TypeScript test edit, a failed test command with assertion output, an implementation edit under src and the same command reporting a positive pass count. It cannot prove which assertion changed, and shell edits or unrecognized runners may leave the cycle unobserved. It does not change the step denominator. Review's no-fix step checks every path reported by Git and fails if that evidence is unavailable.

For previously captured one-command-per-file Codex routing sessions, run `node scripts/replay-routing.mjs <session-directory>`. The directory must still contain each case's original folder, request (.prompt) and event stream (.jsonl). This regrades stored decisions without invoking a model.

Design and roadmap: [docs/DESIGN.md](docs/DESIGN.md).

Split out from [gm-skills](https://github.com/ZeroZ-lab/gm-skills), where it started as `checklist-project-init`.
