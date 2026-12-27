# Generate checks from a project brief

Use this before scaffolding or when bringing one existing package under management. Set `init` to the installed `skills/init` directory. The generator runs on Node.js. The generated pipeline needs only POSIX shell and the selected project tools.

Use the [architecture rule library](rule-library.md) to choose, combine and explain rules from planned responsibilities or an existing layout. `--catalog` lists the templates. `--suggest` returns evidence, missing decisions and a proposed brief without writing files. Review the brief before generating checks.

## Start from intent

With only a request and a stack, [design the rules and project checks](design.md) using `--design`. The regular brief below also works for known commands and boundaries. Keep the two inputs separate.

Derive the brief from the request, agreed architecture decisions, stack and host constraints. Ask only about unresolved choices with material impact. Distinguish requirements, facts and proposals. Show the proposed dependency directions, tools, expected failures and outstanding decisions before adoption. Prefer existing project checks. Never derive approval from directory names.

For a proposed TypeScript service, a model can translate “business rules stay independent of HTTP and persistence” into this preview before a project directory exists.

~~~sh
node "$init/scripts/blueprint.mjs" <<'JSON'
{
  "tier": "S",
  "stack": "typescript",
  "kind": "service",
  "source": "src",
  "roles": { "core": "domain", "entry": "http", "adapters": "persistence" },
  "tooling": { "manager": "pnpm", "scripts": ["lint", "build", "test"] }
}
JSON
~~~

The proposed graph forbids `domain` from reaching `http` or `persistence`, including via another module. The model chooses how to structure code inside that boundary. Change the roles or use `custom` when this direction does not fit. The preview contains facts, rules, project commands, tool requirements, CI handoff, file contents, conflicts and review notes. It runs no project scripts and installs nothing.

## Inputs

| Field | Meaning |
|---|---|
| `tier` | M, S or C, selected with the project. All blueprints include an architecture stage. |
| `kind` | `library` and `cli` keep core independent of the public entry. `service` also excludes adapters from core. `custom` starts without inferred rules. |
| `stack` | `javascript`, `typescript`, `python` or `go`. Required before creation. With `--root` select a stack explicitly for mixed packages. |
| `source` | JS/TS source directory, default `src`. For Python use the import package directory, e.g. `src/shop` with `__init__.py`. Go uses the module root `.`. |
| `roles` | Optional source-relative `core` and `entry`, plus `adapters` for a service. Name actual files or directories in JS/TS. Use slash-separated Python modules without `.py`. Go `.` means the root package alone. |
| `forbid` | With `kind: custom`, an array of `{"from":"…","to":"…"}` pairs. For durable diagnostics prefer named policies. |
| `policies` | Add named rules to any profile. A custom profile needs a pair, a policy or a bound library rule. |
| `architecture` | Named scopes with project module roles, behavior checks and optional template IDs. Use `--library team.json` to include a team's aliases and templates. |
| `layout` | Only for `--suggest` before creation. Supply planned source-relative files or directories. |
| `tooling` | Planned tools for a new project. With `--root` the generator inspects local manifests instead. |
| `commands` | Override individual format, lint, typecheck, build, test or secret-scan stages using reviewed argument arrays. Use `null` only for no build. Add rules to `arch` through `policies`. |
| `ci` | Optional `{"host":"github","setup":["sh","scripts/ci-setup.sh"]}`. Supply an approved setup command for the project's runtimes and locked dependencies. Otherwise the output just describes the command and log paths for an existing CI job. |

Use relative paths with letters, digits, underscores, dashes and dots. Each segment starts with an ASCII letter, digit or underscore. Python modules need valid identifiers. Use a single package root and keep the root CI job responsible for all packages and cross-package checks in a monorepo.

## Domain and design rules

Translate each agreed invariant to the narrowest enforceable check. Record a stable `id`, the decision in `why` and the responsible team in `owner`. A domain name or a pattern label alone does not define a check.

~~~json
{
  "stack": "go", "kind": "custom", "tier": "S",
  "policies": [
    { "id": "stock-api", "type": "facade", "via": "inventory/api", "internal": "inventory/model", "owner": "inventory", "why": "Use the public reservation API." },
    { "id": "no-order-dependency", "type": "forbid", "from": "inventory/model", "to": "orders" },
    { "id": "reserve-atomically", "type": "check", "command": ["go", "test", "-count=1", "./contracts"] }
  ]
}
~~~

