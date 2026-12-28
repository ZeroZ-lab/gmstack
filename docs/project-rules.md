# From requirements to project checks

## Before the first feature

Use `/gmstack:gm` to start or onboard a project. [Init](../skills/init/SKILL.md) maps the project's architecture decisions to native tools, records them in AGENTS.md and connects local checks to CI. Existing projects keep their tools and stricter rules.

Start with a request and a stack. For example, “Build a Go service for booking. Customers can install the read side without any write handlers. Rejecting an invalid change must leave the original reservation intact.” The host model identifies those two promises, chooses the narrowest checks and writes a project test for the rejection. It can propose a public interface before any files exist. The user does not have to write JSON.

See [the runnable example](../README.md#before-the-first-feature) and [design mode](../skills/init/references/design.md). A decision links requirements to related module roles, behavior checks, a custom rule or a question for review.

This produces a transitive dependency check, a decision record and the verification pipeline. Removing or adding a directory cannot silently select another pattern. The CLI compiles the model's decisions and reports unaccounted requirements. It cannot tell whether the inventory captures the original request. Review the proposed boundaries and executable code before adoption. Use [test helpers](../skills/init/references/bindings.md) to adapt public calls independently of assertions. [Blinded project trials](evals/2026-12-27-blind.md) show where this worked and where the first proposals failed.

In design mode the built-in Go and Node test commands require a reported passing test. This is a minimum signal. Node can count a file with no explicit test cases. Generated Python checks require a local package. Project commands keep their own behavior. Confirm actual coverage and try a legal change and a violation in isolation before relying on a rule.

After reviewing the files in a disposable project, run `sh scripts/architecture.sh` or the full `sh scripts/verify.sh`. The architecture entry gives generated programs a separate channel on file descriptor 3 for assertion results, leaving standard output available to the project. Run the programs through that entry.

The [project generator](../skills/init/references/blueprint.md) turns a brief into a reviewable pipeline before the first source file exists. For a TypeScript service whose core must stay independent of HTTP and infrastructure, try this from the gmstack checkout.

~~~sh
node skills/init/scripts/blueprint.mjs <<'JSON'
{"tier":"S","stack":"typescript","kind":"service","roles":{"core":"domain","entry":"http","adapters":"infra"}}
JSON
~~~

Use `--root <package>` to inspect an existing package, `--out <fresh-directory>` to save a separate preview or `--check <directory>` to detect drift. The generator supports JavaScript, TypeScript, Python and Go. It does not install tools or modify the inspected project. The same entry point serves local checks and CI. For a complete list of commands use the [lower-level renderer](../skills/verify/references/verify-contract.md#generate-a-posix-entry-point).

Named policies can forbid a dependency, protect an internal module behind a public interface or run a project-owned test. See the [inventory example](../evals/blueprint/inventory.json) and [five-project evaluation](evals/2026-12-26-blueprint.md).

The [architecture rule library](../skills/init/references/rule-library.md) helps the model turn decisions about domains, patterns and dependency direction into project checks. Try a proposed Go layout before creating the repository.

~~~sh
node skills/init/scripts/blueprint.mjs --suggest <<'JSON'
{"tier":"S","stack":"go","layout":["domain/hour","app/query","app/command","adapters"]}
JSON
~~~

This proposes isolation of the domain, a layer boundary and a read path independent of commands. For an existing package, run `--suggest --root <package>`. Review the evidence and bind behavior goals to real tests. Pin the applicable IDs in the returned `brief` and use that as generator input. See the [six-project results](evals/2026-12-27-architecture.md).

Tell `/gmstack:gm` what you want. It routes the task to a playbook, runs it step by step, and backs every "done" with verifiable evidence tracked in the repo's `CHECKLIST.md` — command + exit code + log path, CI link, file:line, or PR number.

## Bring a design to an existing package

Give the host model the requirements and package root. It can [connect the design](../skills/init/references/adaptation.md) to the actual code, even when module names, public calls and project tools differ from the initial proposal. For example, if a queue exposes `size` where the design assumed `length`, change the helper that reads the count. Keep the test that clearing the queue must leave the count at zero.

~~~sh
node skills/init/scripts/blueprint.mjs --design --root "$package" --suggest < design.json
node skills/init/scripts/blueprint.mjs --design --root "$package" --bind binding.json --out "$fresh_preview" < design.json
~~~

The first command returns package facts, entry and runtime hints, proposed bindings and unresolved choices. The host model checks those against the public API, tests and CI, then supplies a separate binding for any changes. The second command writes a fresh preview outside the project. Omit `--bind` if the design already fits. Use `--check` in place of `--out` to compare adopted files.

Neither command runs project code. Inspect the helper and commands before running them. Compare the original checks, a legal alternative, an isolated violation and recovery. Keep pre-existing failures visible. The [four-project study](evals/2026-12-27-adapt.md) separates rule detections from complete pipeline results.

## When a requirement changes

Suppose a queue must now preserve `false`, `0` and empty text. Attaching that requirement to the existing object-order test leaves a gap. [Compare the proposed design](../skills/init/references/evolution.md) against the complete JSON preview saved at approval. Keep the original test and add a case that would catch a missing falsey value.

~~~sh
node skills/init/scripts/blueprint.mjs --design --root "$package" --bind binding.json \
  --evolve approved-plan.json --changed index.js --check "$package" < proposed.json
~~~

The read-only comparison shows affected requirements, checks to replay, retired files and local edits. After verification, add `--log "$log"` to trace failures in the detailed log to the responsible rules. Keep the actual verification exit and confirm the tested revision. See the [paired trials](evals/2026-12-27-evolution.md) for four changes missed by the old checks and caught by the new ones.

## Does a rule catch the intended error?

A queue test can execute an assertion and still miss a bad result. [Challenge the rules](../skills/verify/references/challenge.md) to see which ones accept a legal alternative, reject a specific fault and pass again after recovery. The host model chooses the meaningful source sites, examples and expected messages. The tool constructs direct and indirect dependency violations automatically.

~~~sh
node skills/verify/scripts/challenge.mjs --root "$package" --bind binding.json --cases probes.json < design.json
~~~

The default command reads inputs and reports planned trials, missing controls and duplicates. Add `--run` only for reviewed code in an isolated environment. Each trial runs in fresh copies. The result covers individual rules. Keep running the project's own verification and CI. See the [four-stack results](evals/2026-12-27-challenge.md).
