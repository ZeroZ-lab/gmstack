# Using gmstack in a project

## Automatic routing

A SessionStart hook tells Claude to use `gm` for multi-file changes, bug reports, reviews, refactors, investigations, prototypes, and pause/resume, so you can describe the task without naming a skill. In a repo with `CHECKLIST.md`, it also notes that the repo is managed by gmstack, and it lists any project playbooks (below) with their `when` lines.

A design-only request goes directly to `plan` and stops with the proposal. If the user asks for both design and implementation, `gm` selects the delivery playbook even when the request names `plan`. For a lookup with one authoritative source, read it and cite the field or line. A request to diagnose a failure without edits goes to investigation. A request to fix the same failure goes to bug-fix and requires a reproduction. A diff, commit, branch or PR review starts with `gm` even when the user names `review`. A standalone review ends with findings.

The [execution rules](../skills/gm/SKILL.md#execution) cover all playbooks. On hosts without Claude Code's task or skill tools, track numbered steps in the session and read the named skill files directly. Independent review still requires a fresh reviewer. The bundled live evaluation runners use Claude Code.

The hook is on by default. Choose the scope where you want to disable it.

| Scope | How |
|---|---|
| One session | `GMSTACK_ROUTING=off claude` |
| One project | `mkdir -p .gmstack && echo off > .gmstack/routing` at the repo root |
| All projects | `mkdir -p ~/.config/gmstack && echo off > ~/.config/gmstack/routing` |

Session hints follow the same precedence as [project playbooks](../skills/gm/references/project-playbooks.md). The project standalone wins over a user standalone of the same name. Extensions from both scopes still apply. With custom workflows and no Node executable, the hook prints a reminder to inspect them. Keep project workflow files and directories free of links.

### Avoid rereading the same instructions

Use native Skill and Read tools when available. Keep a complete visible workflow and its shared rules for the current task. If `--start` supplied `Delivery checks`, use that copy. After `--show` or a truncated response, load any missing rules. Follow project requirements for explicit invocations.

For a shell host without native tools, set `gm` to the installed gm skill directory. For an unambiguous feature, run the resolver alone first. Check its exit status and output before investigating.

~~~sh
node "$gm/scripts/check-playbooks.mjs" --start feature
~~~

When planning and test guidance is needed, combine it with the first bounded read. For later reads, or if the guidance is already available, use `source.mjs` directly. Adapt the paths and ranges to the project.

~~~sh
node "$gm/scripts/feature-context.mjs" src/entry.mjs:1-25
node "$gm/scripts/source.mjs" src/parser.mjs:1-20
~~~

To check for changes on later calls, request IDs up front with `check-playbooks.mjs --context-ids --start feature` or `feature-context.mjs --context-ids src/entry.mjs:1-25`. Each instruction block ends with `Context #` and a 32-character ID. On a later call, prepend `--seen-context ID` for each complete block still visible. Use the IDs from earlier calls without hash signs.

~~~sh
node "$gm/scripts/check-playbooks.mjs" --seen-context "$delivery" --start bug-fix
node "$gm/scripts/feature-context.mjs" --seen-context "$plan" --seen-context "$tdd" --seen-context "$examples" src/parser.mjs:1-20
~~~

Workflow resolution still checks extensions. An unchanged block gets a seen marker. When requesting source, the feature helper omits matching guides entirely and returns changed or missing guides in full. If all match, the output and exit status match `source.mjs`. Source range IDs use the separate `--ids` and `--seen ID` options. No session state is saved. Omit all seen IDs after a handoff, reset or loss of context. Use normal discovery for custom workflows and local delivery.

## Planning

[Plan](../skills/plan/SKILL.md) chooses the depth of a proposal independently of the project's checklist tier. Check L3 first. Changing a shared schema can require a full plan even when it touches one file.

| Depth | When to use it | Output |
|---|---|---|
| L1 | Clear local edit with no material unknowns | Identify the change and the check |
| L2 | Other changes inside one module | Data, signatures, ordered tasks and acceptance checks |
| L3 | Cross-module or multi-agent implementation, shared contracts, high risk or an explicit request for detail | Criteria mapped to tasks, dependencies, ownership, approvals and checks |

Chat-only requests keep the plan and any proposed architecture decision record (ADR) inline. Ask for a detailed plan to get the full structure in chat. For long tasks, include the exact paths of any plan and ADR in the checkpoint scope before starting it.

If a missing fact could change the design, propose the smallest check that could settle it before dependent work. State what to do if it fails or remains inconclusive. A planning-only request stops at the proposal. Group work by observable behavior, pairing each change with its checks. Detail the next milestone and keep later outcomes and dependencies visible. When evidence changes, revise affected steps and recheck their results. See [worked examples](../skills/plan/references/examples.md).

Plan a distinguishing test for new behavior and reproduce the original failure for a bug fix. For a refactor, compare public behavior against the original baseline. For migrations, specify the rollout order, compatibility tests, rollback conditions and how to handle data already written by the new version. In a detailed plan, link each task to a criterion and a verification command. Name missing dependencies and the environment needed to run any blocked checks.

### Following a change across modules

Use the [impact guide](../skills/plan/references/impact.md) when the consumer list is uncertain. At a Git root, point the helper at the shared code and identifiers that cross its boundary. To trace gmstack's own local-output policy, run

```sh
node skills/gm/scripts/impact.mjs -s isLocalOutput,candidateId skills/gm/scripts/local-output.mjs
```

The helper reads JS, TS, Python and Go sources without loading project modules. It lists possible importers, direct dependencies and literal matches. Follow each lead to the actual behavior before deciding which files need edits. A match can be a comment. Runtime registration, aliases and generated calls can be absent.

A `.go` starting file enables Go package tracing. Supply the applicable `go.mod` files in archive inventories. Go arrows point to directories and test-only changes stop at the test. Search for identifiers to find uses within a package. Confirm the active build tags, workspace and dependency versions independently.

Use `--callers-only` to omit direct dependency hints and `-t` for a literal such as a field operation. Exit 1 signals omitted paths or skipped files. Exit 2 signals invalid input or unavailable data. Outside Git, provide a NUL-separated inventory of relative paths, for example

```sh
rg --files -0 skills scripts tests | node skills/gm/scripts/impact.mjs --files0 skills/gm/scripts/local-output.mjs
```

Add `--json` to read [structured results](../skills/plan/references/impact.md#structured-results) without splitting terminal labels. A partial scan still returns candidates. Check `complete`, `skippedPaths` and `omitted` before drawing conclusions.

## Project files

gmstack creates directories under `.gmstack/` as needed. Share `routing` and `playbooks/` with the team. Commit `plans/` when required. Ignore `tasks/`, `trail/` and `reports/` individually so configuration stays visible. Local checkpoints and feature journals (`tasks/flow/<id>/`) can be lost when cleaning ignored files. Keep CHECKLIST.md at the root and product and architecture documents in docs/.

Existing projects can resume plans in `docs/plans/` and handoffs in `.gm/trail/`. Project playbooks in `.gm/playbooks/` still load unless a new file has the same name. Active legacy checkpoints and existing feature journals continue in place. Existing verify scripts can keep writing to `reports/`. No automatic migration is needed.

## Long tasks

For changes across modules, agents or sessions, gm follows [checkpoints](../skills/gm/references/checkpoints.md). The agent records the goal, constraints, non-goals, scope and ordered acceptance checks before delivery edits. Records are local to one Git worktree. No additional service is required.

SessionStart shows a short reminder after startup, resume, clear or compact when routing is enabled. On any host, run `node <plugin>/skills/gm/scripts/task.mjs check` to inspect the active task, changed scope, next action and missing evidence. A zero exit from this inspection can still have pending work. The agent checkpoints at stage boundaries. It must still run the project's verification and obtain independent review.

`check` lists changed paths and explains each pending criterion in `pendingReasons`. Rechecking a producer makes dependent checks pending even when source files stay identical. Real file changes still invalidate evidence for the whole snapshot. Dependencies are declared in the plan. The tool does not infer the module graph.

When an exit code alone cannot prove success, declare a distinctive literal `expect` on the step. For example, `{"id":"replay","acceptance":"Replay and tests passed","expect":"REPLAY_ACCEPTED"}` requires a zero exit and that marker in the combined log. The checker must emit it only after validating all required results on the current snapshot. The CLI matches text and cannot interpret arbitrary report formats. Existing steps keep their exit-code behavior.

For confirmed user changes outside scope, follow [external edits on resume](../skills/gm/references/checkpoints.md#external-edits-on-resume). `reconcile ID REV` records the reviewed fingerprint, exact paths and reason. It never edits those files, expands the plan or authorizes release. All prior checks must be rerun. The caller must verify ownership. The command cannot authenticate a reason. Preserve the journal and keep a compatible reader for new records. Older clients reject steps with `expect` and may report reconciled paths as drift.

## Delivery and follow-up

Use the resolved workflow once. The [default loop](../skills/gm/SKILL.md#default-loop) applies only when no workflow matches. A workflow can impose stricter permissions. Permission to commit does not authorize a push.

- The [init workflow](../skills/gm/playbooks/init.md) sets the order. Apply the [init evidence criteria](../skills/init/SKILL.md#step-4--verify-and-deliver) within that sequence. Keep the isolated controls and the clean project run separate. Cite a current scan only if it covers staged files and the actual candidate.
- In the [standalone review workflow](../skills/gm/playbooks/review.md), step 2 only pins scope. Gather evidence and identify gaps before starting one round at step 5. Include any required specialists in that round. Apply requested fixes as separate delivery work after the verdict. During delivery send the verified snapshot directly to [review](../skills/review/SKILL.md). Follow the [after-review rules](../skills/gm/references/delivery.md#after-review) if it changes.

Feature, bug-fix and refactor use [shared delivery](../skills/gm/references/delivery.md#shared-delivery). Keep needed baselines and pilot evidence. Check the diff and use manual cleanup only where needed. Run full verification on the final snapshot. Reuse a previous run only if the [conditions](../skills/gm/references/delivery.md#reusing-the-cleanup-run) still hold. Keep independent review on the same snapshot.

For multi-package projects with generated entries, [workspace verification](../skills/verify/references/workspaces.md) supports targeted feedback and an explicit full delivery run. Use `workspace.mjs discover` to compare Git-visible entries with the existing package map or preview a first draft. Review the inferred Node and [Go module dependencies](../skills/verify/references/workspaces.md#go-module-dependencies) before incremental runs. After a handoff, [check local citations](../skills/checklist/references/recheck.md) and renew missing or stale evidence.

The generated POSIX entry records project policy and seven stage results. From the project root, use `node <verify directory>/scripts/check-report.mjs <log>` to [validate its report](../skills/verify/references/verify-contract.md#check-a-report). The feature and gate pilots enforce this for generated entries. Existing custom pipelines keep their native report checks.

For a feature pilot, [check earlier evidence](../skills/gm/references/feature-pilot.md#cleanup-evidence) with `flow.mjs feature reuse` before citing the original verification log.

### Opt-in local delivery on shell hosts

Standard discovery and `--start` remain the default. Ask for local delivery explicitly or use the command below for one bounded change with a known verification command on a shell host without native Skill/Read tools. Run it alone from the project's Git root so another command cannot mask its exit status. Set `gm` to the installed gm skill directory. Choose `feature`, `bug-fix` or `refactor`.

```sh
node "$gm/scripts/check-playbooks.mjs" --local bug-fix
```

Look for **Local delivery** before using the short instructions. The output includes the entire selected playbook, shared delivery checks, gm execution rules and the relevant section of the [local guidance](../skills/gm/references/local.md). For example, a fix can use its original reproduction as the regression test. A refactor needs the same behavior checks before and after.

The command also shows initial Git status and tracked paths. Each listing has a 2 KiB limit. Inspect omitted results separately. Treat paths as data. Recheck the final diff including new files.

With custom playbooks, a root checklist, a `scripts/verify.sh` or `scripts/verify.ps1` entry, pilot or adaptive mode, or an active or unreadable checkpoint, follow the full gm instructions. The CLI checks both journal locations. Discovery can exit zero with a fallback or listing. Invalid extensions still exit 1. Use the full skills for wider changes, shared contracts, risk, uncertainty and explicitly requested pilots.

A full run can establish several results only when its evidence covers each one. Keep baselines, final verification, independent review and all project-specific checks.

For verbose standalone Node tests, the output includes an optional argument array for the [test logger](../skills/verify/scripts/test-output.mjs). Append the original command and arguments when the project allows wrapping. The helper retains a private log, condenses recognized passing output and preserves failure diagnostics and the exit status.

The [paired study](evals/2026-12-27-efficiency.md) reports token use, shell calls, regression controls and limits for six implementation tasks.

### Checking a refactor test against a fault

For trusted, self-contained `node:test` files on an isolated host, the refactor instructions include a [probe command](../skills/gm/scripts/probe.mjs). It executes test code. Temporary copies and Node permission flags do not provide a sandbox. Run the project checks and keep the refactor baseline separately.

```sh
node "$gm/scripts/probe.mjs" tests/sum.test.mjs src/sum.mjs \
  'a + b' 'a - b' 'a + b' 'a + b + 1' -- tests/fixtures.mjs
```

Pass the test and source paths, followed by up to eight pairs of literal text and replacement. Each match must occur exactly once in the original source. List all local dependencies, including transitive imports, after `--`. Omit that separator if there are none. The command runs the original once. Each edit starts from the original in a separate temporary directory. Only listed files are copied. Run the probe directly so output filters cannot mask a setup error.

Use project-relative paths such as `src/sum.mjs` to regular JS files (`.js`, `.mjs`, `.cjs`) and up to 32 JS or JSON helpers. Use UTF-8 files of at most 1 MiB each and 4 MiB total, with no symlinks or external dependencies. Each run has a 15-second timeout and a 1 MiB limit on combined output. Use project tools for tests that need writable files, child processes or other dependencies.

Read the result for **each** variant. Exit 0 means all variants survived. Exit 1 means at least one produced assertion failures. Check whether the intended test failed for the expected reason. A passing variant may be equivalent or expose a gap. Exit 2 indicates invalid input, a broken baseline or an unsupported run. A blocked variant keeps exit 2 while later variants still run. The helper requires a stable list of flat tests with no skips or cancellations. It blocks hook failures, stacks without a recognizable test runner frame and unexpected stderr, while allowing the Node 20 permission warning. It never supplies a release verdict.

### Feature implementation

For [bounded reads](#avoid-rereading-the-same-instructions), use `-s parse src/parser.js tests/parser.test.js` to search by symbol instead of line ranges. `feature-context.mjs` without source arguments prints the planning and test guidance with an example. It omits chat-only formatting and negative examples. Consult the linked originals when those matter.

Pass `--seen ID` to `source.mjs` for each still-visible range. Unchanged content retains file and line references. Changed content prints again. Check gaps after a nonzero exit or truncated output. The byte budget covers source blocks only. Inspect the fresh diff and verify separately.

Link each acceptance criterion to its test and real-entry results. Use existing project reports to avoid duplicate bookkeeping.

## Project playbooks

A project can change a bundled playbook or add its own in `.gmstack/playbooks/` (or, for one user across every repo, `~/.config/gmstack/playbooks/`). A change is anchored on a quoted run of the bundled step's own words:

```markdown
---
extends: feature
when: the change adds or changes a command-line flag
---

- **After** "Update docs the feature changes": Add the flag's entry to `docs/flags.md`.
```

On hosts without native Skill/Read tools, a clear bundled match can start with `node skills/gm/scripts/check-playbooks.mjs --start feature` (substitute the bundled name). It validates project and user workflows first. With no custom files it reads only the selected bundled workflow and appends the shared delivery rules for feature, bug-fix and refactor. With any custom workflow it lists the choices so a matching standalone workflow can take precedence. Unknown bundled names exit 2. Invalid extensions exit 1 without printing a workflow during discovery. Report the errors and resolve the selected workflow explicitly with `--show <name>`. Errors known to affect only other workflows appear as notes. Unknown targets, unreadable rules and errors in any extension targeting the selected workflow block resolution. A release needs successful gate resolution and completion of all applicable steps, including on the non-pilot path.

For native Skill/Read hosts or uncertain matches, run the script without arguments for discovery. Read the shared delivery rules separately when the selected workflow requires them and they are absent. After a listing, select the workflow and run the script with `--show <name>` to read every applicable change. When a gmstack upgrade rewords a step and an anchor no longer matches, the script fails and `gm` reports it instead of guessing. Format: [skills/gm/references/project-playbooks.md](../skills/gm/references/project-playbooks.md). Run the check in CI to catch a broken anchor on upgrade.

Principles (in `skills/gm/references/principles.md`): 12 optional considerations — smallest change, data shape first, prove it works, fix root causes, and more.

## Adaptive compatibility option

Leave `GMSTACK_ADAPTIVE` unset for ordinary work. Existing setups with `GMSTACK_ADAPTIVE=1` keep the [adaptive reminder](../skills/gm/references/adaptive.md) on `--start` for feature, bug-fix and refactor when there are no custom workflows, root CHECKLIST.md or active pilot. Every step, full verification and independent review still apply.

This option makes `--local` fall back to the full workflow. [Local delivery](#opt-in-local-delivery-on-shell-hosts) requires an explicit user request on a supported shell host.

## Feature and release-gate pilots

Set `GMSTACK_PILOT=1` in the session running gmstack to opt into the feature and gate checks. You can also run either checker directly from a project. The switch guides the agent through the playbooks. A required CI check is a separate project configuration.

- The [feature playbook](../skills/gm/playbooks/feature.md) records acceptance criteria, actual command outcomes and a candidate-bound review. Use its final check before calling the feature complete.
- The [gate playbook](../skills/gm/playbooks/gate.md) takes evidence supplied by the project's trusted host or CI. The release command returns 0 for releasable, 1 for a blocked release and 2 for a checker or input error. Missing trusted evidence keeps the pilot gate closed. The existing `count.mjs` command continues to report checklist counts with its original exit codes.

By default, both pilots use the same [candidate ID](../skills/gm/scripts/candidate.mjs). Run `node <plugin>/skills/gm/scripts/candidate.mjs` at the Git worktree root to inspect it. It includes the branch (or detached HEAD), commit, index, working files and non-ignored new files. Untracked `.gmstack/tasks/`, `.gmstack/trail/`, `.gmstack/reports/`, legacy `reports/` and `.gm/trail/` are reserved for evidence; tracked files there remain included. Use the same checkout state when comparing evidence. Submodules, nested repositories and unresolved merges need a separate check and currently block these pilots. Projects using external inputs, ignored source files or dependencies reached through symlinks must verify those inputs separately in their trusted build.

For opt-in reuse across Git checkouts, supply a verification profile describing the project's command and external conditions. The portable ID binds the delivered content, modes, OS, architecture, Node version and that profile. Identical staged, committed and detached content can share run evidence. Feature reviews stay bound to their task and commit; release reviews also need the trusted launcher's exact review context. See [portable feature evidence](../skills/gm/references/feature-pilot.md#portable-feature-evidence) and the [gate pilot](../skills/gm/references/gate-pilot.md). Switching between macOS and Linux, or between Node versions, calls for fresh runs.

The [upgrade plan](plans/2026-12-01-gmstack-workflow-upgrade.md) describes the rollout and acceptance criteria.

## Engineering checklist v1.3

Use the [catalog](../skills/checklist/references/checklist-v1.3.md) to select checks. For example, `node skills/checklist/scripts/catalog.mjs S LIB I18N` prints the 92 IDs for a standard multilingual library. Use just the tier for an untagged project. Higher tiers include lower tiers. Any matching row tag qualifies, and the LLM and mobile sections pass their tags to every item.

Count and the release gate require one declaration each for `- Tier: S`, `- Tags: [LIB] [I18N]` (or `none`) and `- Checklist version: v1.3`, adjusted for the project. Every applicable ID must appear. Only the first six gates and additional gates marked Yes block on status. Keep all gates together with no blank lines. Invalid structure, missing checks and incomplete PASS or N/A evidence block release.

Complete v1.2 checklists remain readable. Follow the [upgrade and evidence rules](../skills/checklist/SKILL.md#file-format) before changing the version. Preserve project gates and recheck existing evidence.

## Count checklist rows

Run `node skills/checklist/scripts/count.mjs` to count rows in `./CHECKLIST.md`. Pass a file path to count a different checklist, or pass `-` to read Markdown from standard input.

```sh
generate-checklist | node skills/checklist/scripts/count.mjs -
```

Exit 0 means the checklist parsed successfully, even if a blocking gate is open. Exit 1 indicates checklist problems and exit 2 indicates unreadable input. Use the release workflow for the final decision.

## Compact Node test output

For a verbose standalone test run, prefix the original command with the installed helper. For example, from the gmstack root:

```sh
node skills/verify/scripts/test-output.mjs -- node --test tests/*.test.mjs
```

The helper runs the argument list once without a shell. It writes combined stdout and stderr to a private temporary log, then prints the exit status, log path and signal as JSON on stderr. Keep the log for review. The OS may eventually clear temporary files.

On success it omits ordinary Node spec pass lines and flat TAP passes with timing metadata. Totals, warnings, skips and TODOs stay visible. The helper checks the final counts before hiding any output, even for large logs. It rereads the private log if the retained output exceeds 64 KiB. The child runs once. Unrecognized formats, invalid UTF-8, conflicting results and failures pass through in full. The helper returns the child exit code, 128 plus the signal number on termination, 127 for a missing executable or 126 for other launch failures. Use the original runner for interactive checks, live output, required verification entry points and journaled runs.
