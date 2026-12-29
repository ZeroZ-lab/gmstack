# Review a change to a project design

Use this for a feature, fix or refactor in a project with a reviewed [design](design.md). The host model maintains the inputs. The user can describe the change in ordinary language. Keep existing project checks and approval requirements in force.

## Save the baseline once

At approval, retain the input design, any [binding](adaptation.md) and team library, the tool versions and the **full JSON preview** alongside the project revision. Set `init` to the installed skills/init directory. Use a fresh destination for the preview record.

~~~sh
node "$init/scripts/blueprint.mjs" --design --root "$package" --bind binding.json \
  < design.json > approved-plan.json
~~~

The file contains code and command arguments. Keep secrets out of it. Use the same options as the approved preview. Omit `--bind` when unnecessary. Omit both `--root` and `--bind` for a pre-creation design. Supply the corresponding `--library` and trusted `--gofmt` options on each side when applicable.

Choose trusted locations for explicit paths. An ancestor of a supplied file or directory can be an alias. The comparison refuses a symlink at the preview, log or inspected root itself and rejects symlinks on generated paths inside the adopted tree. It compares adopted bytes exactly.

Existing full v1 previews work directly. A brief, input design, suggestion or .gmstack/design.json alone lacks executable details. Recover a missing preview in a separate copy of the **approved revision** with its own tool versions and inputs. Check it against the adopted files. If that is impossible, record the missing baseline and use the project's native evidence. Never generate the baseline from changed code to make a difference disappear.

## Plan and test the change

1. Read the request, approved requirements, actual callers and project decisions. Keep stable requirement and decision IDs. Change the text for a changed promise. Give new obligations new IDs. For a code-only change, start with the approved input unchanged.
2. Update a separate proposed design and binding. Use a manual decision for a genuine open question. A requirement without a decision, an invalid grant or a missing module blocks compilation. Preserve that diagnostic. Use `--suggest` with the stale mapping removed to find replacement paths and review each one.
3. Compare the proposal. Supply relevant package-relative paths with repeated `--changed` options, including both names for moves. The paths can come from the planned edits or the actual diff. Include new files.

~~~sh
node "$init/scripts/blueprint.mjs" --design --root "$package" --bind proposed-binding.json \
  --evolve approved-plan.json --changed src/pricing.js --changed src/rates/fee.js \
  --check "$package" < proposed.json
~~~

This command writes nothing. It never runs project code. The optional Go formatter processes generated source only. Omit `--check` to compare plans alone. Use a separate ordinary `--out` invocation to generate a fresh preview for review.

| Report field | How to use it |
|---|---|
| `requirements`, `decisions`, `affected` | Follow a changed ID through the prior and proposed rule, owner, covered requirements, diagnostic and program or boundary. Check the full previews for the actual code and examples. A rename appears as removal and addition. |
| `paths` | Compare direct endpoint, generated program, helper and known Node entry matches. Empty matches can still affect callers. Check indirect consumers separately. |
| `project`, `reductions` | Inspect source, tooling, selected scripts and hooks, command, runtime, helper and assumption changes. Escalate a lower tier, lost build or removed generated CI workflow for explicit approval. |
| `gaps`, `manual` | Supply tests or review evidence. Keep the owner and unresolved questions visible. |
| `conflicts` | Resolve incompatible old and new facade grants or prohibitions over the same source tree. Review changed roots and business conflicts separately. |
| `files`, `adoption` | Compare the union of generated paths. Pending files still match the baseline or are new. Retired files still match a previous output. Conflicts include user edits, deletions and occupied destinations. Inspect them before proposing a merge. |
| `previous`, `current`, `replay` | Keep the generated-file fingerprints and the full sets of diagnostic IDs for both runs. Multiple obligations can share one diagnostic. The fingerprints cover generated files only. |

`unchanged-checks` means an added or changed promise relies entirely on previous program bytes, command arguments or graph boundaries. Changing only the examples, coverage labels, program name or API helper cannot demonstrate the new behavior. A different program, command or endpoint still needs a counterexample. The comparison cannot establish semantic coverage.

Use [rule challenges](../../verify/references/challenge.md) on the proposed checks. Keep the exact fault that survived the former decision, the assertion or edge that catches it now and the result for a different legal implementation.

`manual-only` identifies a requirement without an automated rule. `lost-rule` identifies a missing link even when another rule still covers the same requirement. `replaced-check` flags a changed rule type or a generated program replaced by an external command. `removed-requirement` keeps a retired promise visible. Review intentional replacements and carry forward any still-valid tests. Preserve a failed check while resolving a conflict.

## Verify and review

Use reviewed, disposable copies of the same implementation with the previous and proposed files respectively. Verify the previous baseline on its own original revision first. Rebuild before testing compiled packages. For an incompatible public interface, retain the original result and test a separate reviewed helper against the unchanged assertions. Keep missing tools and unreachable interfaces explicit.

Run the project's [verification entry and report check](../../verify/references/verify-contract.md#check-a-report). Exercise a legal alternative, a violation of an unchanged promise, a case that distinguishes the new obligation and recovery. Keep each run's revision, inputs, exit, full log and coverage. For a verbatim candidate, use the fresh detailed log named by the entry. Give `log` an absolute path or run from the package root.

~~~sh
node "$init/scripts/blueprint.mjs" --design --root "$copy" --bind proposed-binding.json \
  --evolve approved-plan.json --check "$copy" --log "$log" < proposed.json
~~~

For the prior run, supply the approved design, binding, copy and its own log. Check that the generated fingerprint matches the approved baseline. A failure of a retained check on changed code is a regression candidate. Compare it with the original outcome. A new assertion should distinguish the newly requested behavior.

`evidence` lists the log digest, failed stages and matching diagnostics with one-based line numbers. Each match links to the rule, decision and covered requirements. `retained`, `changed` and `added` refer to the rule in the comparison. Only `assertion` and `dependency` identify targeted signals. Review the actual message or edge at that line. An `execution` failure, opaque `command` failure or `unattributedArch` needs separate diagnosis. Other failing stages remain failures.

Check `graphProblems` even when a dependency edge is present. An incomplete graph, missing package or unresolved import leaves coverage uncertain. Resolve the tool problem and rerun before relying on the result. For ambiguous output, inspect the original log and rerun with clear line breaks between commands.

Use trusted logs. Stage headers, policy markers and completion receipts help catch mismatches. They cannot authenticate a log, identify a source revision or distinguish two runs with the same markers and different code. Never grant verification from this comparison. For custom pipelines and manually merged files, use native reports and direct controls.

Exit 0 means no flagged gap, grant conflict, reduction, adoption discrepancy or supplied stage failure. The report can still contain proposed changes and manual work. Exit 1 returns a report with `needsAttention`. Exit 2 means invalid input, I/O error or unusable evidence. Use a regular full preview up to 32 MiB and a regular detailed log. The reader streams the entire log for its digest and retains only the architecture stage for attribution, up to 64 MiB after newline normalization. Finding line numbers still refer to the original file. The [detailed log limits](../../verify/references/verify-contract.md#check-a-report) apply to the summary and headers. For `--log`, the adopted files must match and any `--root` must be the same directory as `--check`.

Obtain the required approvals before changing checks or retiring files. Save a new full preview only after review. Keep prior inputs and results available for rollback. Revert input, binding, library and adopted files together.
