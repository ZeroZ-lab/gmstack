# Challenge a generated rule

Use [challenge.mjs](../scripts/challenge.mjs) to test whether a particular check distinguishes a real mistake from a valid implementation. The host model prepares the [design](../../init/references/design.md), any [binding](../../init/references/adaptation.md) and the examples. The user can describe the promise in ordinary language.

## Plan first

Set `verify` to the installed skills/verify directory. Start with the same design, package root, binding and optional `--library team.json` used during design review. Supply one package per invocation. With only a proposed design, omit the package and binding.

~~~sh
node "$verify/scripts/challenge.mjs" < design.json
node "$verify/scripts/challenge.mjs" --root "$package" --bind binding.json --cases probes.json < design.json
~~~

These commands read data only. The report lists the actual diagnostic IDs, associated decisions and requirements, generated programs or graph endpoints, duplicate checks and planned trials. Multiple decisions using one `enforcedBy` diagnostic share a single trial. An exact duplicate has a separate diagnostic for the same generated program bytes, command arguments or directed boundary of the same type. Review the overlap before deciding how to preserve coverage. Do not delete tests automatically.

Every dependency rule gets a baseline, a legal alternative, a direct violation, an indirect violation and recovery. For a prohibition the alternative reverses the dependency. If Go's `internal` visibility prevents the reverse import, both endpoints use a neutral package. For a facade the caller uses the public module and the public module can import its internals. The forbidden examples bypass that access path. Each trial uses a small synthetic package with the selected endpoints and the native renderer for that rule alone. A language restriction that prevents the control leaves the trial blocked. Verify the actual project graph, combined rules, custom configuration and CI separately.

## Add behavior probes

Read the program and its public helper. Identify the implementation file actually loaded at runtime. For a compiled package, rebuild it, inspect the output and include its runtime modules. Keep the source revision, build inputs and artifact identity with the results. The tool never installs dependencies or runs a package build.

For example, a JavaScript library exports `twice` from src/api.mjs using `export const twice = n => n * 2;`. The generated test with ID `amount` calls `expect(twice(7) === 14, 'must double')`. Use this probes.json.

~~~json
{
  "version": 1,
  "files": ["src/api.mjs"],
  "probes": [
    {
      "rule": "amount",
      "file": "src/api.mjs",
      "match": "n * 2",
      "allow": "n + n",
      "operator": "increment",
      "expect": "must double"
    }
  ]
}
~~~

- Use a regular cases file up to 1 MiB. Each probe targets the compiled program ID shown by the plan. Include the full dependency set in `files` as distinct, package-relative UTF-8 files. Supply only reviewed JS/TS runtime sources and package.json, Python .py files including package initializers, or Go implementation files, go.mod and go.sum. Standard libraries and tools must be available in the environment. Keep each file within 1 MiB and the total within 16 MiB. No symlinks inside the package, recursive copies or node_modules.
- Select one nonempty literal `match` in a listed implementation file. It must occur exactly once. Use a distinct `allow` replacement that preserves the promised behavior. Pick another valid algorithm or expression independently of the assertion.
- For an expression, choose `negate`, `increment` or `decrement` as `operator`. These invert a boolean or shift a number by one. For a domain-specific fault, give a literal `replace` string instead of `operator`. An empty replacement deletes the selected fragment in the temporary copy. Ensure it remains valid code. Source matching is textual. Check that the selected site is executable and that the faulty result violates the requirement.
- `expect` is the exact single-line message of the **first** assertion that should fail. Supply separate probes for distinct faults or promises. Keep the original tests and helper unchanged. A command-only check needs an independent native trial. Manual questions remain open.

## Execute in isolation

**Only use `--run` with reviewed code and trusted tools in a disposable, offline environment without credentials.** The child processes have the permissions of that environment. Temporary copies provide no security sandbox. Review application imports, test code, helper, variants, manifests and PATH first. The tool runs the selected program or native graph analyzer only. It does not dispatch the project's format, test, arch, setup or other command entries.

~~~sh
node "$verify/scripts/challenge.mjs" --run --root "$package" --bind binding.json --cases probes.json < design.json
~~~

Omit `--bind` when the design fits. A graph-only design can run with `--run` and no other flags. Use a POSIX host with a writable temporary directory outside the package. Provide Node, Python as `python` or Go as required. Graph checks use dependency-cruiser (`depcruise`), Import Linter (`lint-imports`) or Go and awk. The timeout is 30 seconds per stage. Override it with `--timeout` in milliseconds from 100 to 120000. Combined child output and assertion events are limited to 1 MiB per stage.

Each program runs on fresh copies of the original inputs, the legal replacement, the violation and the restored inputs. A failed baseline stops that trial. In the temporary copy the generated runner records the actual assertion callbacks and normal return on file descriptor 5. The test body and API helper stay intact. The original completion guard uses descriptor 3. Compare `assertions.completed`, the counts and the first failure with the exit and diagnostic. A process that exits before the check returns cannot earn a detection. Changed or missing input files invalidate the stage.

## Interpret the report

| Outcome | Follow-up |
|---|---|
| `planned` | Review the site and test before execution. |
| `detected` | The controls passed and each targeted violation produced the expected rejection. Keep the site, tested revision and result. |
| `survived` | A fault passed. Check for an equivalent change, unused path, stale build, tautology or uncovered outcome. |
| `empty` | The runner observed no assertions on the original. Check discovery and control flow. |
| `rejected-alternative` | A legal candidate failed an assertion or boundary. Reconfirm its legality and look for reliance on implementation details. |
| `wrong-assertion` | Another assertion failed first. Isolate the defect or correct the expected message with evidence. |
| `blocked` | Check the individual stage, tooling, imports, timeout, input stability or recovery. An execution failure cannot demonstrate detection. |

Exit 0 means a valid plan, or an explicit run with all trials detected and no duplicate, manual or unprobed items. Exit 1 returns findings from a run. Exit 2 means invalid input or a tool-level error. A report contains fingerprints, signals and exit codes. Preserve output privately when diagnosing a failure. The tool omits raw child output. The fingerprints identify selected inputs and results, without authenticating their origin.

A passing challenge covers the selected examples only. Run the [project verifier](verify-contract.md) on the actual implementation and check the [adopted files](../../init/references/evolution.md) independently. Keep required reviews and approvals.
