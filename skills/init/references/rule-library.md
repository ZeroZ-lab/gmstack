# Choose architecture rules for one project

Start with what must remain true as the project grows. Use the request, existing tests and architecture decisions to identify responsibilities and observable outcomes. The model can choose the implementation, suggest a different split or write a native project check. Keep the pipeline focused on agreed boundaries.

## Before creating files

When starting from requirements alone, use [design mode](design.md) to select by responsibility and generate project-specific tests. The layout workflow below can also be used once candidate paths are known.

Set `init` to the installed `skills/init` directory. Translate the project description into a short input yourself. For example, a Go service has separate read and write paths. A rejected booking must leave the aggregate unchanged.

~~~json
{
  "stack": "go",
  "tier": "S",
  "layout": ["domain/hour", "app/query", "app/command", "adapters"],
  "architecture": [{"name": "booking", "checks": {"atomicRejection": null}}]
}
~~~

Save this example as `intent.json` in a working directory. Inspect the catalog as needed and run the read-only suggestion step.

~~~sh
node "$init/scripts/blueprint.mjs" --catalog
node "$init/scripts/blueprint.mjs" --suggest < intent.json
~~~

The proposal matches `domain-isolation`, `layers` and `cqrs`. It also marks `aggregate-invariant` as unresolved and gives positive and negative examples. For this project, schedule an hour, attempt the forbidden transition and check both the error and the preserved state. A mutation that changes the state before returning the right error should fail.

Review `matches`, `evidence` and `unresolved`. Only `brief` is generator input. Remove inapplicable suggestions. Resolve competing paths from callers or the project decision. Keep the material tradeoffs with the owner. Bind each retained behavior goal to an approved argument array and implement the contract in the project. Here is one reviewed input for `brief.json`.

~~~json
{
  "stack": "go", "tier": "S", "kind": "custom",
  "architecture": [{
    "name": "booking", "owner": "scheduling",
    "modules": {"domain":"domain", "application":"app", "adapters":"adapters",
      "queries":"app/query", "commands":"app/command"},
    "checks": {"atomicRejection":["go", "test", "-count=1", "./domain/hour"]},
    "use": ["domain-isolation", "aggregate-invariant", "layers", "cqrs"]
  }]
}
~~~

~~~sh
node "$init/scripts/blueprint.mjs" < brief.json
node "$init/scripts/blueprint.mjs" --out "$fresh_preview" < brief.json
~~~

A preview can name a future test. Before adoption, verify that the command executes the intended assertions. Run an allowed change, a violation and the restored version through the same entry point. Check the failing rule ID and the final exit status. Keep tools, exceptions, ownership and manual review items in the project's architecture decisions.

## Existing packages

~~~sh
node "$init/scripts/blueprint.mjs" --suggest --root "$package" < /dev/null
node "$init/scripts/blueprint.mjs" --root "$package" < brief.json
~~~

You can supply already known decisions on stdin. Choose the project tier before compiling. Use `--root` for one package, or `layout` for planned source-relative paths. JS and TS accept filenames and directories, Python uses slash-separated module names without `.py`, and Go uses package directories. Go `.` designates just the root package. Inspection looks for a regular Go source file in that directory, excluding tests and names starting with a dot or underscore. Run the generated check to verify the actual package for the selected platform and build tags.

