# Pre-scaffold project checks

The team supplies project intent, tier and stack or a real package root. The generator maps that brief to native checks in a disposable preview. A default is a proposal, never approval to modify a repo. No runtime dependencies for gmstack, business templates, automated installation, project CI changes or release.

| ID | Depends on | Scope and observable outcome | Check |
|---|---|---|---|
| brief | none | skills/init/scripts/blueprint.mjs and helpers. JSON on stdin, JSON preview on stdout, optional --root inspection and --out fresh tree. Deterministic for a new project. Reject unsupported, ambiguous or unsafe inputs without executing scripts, installing dependencies or overwriting files. Reuse render-verify and existing command arrays. | node --test tests/blueprint.test.mjs tests/render-verify.test.mjs |
| policy | brief | Emit rules from kind and role paths or explicit prohibitions. Use dependency-cruiser for JS/TS, Import Linter for Python and go list for Go. Verify existing arch checks stay active. Detect missing endpoints and observe legitimate and forbidden imports in separate trees. | node --test tests/blueprint-architecture.test.mjs tests/verify-report.test.mjs |
| real | policy | evals/blueprint, docs/evals. Freeze upstream revision, input choices, probes and expected signals. Start with original source. Test a legal change, a forbidden one and clean recovery. Record command exits separately from failure causes. Keep any unrelated failures and report limits. | node evals/blueprint/check.mjs on saved evidence and live replay in a disposable lab |
| integration | brief, policy | Wire the pre-scaffold decision into init and the verification contract. Keep existing public CLI, step numbering, entry markers, reporting and approvals. | npm run validate, npm test, shell syntax, pack and real CLI |

Use a single package per invocation. Propose defaults only for uncreated layouts. Require explicit intent where the same stack admits different policies. Unknown packages, conflicting manifests and ambiguous source roots require clarification or a narrower root. Existing verification and CI stay in place. No CLI operation applies protected changes. The preview is discarded on rejection. Projects adopt only the reviewed files and keep the previous entry for rollback.

Input contains tier, stack, kind, source, roles or explicit forbidden edges and command overrides when needed. Each command is an argument vector, with explicit null only for no build. Output contains inferred facts, review notes, tools, rules, command arrays and generated files. Keep data separate from execution. Native graphs cover statically reachable dependencies under the selected build configuration. Inspect dynamic calls, generated code and other configurations separately.

## Additional project rules

The user clarified that project-maintained architecture, domain and design pattern rules should be executable. Within the policy and real tasks, allow named forbidden dependencies, façade-only access to a private module, and additive custom commands. Keep diagnostics tied to rule IDs and separate successful examples from intentional regressions. A private module can access itself. An intermediate helper outside its allowed façade cannot import it. Test role mappings, direct and indirect imports, legal façade paths and a failing behavior change with the generated runner. Do not impose DDD on every project or interpret a green graph as proof of semantic correctness.
