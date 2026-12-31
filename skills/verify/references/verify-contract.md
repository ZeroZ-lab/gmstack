# Verify entry-point contract

Local runs and CI share one entry point. `init` creates it and `verify` checks and runs it.

## Location

Name the entry in AGENTS.md. Prefer `scripts/verify.sh` (add `scripts/verify.ps1` for Windows), then a Makefile/justfile `verify` target, then a package.json `verify` script.

## Steps

Record every step in order, continuing after failures. Avoid global `set -e`.

`format` → `lint` → `typecheck` → `build` → `test` → `arch` → `secret-scan`

- Check formatting without rewriting.
- Run the real build with its own config even after typecheck. For projects with no build step, print `SKIPPED (no build)`.
- Run lint at every tier. Require `arch` for S/C and for any project that enables it. Missing required tools FAIL. Only a tier M project without a required architecture check may report `arch` as `SKIPPED (not enabled)`.

## Output

Write full step output and the summary to a fresh log under `.gmstack/reports/`. Git-ignore the directory. Keep it and its parent free of symlinks. The POSIX template creates private logs and refuses existing log paths. It uses `verify-<UTC timestamp>-<pid>.log`. Print a final `Step | Result | Exit | Time` table with every step, then `Log: <path>`. Consumers should read that path directly. Use PASS or FAIL with exit code and elapsed time, or `SKIPPED | - | -`. Exit nonzero on any FAIL, zero otherwise.