- `forbid` blocks both direct and transitive dependencies from one scope to another.
- `facade` restricts direct imports of `internal` to `via` and code inside `internal`. A caller may depend on the public API. A helper that bypasses it violates the rule. Scope is the analyzed source tree. This does not constrain what an API returns or re-exports.
- `check` adds an executable project check. Use a native lint rule, architecture test or contract test. For a factory, check the requested subtype and callback. For an aggregate, check an invalid transition and its side effects. Generate the check in the project language from approved examples. Keep it project-owned and reviewable. The generator invokes it during `arch`, never while reading the brief. A failing command cannot be cleared by a later success.

For each custom check, author a legal example and a counterexample in isolated copies. Require an actual assertion or rule ID, verify the original error propagates, restore the candidate and rerun. Also exercise an alternative legal implementation. Missing tools, unrelated build failures and empty test selection do not prove enforcement. Keep questions about domain ownership or the suitability of a pattern with the reviewer.

Checks should call the underlying tool or project test directly. The preview rejects common self-invocations. Generated verification, architecture and setup scripts also guard against re-entry at the same package root. Review indirect script chains and commands that reset their environment.

## Tool selection

- **JS/TS**. Use package scripts where present, including `format:check`, `lint`, `typecheck`, `build`, `test` and `arch`. Planned `tooling` accepts `manager` (npm, pnpm, yarn or bun), `scripts` (the names above), `format` (prettier or editorconfig), `lint` (eslint or xo), `typecheck` (tsc or JS declaration checks with tsd) and `test` (node, vitest or jest). Configure the selected tools and `tsconfig.json` for TS. Install dependency-cruiser and its parser requirements in the project's approved environment. Rules check resolved imports, missing modules and forbidden paths. Type-only edges depend on the selected compiler and analyzer options.
- **Python**. The defaults use Ruff in check mode, mypy, pytest, a build with the prepared environment and Import Linter. Planned `tooling` accepts `typecheck` (mypy or pyright) and `test` (pytest or unittest). Allow for the build backend and its dependencies. Use a compatible Import Linter with protected modules support for façade rules. Verify the local package is analyzed, especially when its name is installed elsewhere.
- **Go**. Use gofmt, vet, compilation, build and tests. The architecture script checks the package graph from `go list` with awk. Missing endpoints and incomplete graphs fail. Only the current module, selected platform and build tags are covered.

The default secret scanner is gitleaks. Inspect project-specific setup, script chains, tool versions, coverage and stage behavior. The tool list is a starting inventory. It cannot discover every transitive prerequisite or guarantee that a custom command checks anything. Use separate profiles for other runtimes, dynamic loading and generated sources when needed.

## Preview, adopt and maintain

~~~sh
node "$init/scripts/blueprint.mjs" --root "$package" < existing.json
node "$init/scripts/blueprint.mjs" --out "$new_preview" < brief.json
node "$init/scripts/blueprint.mjs" --check "$package" < brief.json
~~~

`--root` inspects package.json, pyproject.toml or go.mod, relevant files and conventional layouts. It also recognizes Python projects with setup.py, src/setup.py or metadata in setup.cfg. It loads no application modules and never runs setup.py. Confirm the build command for legacy packaging. Provide explicit roles when no unique directory fits. Keep stricter checks, tool configuration and approved exceptions intact.

`--out` writes only to a fresh directory with an existing parent, outside the inspected package. Review every command and conflict before applying anything. Do not pass credentials in the brief. Obtain required approval for dependency, verification and CI changes. Integrate missing checks with existing jobs. The optional GitHub workflow runs the supplied preparation command on an Ubuntu runner, then `sh scripts/verify.sh` and uploads verification logs. Verify the setup, action pins and log privacy before enabling it.

Keep the approved brief under version control. Run `--check` against files adopted verbatim. It compares expected contents and reports changed or missing paths without executing commands, writing files or deleting unrelated paths. Exit 0 means a match, 1 means drift and 2 means invalid input or an I/O error. Review retired paths separately. For manually merged files verify behavior with the same positive and negative controls. Recheck the [verification report](../../verify/references/verify-contract.md#check-a-report) and actual coverage after each change. Record the owner, reason, evidence and rollback for exceptions.
