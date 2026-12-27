# Connect a design to an existing package

Use this when a package exists and the user has requirements or an approved [design](design.md). The host model reads the package and supplies the binding. The user does not need to translate file paths, calls or JSON. With a layout and no requirements, use the existing [suggestion workflow](rule-library.md).

## Inspect

Keep the original design. If starting from a request, write the behavior tests first and put public API calls in a [test helper](bindings.md). Separate proposed names from the promised behavior. Select one package root per run. Set `init` to the installed skills/init directory.

~~~sh
node "$init/scripts/blueprint.mjs" --design --root "$package" --suggest < design.json
~~~

This reads manifests and directory entries. It emits project facts, runtime hints, entry information, a proposed `bindings` object, `unresolved` choices and review notes. When paths resolve it also includes commands, tools and conflicts. It never loads application code, runs package scripts, installs dependencies or writes files. A successful suggestion can still have unresolved choices. Even with none, API calls and tool versions need verification.

Read the relevant source, public exports, existing tests and CI as data. Confirm the real entry, return shape, error handling and setup order. For a compiled library, locate the shipped output and rebuild before checking it. Keep stronger project checks, script chains and all existing jobs. Treat a guessed source path, a package name or an import edge as a lead.

Use `projectFiles` to check the CI version matrix, formatters, lint hooks and native test runner. Match the project's supported versions before using a system default. For example, Go formatting can change between toolchains. In Python, inspect pre-commit, tox and CI even if pyproject.toml names only the type checker. Bind the project's actual read-only format, lint and test commands when defaults differ. Retain existing CI coverage separately. Do not execute a modifying hook to check formatting. Report any checks that could not be mapped.

## Bind

Start with the proposed `bindings` object. Keep only the following fields when needed. Save this JSON separately from the design. The CLI can render a preview without a binding file if the design already fits.

- `source` pins the package source directory, a Python package with __init__.py, the Go root `.` or a JS/TS source file for behavior checks. If a proposed root is absent, the CLI looks for one conventional directory or a literal Node entry. Pin a choice when multiple candidates exist.
- `modules` maps decision names to **existing** role names and source-relative paths. Custom forbid decisions use `from` and `to`, facades use `via` and `internal`. Check the direction on real callers. Exact existing paths take priority over hints. A missing unqualified library role can use a unique layout suggestion. Resolve ambiguous, missing or scoped paths explicitly. Pin any intentional merge of two distinct modules. Supply the same optional `--library team.json` throughout.
- `testApi` replaces the design's existing helper. Preserve every name and signature the test programs call. Translate only package imports, public calls, arguments and direct return values. Never manufacture missing data, recover an outcome from inputs, catch unexpected failures or implement application behavior. Leave test bodies, program commands, examples, coverage and manual work in the original design. If an inline test needs rewriting or no public API supplies the outcome, flag that obligation for design review and keep it unverified.
- `commands` can supply reviewed argument arrays for format, lint, typecheck, build, test or secret-scan where the project needs an explicit command. Keep the default if it already fits. Bindings cannot replace a command in the design, disable a step or replace a detected package script. Keep `arch` additive. Check an explicit test command's discovery and coverage independently.

In a helper only, `{{entry}}` expands to the Python import package, the Go module prefix or the JS import path relative to .gmstack/contracts. Use it only when the reported `entry` fits the public surface. For conditional exports, nonstandard paths and custom runtimes, inspect the real imports and use an explicit helper. The compiler cannot infer calling semantics.

For example, a proposed Python currency test calls `scale(value)` through project_api. The installed API has a different name. The two module roles also changed paths.

~~~json
{
  "source": "src/money",
  "modules": {"offline": {"domain": "amounts", "adapters": "storage"}},
  "testApi": "from {{entry}} import convert as scale"
}
~~~

## Preview and verify

~~~sh
node "$init/scripts/blueprint.mjs" --design --root "$package" --bind binding.json --out "$fresh_preview" < design.json
node "$init/scripts/blueprint.mjs" --design --root "$package" --bind binding.json --check "$adopted_tree" < design.json
~~~

Use a fresh directory outside the package. Use `--gofmt` consistently for Go rendering and drift checks with a trusted formatter. Review the command differences, any conflicts and the helper source. The generated .gmstack/bindings.json records the resolution, runtime hints and selected script digests. Keep the original design and the input binding separately. Compare with `--check` for files adopted verbatim. Keep the existing verification entry and CI. Merge approved checks through project procedures. Revert the binding and its generated files together.

For Node packages the record includes selected scripts such as `npm run test:unit` and their pre and post hooks. Review nested scripts, shell wrappers, workspace selection, tool configuration and custom runners separately. The inspector checks common direct invocations. It cannot prove a shell command is read-only or that a successful command ran the right tests.

Use check mode for formatters, including `python -m black --check` and `python -m ruff format --check`. A listing alone can exit zero with unresolved differences. For a directly selected Go format stage the adapter wraps `gofmt -l` or `gofmt -d` so reported differences also fail the stage. With other commands, verify both clean and unformatted samples and check that the files stay unchanged.

1. In isolation, run the existing checks on the unmodified revision. Keep each command, runtime, exit code and diagnostic. Resolve missing prerequisites separately.
2. In a disposable copy, run the approved preview. Compare test scope and failures with the baseline. A failure reproduced by the same command on the original source is pre-existing. A missing tool, incompatible runtime, import or build error blocks verification. A new failed assertion on the original code needs comparison with the user requirement and the helper.
3. Exercise a different legal implementation, an isolated violation and recovery. Rebuild stale artifacts. Require the expected assertion or dependency edge and rule ID. Check the complete pipeline and [verification report](../../verify/references/verify-contract.md#check-a-report) separately. Keep unrelated failures visible. Do not report a green pipeline from a successful architecture stage.

For later changes, [compare the full reviewed preview](evolution.md) with the proposed design and binding. Keep both generations available until the earlier promises have been checked against the changed code.