For shared evidence prefer a readable CI run or retained artifact tied to the tested revision. Follow [Recheck](../../checklist/SKILL.md#recheck) when another checkout lacks the log.

## Generate a POSIX entry point

If the project has a brief but no command list, first [generate the project checks](../../init/references/blueprint.md). The preview includes the architecture rules, shell entry and optional CI workflow. Run the project's executable rules and negative controls before treating the resulting report as evidence.

For a new entry point, map each approved check to its project command. Keep the project's existing entry point on adoption. The [renderer](../../init/scripts/render-verify.mjs) fills the seven command slots in [verify.sh](verify.sh). It reads JSON from stdin, writes a standalone script to stdout and runs no project commands. Set `init` to the plugin's `skills/init` directory. For example, a project with these package scripts can preview its pipeline with

~~~sh
node "$init/scripts/render-verify.mjs" <<'JSON'
{
  "tier": "S",
  "format": ["npm", "run", "format:check"],
  "lint": ["npm", "run", "lint"],
  "typecheck": ["npm", "run", "typecheck"],
  "build": ["npm", "run", "build"],
  "test": ["npm", "test"],
  "arch": ["npm", "run", "arch"],
  "secret-scan": ["gmstack_scan"]
}
JSON
~~~

The built-in `gmstack_scan` shell function runs Gitleaks over available Git history, staged changes and a private temporary copy of regular candidate files (tracked and non-ignored new files). Use a Gitleaks version supporting `detect`, `git --staged`, `dir` and `--gitleaks-ignore-path`. Nested entries locate the Git root and scan the whole worktree. Supply Git, `xargs -0` and GNU or BSD tar with `--null` and `--no-recursion`. Keep enough temporary space outside the checkout. The scanner streams a NUL-delimited file list through one archive and checks every selected path after extraction.

The directory scan runs from inside the copy so exclusions like `node_modules` in the temporary parent cannot hide all files. Relative `GITLEAKS_CONFIG` paths, the default `.gitleaks.toml` and `.gitleaksignore` refer to the original project root. Keep any relative rule includes available in the copy or use absolute includes. Project rules and exclusions still apply.

Keep local task, trail and report directories untracked. Symlinks and submodule contents need separate review. A source export without Git metadata can only establish file coverage. Upgrading the plugin leaves existing scripts intact. If an older entry passes `"$tmp/tree"` to `gitleaks dir`, compare it with a fresh preview and review the scanner change before applying it. For custom entries, check actual scope and supplement missing scans before claiming coverage. Never count a history-only result as proof about uncommitted files.

Supply a nonempty argument array per step. Use project scripts for compound commands. Pass `null` explicitly for no build or for a disabled tier M architecture check. A missing key, unknown step, invalid command shape or invalid tier returns exit 2 without a script. Keep secrets out of arguments and logs. Review commands before running them. Approval for protected files still applies.

Save the reviewed output as `scripts/verify.sh` only after successful generation and approval. Never redirect a preview into an existing entry point. Run `sh scripts/verify.sh` both locally and in CI. The generated script needs the project's tools and no gmstack installation.

## Check a report

Newly rendered entries declare `gmstack-verify/v1` on line two of `scripts/verify.sh`. The declaration records the tier and the approved build and architecture omissions. Keep it with the reviewed commands. The script writes the same declaration immediately before its final summary in both the log and the console.

From the project root, with `verify` pointing to the installed verify skill, run

~~~sh
node "$verify/scripts/check-report.mjs" "$log"
~~~

Use the path printed by `Log:`. The [checker](../scripts/check-report.mjs) reads the declaration and the report without running the project. With a root CHECKLIST.md, its single visible tier declaration must match the generated policy. This check does not require completed gates. Exit 0 confirms seven results in order with the expected skips and zero exits for every required stage. Exit 1 means failed, incomplete, inconsistent or ambiguous evidence, or a malformed or unsupported policy version. Exit 2 indicates an input error or no detected declaration. Keep the observed process exit as a separate requirement. Always check the rule coverage, including the negative control.

Use regular files for logs. The checker reads diagnostics in chunks, including long lines. It keeps the summary from the policy and table header onward, up to 64 KiB. Oversized reports, extra stage output after the summary and duplicate reports fail validation. The digest covers the original file bytes, including line endings.

The feature and gate pilots apply this check automatically for a generated regular file at `scripts/verify.sh`. The release gate also matches the checklist tier. Pass the full unmodified log to the trusted exporter. For feature runs preserve the final summary and `Log:` line on stdout. Keep wrapper diagnostics before the summary. A root .gmstack/workspace.json activates the [full workspace report](workspaces.md#verify-for-delivery). Keep its stdout JSON and all package records. The checker rejects individual tables and partial results for this scope.

Existing unmarked entries, custom locations and symlinks retain their own reporting contracts. Review native reports explicitly. To opt in, review a newly rendered preview and obtain approval before replacing an entry. Removing the declaration or weakening the command is a protected change. The checker cannot determine which rules a command actually applied or authenticate an untrusted log.

## Compare two runs

Use [compare-logs.mjs](../scripts/compare-logs.mjs) with two detailed logs from the same generated entry, such as a baseline captured before onboarding and a run on the updated package. Keep the logs printed by the entry. Console summaries and deferred package reports lack the required stage details.

~~~sh
node "$verify/scripts/compare-logs.mjs" "$before" "$after"
~~~

The JSON names new, changed, preexisting and resolved failures. A repeated failure counts as preexisting only when the recorded command header, nonzero exit and nonempty diagnostic output match. The comparison normalizes CRLF and LF, keeps distinct byte sequences separate and fingerprints each stage without retaining its output. Stage headers must be shorter than 64 KiB. Timing or path changes in diagnostics can move a failure to the changed list. Check any changed commands against the approved coverage. The v1 header joins arguments with spaces and cannot prove exact argument boundaries or reveal changes inside a wrapper. Inspect the source and original logs before attributing a failure.

Exit 0 means all required stages now pass without a tier reduction or newly skipped stage. Exit 1 means a failure remains or coverage decreased. Exit 2 means unusable evidence. The comparison never executes a command or prints its diagnostics. Keep native baseline checks for custom entries. A preexisting failure still blocks a passing verification result.

## Enforce project boundaries

Start with one approved dependency rule and the actual import paths. For example, if a project allows core modules to use a public storage interface but forbids a specific adapter, a flat ESLint config for static ES imports could include this entry in its architecture rules.

~~~js
{
  files: ["src/core/**/*.mjs"],
  rules: {
    "no-restricted-imports": ["error", {
      patterns: [{ group: ["**/storage/internal/**"], message: "Use the public storage interface" }]
    }]
  }
}
~~~

Run the project's configured checker on the affected paths. Probe both the public import and a forbidden internal import. Confirm the rule name and offending file in the failure log. Check aliases, re-exports and package boundaries where applicable. For transitive dependency rules or cycles, use a tool that resolves the project graph. Record unsupported cases for review. A green lint command with no applicable rule is insufficient.

## Default tools by stack

| Stack | Format / Lint | Types | Tests | Architecture |
|---|---|---|---|---|
| TypeScript | Prettier + ESLint (or Biome) | `tsc --noEmit` | Vitest / Playwright | dependency-cruiser |
| Python | Ruff | mypy / pyright | pytest | import-linter |
| Go | gofmt + golangci-lint | `go vet` | `go test` | golangci-lint depguard |
| Java/Kotlin | Spotless + Checkstyle/Detekt | compiler | JUnit | ArchUnit |
| Rust | rustfmt + clippy | `cargo check` | `cargo test` | module visibility + custom checks |

## CI

- Run the project secret scanner (default gitleaks) pre-commit and in CI. Block merge on verification failure. Remind the user to enable branch protection.
- GitHub Actions requires top-level `permissions: contents: read` and full commit SHAs for third-party Actions.
- Upload `.gmstack/reports/` as an artifact. Enable hidden files only for that directory if needed.