- A scope has a unique lowercase `name`, optional `owner`, `modules`, `checks`, `use` and `roots`. Bind each role within its own scope. For example, `contextApi` and `contextInternal` can describe a published API and a private package. A second context has its own paths. Multiple scopes can use the same template.
- Suggestions consider the source root and local roles under `contexts/<name>` or `modules/<name>`. Context IDs use lowercase and replace underscores with dashes. Explicit scope bindings take precedence over profile roles and layout hints. A folder called `ports` may implement inbound handlers. Its name cannot establish the direction.
- Suggested groups remember where to look in `roots`, even before a module matches. At most one group can use `["."]` for the source root. A local group such as `pay` can use `["contexts/pay"]`. A new directory with the same name cannot redirect a pinned group. If the context moves, review its paths and update the root together.
- When multiple context directories compete, the brief keeps their paths until evidence or an explicit binding settles the choice. Selecting only a behavior rule in `use` deliberately removes unrelated module requirements. Module bindings are always relative to the project source. Use the profile's `roles` to explicitly share a path.
- Before a layout exists, specify `"roots": ["."]` to reserve a custom group for the project root. When two modules compete inside one directory, keep any unfinished requirement in `use` before retrying. For example, list both `state` and `bounded-context` if the behavior test is ready but the private module is still undecided.
- If both `app` and `application` exist, discovery checks both for read paths, commands and handlers. For example, selecting only `cqrs` still reports competing `queries` and `app/query` paths. Bind the intended role to resolve the conflict.
- With a layout or package, suggestions for `library`, `cli` and `service` also pin the profile's `roles`. A `null` role remains pending in the root scope. Resolve it by binding the corresponding module or repeating `--suggest` with the returned `brief` and a new `layout` or `--root`. Other paths in that brief count as explicit decisions. Review them when the layout changes. Generation refuses unresolved `null` roles.
- The profile and a scoped rule can have different obligations. If both supply an explicit path for the same role, the profile keeps its path and the scoped rule uses its own. Check both in the preview.
- In a suggestion, a `null` check records a goal for which the model still needs to supply a contract. The generator refuses unresolved requested rules. Name a particular template in `use` to see missing roles. A catalog entry describes an example. It cannot establish project approval, runtime semantics or the coverage of a command.
- Omitting `use` selects all templates satisfied by the group's bindings. Suggestions pin the IDs in `brief`. To limit a group, list the desired IDs in `use` and rerun the suggestion. It keeps only those obligations and their inputs. A new catalog entry then requires a new decision. The regular generator only uses supplied groups. It never promotes directory hints into library rules on its own.

## Extend the library

The [catalog](library.json) lists IDs, families, prerequisites, rationale and examples. For `forbid` the two roles denote source and target. For `facade` they denote the permitted importer and protected module. For `check` the single role identifies a project command. See [enforcement and tool limits](blueprint.md#domain-and-design-rules).

Add a team JSON file alongside the project brief. This example allows invoices to use the public ledger contract while forbidding dependencies on storage.

~~~json
{
  "version": 1,
  "aliases": {"invoice":["receivables"], "privateLedger":["ledger/db"]},
  "rules": [{
    "id":"billing-ledger", "family":"team", "type":"forbid",
    "requires":["invoice","privateLedger"],
    "why":"Keep invoice decisions independent of the ledger store.",
    "allow":"Send a request through the ledger API.",
    "reject":"Import a ledger table from the invoice module."
  }]
}
~~~

Pass `--library team.json` when listing or suggesting team rules. Use the same file for preview and drift checks if the reviewed brief includes `architecture`. Omit the flag for a profile-only brief with no library groups.

For example, a `publicEntry` alias of `launcher` adds an entry candidate for libraries and CLIs on every supported stack. A TypeScript CLI with both `cli.ts` and `launcher.ts` needs a choice. A service uses the `delivery` role for its entry.

Aliases can extend existing roles without new rules. They are literal relative paths, never code or globs. Conflicting matches need a binding. Use a regular JSON file up to 1 MiB. IDs start with a lowercase letter and allow lowercase letters, digits and dashes. The combined `scope-template` ID has a 63-character limit. Role names start with a lowercase letter and use letters and digits. The loader rejects unknown fields, commands and duplicate template IDs. Treat free text as data. Review the brief's executable commands separately.

Keep project-specific decisions in the brief. Move a rule into a shared catalog when its meaning and counterexamples recur across projects. To add a behavior template, give its test a stable role. Each project supplies a command suited to its own stack. New semantics that cannot be expressed by the native graph belong in a project test, custom linter or explicit review.

## Composition and maintenance

Library rules compose with existing profiles and `policies`. The generator keeps the original diagnostic for an identical graph rule and records it as `enforcedBy` in `.gmstack/architecture.json`. Nested facades must leave a common permitted entry after exclusions. If no permitted entry remains, generation stops. A narrower prohibition stays active. This check covers the declared paths. Inspect existing tool configuration and cross-package dependencies separately.

Version the reviewed brief, any team catalog and adopted files together. Run `--check` with the same inputs to catch drift in the generated rules, rationale or commands. Review retired files and manual integrations separately. Roll back those decisions and outputs together. See [adoption and drift checks](blueprint.md#preview-adopt-and-maintain).
