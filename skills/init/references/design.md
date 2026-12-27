# Design checks before the first source file

Use the conversation and the stack. The host model does the analysis and writes the input. The user can describe their project in ordinary language. No second model, existing repository or source inspection is needed.

## From a request to a decision

- Identify observable promises, clients, change boundaries and failure consequences. Keep a short inventory in the project's language. Distinguish the request from proposed defaults. A library, an offline tool and a transaction service can use the same language with different obligations.
- Choose what needs enforcing. Use [the catalog](library.json) to match responsibilities, without guessing from directory names. Bind only relevant roles. Avoid a second copy of a rule. A small component can use behavior checks alone. Make a custom rule if a pattern would add unrelated constraints.
- Prefer a public example which can disprove a rule. Describe a different legal implementation and a single broken outcome. Let the implementer choose internal names, algorithms and techniques. Use manual review for a consequential choice that cannot be checked yet. A missing test is still a gap.
- Pick the native toolchain and pipeline for this project. Propose paths and public interfaces if none exist. Record assumptions, especially unconfirmed APIs, tools, versions and unresolved ownership. Compare alternatives only when the choice matters. Keep the reason for excluding a plausible extra constraint with the decision.

## Preview

Set `init` to the installed skills/init directory. Use the catalog and the opt-in design mode before creating the project.

~~~sh
node "$init/scripts/blueprint.mjs" --catalog
node "$init/scripts/blueprint.mjs" --design < design.json
node "$init/scripts/blueprint.mjs" --design --out "$fresh_preview" < design.json
node "$init/scripts/blueprint.mjs" --design --check "$adopted_tree" < design.json
~~~

Example for a planned JavaScript pricing component. Its private files may change. A fee must depend on the caller's policy.

~~~json
{
  "tier": "S", "stack": "javascript",
  "requirements": {
    "offline": "Rates work offline without the database or checkout code.",
    "policy": "A checkout can choose its own fee calculation."
  },
  "assumptions": ["Use ESM. A rate is a number in cents.", "Expose the pricing function from src/index.js."],
  "decisions": [
    {
      "name": "pricing", "covers": ["offline"], "why": "Reuse pricing without the checkout service.",
      "modules": {"domain": "rates", "application": "checkout", "adapters": "storage"}
    },
    {
      "name": "fees", "covers": ["policy"], "why": "Callers can substitute a different fee.",
      "checks": {"strategyInjection": {
        "allow": "A flat fee and a free policy give different totals.",
        "reject": "Ignore the caller's policy and apply the default.",
        "code": "import {price} from '../../src/index.js';\nfunction check(expect) {\n  expect(price(100, () => 12) === 112, 'flat fee');\n  expect(price(100, () => 0) === 100, 'free');\n}"
      }}
    }
  ]
}
~~~

## Input and generated files

- Input is one JSON object with `tier` (M prototype, S real users, C critical), `stack` (javascript, typescript, python, go), `requirements` (ID to text), `decisions` (array) and optional `assumptions` (string array). IDs and names start with a lowercase letter, then lowercase letters, digits or dashes, at most 63 characters. Optional `source` defaults to src for JS/TS and . for Go. Python requires the package directory, e.g. src/quotes.
- Every decision has a unique `name`, `covers` (one or more requirement IDs), `why`, optional `owner` and one of the three choices below. Multiple decisions can cover a need. The inventory must be accounted for. Check the inventory against the original request too.
- **Library**. Supply `modules` (role to planned source-relative path) and/or `checks` (role to check object). The compiler combines the templates whose `requires` are satisfied within that decision. Use `use` to pin a list of template IDs, removing unused roles. Go uses . for the root package. Python module paths use / without .py. Pass the same optional `--library team.json` for every run.
- **Custom**. Supply `custom` with `type` set to `forbid` (from and to), `facade` (via and internal), or `check` (check object fields directly inside custom). Include distinct `allow` and `reject` examples in all three. Forbid includes transitive imports. Facade controls direct importers inside the analyzed tree.
- **Manual**. Supply `manual` with a concrete outstanding question or review step. It stays visible in the trace and cannot satisfy an automated check. Use at least one enforceable rule for a design preview. If all obligations are undecided, report those gaps and defer generation.
- The optional [tooling, commands and ci](blueprint.md#inputs) have their usual meaning. Defaults select stack-native format, lint, typecheck, build, test, architecture and secret scanning. Use known project scripts only. Match the constraints of the target runtime. CI uses the same verification entry, with a GitHub preview only when the host and setup command are supplied.
- The result includes the planned pipeline, a file map and `.gmstack/design.json` tracing requirements to decisions, rules, examples, shared diagnostics and manual work. No shell command or project code runs during generation. Keep the input with adopted files. Check drift with the same design and library. Review retired files separately.

## Executable checks

Each check object includes distinct `allow` and `reject` strings and exactly one of `command` (reviewed argument array for an existing native test or linter) or `code` (a project-owned test program written by the model). For a new behavior, include the actual code so the preview is runnable once its public interface exists. A custom example is `{"type":"check","allow":"Round once.","reject":"Round twice.","code":"..."}`.

Use the public surface of the planned project. The generator supplies a small runner. Each program must make at least one `expect(boolean, "specific failure")` call. Include all needed imports.

| Stack | Code for a generated check |
|---|---|
| JavaScript, TypeScript | Write ESM JavaScript with `function check(expect)` or `async function check(expect)`. Node runs an .mjs file under .gmstack/contracts, two levels below the package root. Import a built artifact or use a runtime supporting the project's TS syntax. Await asynchronous work. |
| Python | Define `def check(expect):` using normal package imports. The source parent is on PYTHONPATH. |
| Go | Supply `package main`, imports and `func check(expect func(bool, string))`. The runner provides main. Import the planned module by path. |

Review all generated code, commands, setup and dependencies before execution or adoption. A program has the permissions of its runner. The completion guard detects accidental empty or interrupted generated checks. It cannot establish test quality, coverage or trust. Verify any separate command actually selects the intended test.

In disposable projects run the unmodified implementation, a different legal solution, a targeted violation and recovery. Confirm the exact diagnostic, pipeline exit and verification report. A compilation error, missing dependency, timeout or unrelated failing stage provides no evidence that a rule detected the fault. Record coverage, assumptions and remaining manual decisions.
