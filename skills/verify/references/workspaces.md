# Verify a workspace

Use this opt-in coordinator for a Git worktree with reviewed, generated POSIX entries in the root and each package. Existing custom pipelines can keep their own orchestration. Review protected changes before adopting this contract.

## Preview a workspace

Set `workspace` to the absolute path of [workspace.mjs](../scripts/workspace.mjs). Run at the Git root or pass `--root`.

~~~sh
node "$workspace" discover
~~~

`discover` reads Git-visible `scripts/verify.sh` entries, package metadata, Go import declarations in multi-module workspaces and any existing workspace map. It writes nothing and never launches package commands. Its JSON is a proposal for review.

| Field | What to review |
|---|---|
| `draft` | Only this object goes in `.gmstack/workspace.json` after review. It preserves existing package order and explicit dependencies. |
| `added` | Newly discovered directories with a verification policy declaration. Inspect the commands and remove fixtures or examples before adoption. |
| `dependencies` | Effective edges including local Node and Go references. Inferred edges stay out of the draft. Check `unresolved` and add missing relationships. |
| `unmapped` | Directories outside the draft with a Node, Python or Go manifest and no visible verification entry. Decide which need onboarding. |
| `custom` and `unsupported` | Scripts without a policy declaration and directory names outside the supported path format. Keep custom pipelines intact. |

Exit 1 identifies a missing package entry, a missing root entry or an ignored destination. Exit 2 identifies invalid input or an inspection error. A successful preview supplies no verification evidence. Check ignored directories, generated assets and dependencies that have no manifest separately. Run `discover` again when adding packages, then review the updated map with `plan`.

## Declare the packages

Keep `.gmstack/workspace.json` visible to Git and share it with CI. The root is implicit. Declare every package, including packages without dependencies.

~~~json
{
  "version": 1,
  "packages": [
    {"path": "packages/lib", "dependsOn": []},
    {"path": "services/api", "dependsOn": ["packages/lib"]},
    {"path": "apps/store", "dependsOn": ["services/api"]},
    {"path": "tools/docs", "dependsOn": []}
  ]
}
~~~

Use non-overlapping paths from the Git root, with simple directory names separated by `/`. Links, nested repositories, unknown dependencies and cycles require separate handling. Each `dependsOn` list names directly used packages. Include indirect integration boundaries such as schema generation and test fixtures in the graph. The coordinator adds edges from local Node package names used in dependencies, devDependencies, peerDependencies and optionalDependencies. It also resolves local aliases such as `"client": "workspace:@org/api@*"` and relative paths such as `workspace:../lib`, `file:../lib`, `link:../lib` and `portal:../lib` against the declared paths. An unresolved local reference expands incremental selection to all packages. Declare other aliases, runtime imports, Python dependencies and shared build inputs explicitly.

Keep `scripts/verify.sh`, project manifests and any CHECKLIST.md files visible to Git. Use UTF-8 for these files and the workspace map. Invalid Node metadata or verification entries stop the affected operation. Unreadable Go module declarations expand incremental checks to all packages. Review the [seven-stage contract](verify-contract.md) for each entry. Reserve `.gmstack/reports/` for untracked logs and records. Never ignore the entire `.gmstack/` directory. Keep the root entry independent of the coordinator to avoid recursion.

### Go module dependencies

For each declared package with a Git-visible `go.mod`, the coordinator matches `require` entries to local `replace` directories. It also reads the nearest visible `go.work` up to the Git root. Listed modules can use other listed modules by name, plus replacements declared by the workspace or one of its members. Relative paths start in the directory containing the directive.

For example, if `packages/api/go.mod` requires `example.test/lib` and contains `replace example.test/lib => ../lib`, an edit in `packages/lib` selects the library, API and their declared consumers. The root runs last. Review `discover` before applying the draft. Inferred dependencies do not overwrite `dependsOn`.

Members of the same `go.work` can import each other without a `require` directive. They can also import a locally replaced module required by another member. For example, if `host` requires `example.test/lib` and `go.work` replaces it with `./lib`, an import of `example.test/lib/num` in `api` links `api` to `lib`. An unversioned workspace replacement overrides member rules for that module. A replacement alone does not add a requirement or make its target a workspace member.

The coordinator checks Git-visible `.go` imports for these edges, including tests and platform-specific files. It skips separate modules, `vendor`, `testdata` and files or directories starting with a dot or underscore. A new untracked source counts unless Git ignores it. The coordinator skips source discovery when the module's requirements already cover every possible local provider.

When more than one module path matches an import, the coordinator checks which module contains the package. For example, `example.test/lib/inner/tool` can come from `inner/tool` in the `example.test/lib` module even when a separate `example.test/lib/inner` module exists. A directory with only Go tests also counts when checking for ambiguity. If no matching module or multiple modules contain the package, the preview reports `unresolved` and incremental checks include all packages.

The planner runs no Go commands and never opens replacement targets outside the declared packages. It does not evaluate build tags or select module versions. Possible version-specific targets may add extra checks. Declare generated or ignored imports, dependencies across separate workspaces and custom `GOWORK` behavior explicitly. Check the graph for cycles before running in parallel.

Unsupported local paths, ambiguous modules, unreadable import declarations and source limits expand incremental selection to all packages. The Go source budget is 10,000 files, 2 MiB per file and 64 MiB total. The Git list of Go paths is limited to 4 MiB. Check `unresolved` in the preview and review the dependency order before running checks concurrently.

