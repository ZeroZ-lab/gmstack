# Generated checks

Use the relevant section for generated rules or design work. Keep one record of requirements, rule IDs, old and new checks, results and open decisions. For manually integrated rules use native evidence.

## Init

For undecided or shared interfaces, use a [project test helper](bindings.md). For Go previews with a trusted Go toolchain, include `--gofmt` so generated checks meet the project's format gate.

Design mode checks for a local Python package before running generated Python programs. Default Go and Node test discovery needs a positive native test result. Check the actual coverage of any other runner or project command separately.

For an existing package with requirements, [bind the design to the project](adaptation.md). Use `--design --root <package> --suggest`, inspect the public API and CI, then supply any missing paths, project commands and helper calls via `--bind`. Keep the original assertions. Compare unmodified and adapted results before attributing failures.

Keep the approved design inputs and full JSON preview with their revision for [future changes](evolution.md). If a reviewed design already exists, compare against it before proposing new checks or retiring files.

Before relying on a new rule, [challenge it](../../verify/references/challenge.md). Check both legal and forbidden dependency paths. Preserve a real behavior counterexample and a valid alternative when the implementation is available.

Use `--suggest` for a planned layout or `--suggest --root` for an existing package. Resolve missing roles and pin applicable rules per context. Present assumptions, commands, owners, conflicts and the effect of each rule. Keep unsupported stacks on their native tools. Do not impose a pattern based on a language or directory name alone.

## Plan

When a project boundary changes, check the approved brief and existing rules. Use the [architecture rule library](rule-library.md) to propose a missing check. For a new project, [trace requirements to checks](design.md) before choosing a layout. Identify the allowed change and the counterexample that would distinguish it.

When taking a design into an existing package, [check its bindings](adaptation.md). Separate a public API or tooling mismatch from a change to the promised behavior. Plan the baseline, violation and recovery against the same project revision.

For a reviewed design, [compare the proposal](evolution.md) with `--evolve`. Keep unchanged IDs, trace changed paths on both sides and plan a discriminating test for each coverage gap. Resolve conflicting or retired obligations with the owner.

For generated checks, [plan a rule challenge](../../verify/references/challenge.md). Choose a plausible defect, its first expected failure and a different legal implementation. Flag duplicates and obligations without a control.

## TDD

For a [design change](evolution.md), keep previous checks runnable. Exercise an old promise and a case that distinguishes the new one. Confirm which assertion or edge failed and keep a legal alternative and recovery in the evidence.

For a generated program, [challenge its assertions](../../verify/references/challenge.md) with a focused change to a copy of the implementation. Inspect surviving faults for equivalent behavior, unused code or a missing assertion. Review a rejected legal alternative against the requirement.

## Verify

For an [evolving design](evolution.md), verify both generations against the same implementation in separate copies. Use `--evolve` with `--check` and `--log` to locate failures in a fresh detailed log for verbatim files. Keep the actual exit, report check, revision and manual reviews separate.

For evidence about the checks themselves, use [rule challenges](../../verify/references/challenge.md). Plan first. Run only reviewed probes in isolation. Keep each target diagnostic, control result and gap separate from the full verification result.

## Review

For a [design comparison](evolution.md), verify the reviewed baseline independently. Trace retired checks, shared diagnostics and manual work to their original promises. Inspect the actual assertions, helper and both runs even when the comparison reports no gaps.

For [rule challenges](../../verify/references/challenge.md), confirm that the alternative is legal, the fault changes the relevant behavior and the expected diagnostic actually fired. Verify the tested files and fingerprints. Review duplicate and unprobed obligations individually.