### Local verification inputs

A lockfile or Go workspace can be intentionally ignored. At the root and every declared package, the coordinator checks common Go, Python and Node dependency files, `requirements*.txt`, `.gitleaks.toml` and `.gitleaksignore`. Ignored files in this set appear in `localInputs` as relative paths and one digest. Their contents stay local. Added, removed or edited files invalidate reuse. An incremental plan selects all packages when Git has no baseline for these inputs. Linked inputs are rejected. Keep `package.json`, `CHECKLIST.md` and the verification entries visible to Git.

For Go modules it also checks ignored `go.work` and `go.work.sum` files between the package and the Git root. Include other ignored files, nested configurations, environment variables and external tools in the verification profile. A local result cannot establish that another checkout uses identical settings.

## Choose a scope

~~~sh
node "$workspace" plan
node "$workspace" plan --since origin/main
node "$workspace" run --since origin/main
~~~

Planning reads configuration and Git state without running project checks. A run executes the selected scripts and needs a trusted checkout and toolchain. The supplied revision is the comparison point. Use a merge base when that matches the intended scope. Changes include committed, staged, unstaged and non-ignored new paths. A change to `packages/lib` selects the library, API and store in dependency order, followed by the root. Shared or unmapped changes, recognized dependency metadata and no visible changes select all packages. Hidden index paths stop incremental planning. On POSIX, executable changes count even when the local Git configuration ignores file modes. Every `--since` result stays incremental, even when every package ran.

## Run independent packages together

Runs are serial by default. For a graph with independent packages, choose a positive worker limit after checking the commands for shared ports, databases, generated files, caches and other mutable resources. Each command can also start its own workers.

~~~sh
node "$workspace" plan --jobs 4
node "$workspace" run --jobs 4 --profile "$profile"
node "$workspace" check --jobs 4 --profile "$profile"
node "$workspace" run --jobs 4 --profile "$profile" --reuse
~~~

With four workers, the library and docs checks can overlap. The API waits for the selected library check to finish and the store waits for the API. The coordinator collects failures and continues through the selected packages, then runs the root alone. Results stay in plan order. A failed prerequisite still fails the run even if its consumers pass. Use the default when the graph omits an ordering constraint or commands must run in isolation.

## Verify for delivery

Run the full command locally and in CI. Save stdout in a fresh file outside the candidate. Keep the actual exit code. Use Node 20 or newer and set `verify` to the installed verify skill directory.

~~~sh
workspace="$verify/scripts/workspace.mjs"
report=$(mktemp) || exit 1
node "$workspace" run >"$report" || exit $?
node "$verify/scripts/check-report.mjs" "$report"
~~~

The root runs last. Matching built-in scanners can defer the package scan to the shared root scan. Such a package prints `PENDING` and exits 3 on otherwise successful checks. A deferred package can never pass independently. Entries with custom shell configuration, a different scanner or a local override of a scan executable run separately. Older entries may write package-local logs. Keep those logs untracked and outside the delivery candidate. The coordinator validates every stage, script, policy, checklist tier, fresh log and final candidate. A failed package or failed root scan fails the run. Investigate the per-package `results` and logs. Fixes require a fresh run.

Declaring the workspace makes a **full run** mandatory for [check-report.mjs](../scripts/check-report.mjs), the [feature pilot](../../gm/references/feature-pilot.md) and the [release gate](../../gm/references/gate-pilot.md). Supply the exact stdout JSON and retain all referenced logs and records in the same worktree. A root-only table, an incremental run, a plan or a read-only check cannot satisfy delivery. Keep independent review, host identity checks and CI requirements in place. The coordinator limits each workspace JSON record to 16 MiB. Detailed command output stays in the separate package logs.

## Recheck or reuse

~~~sh
node "$workspace" run --profile "$profile"
node "$workspace" check --profile "$profile"
node "$workspace" run --profile "$profile" --reuse
~~~

Choose a nonempty, non-secret profile identifier covering the dependency installation, tool versions, environment, external inputs and CI conditions. Use the same profile as the pilot when configured. Change it whenever those conditions change. Use `--reuse` only when the [reuse conditions](../../gm/references/delivery.md#reusing-the-cleanup-run) hold. When uncertain, run without it.

- `check` reads the latest attempt without running commands. Repeat the original `--since`, `--jobs` and `--profile` options when present. Omitting `--jobs` is equivalent to `--jobs 1`.
- `run --reuse` requires an explicit profile. It returns `reused: true` on a match and executes the requested scope on a miss.
- `.gmstack/reports/workspace-latest.json` points to the latest attempt. A failed or interrupted attempt supersedes older successes. Preserve earlier records when investigating failures.
- Identity includes the worktree location, branch, HEAD, index, visible file contents, Node runtime, worker limit, selected graph and script hashes. Copied reports, later commits, changed commands, missing logs and changed log bytes invalidate the evidence. Ignored dependencies and external services require caller checks.

Within one snapshot, Go import analysis hashes original file bytes before decoding or normalizing line endings. The candidate check verifies the file type, device, inode, mode, size and modification and status-change times before using that digest. It reads changed regular files again. No source digest carries over to another snapshot. Both a successful run and a successful log recheck still compare independent snapshots.

Exit 0 means the requested operation succeeded. Exit 1 indicates failed checks or stale evidence. Exit 2 indicates configuration, input or execution setup errors. Local files cannot authenticate a result. Only trust reports produced and retained by a trusted runner.
