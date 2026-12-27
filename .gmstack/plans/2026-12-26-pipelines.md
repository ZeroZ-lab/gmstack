# Generate project verification pipelines

The project owns dependency boundaries, tool selection and implementation. gmstack generates a shared local and CI check and records evidence. Keep existing verification, CI, tool configs and numbered extension anchors. No live rollout, new dependencies, plugin install, model benchmark changes or business rules.

| Task / criterion | Depends on | Change and acceptance | Check |
|---|---|---|---|
| pipeline / 1 | none | `skills/init/scripts/render-verify.mjs` reads reviewed JSON on stdin. Emit a standalone POSIX script using `skills/verify/references/verify.sh`. Reject malformed, unknown or missing commands before output. Require lint and S/C architecture. | `node --test tests/render-verify.test.mjs` and disposable project checks |
| pipeline / 2 | 1 | Run all checks in contract order. Preserve literal arguments, step exit codes, logs and overall failure. Missing tools fail. A forbidden edge must fail, and an allowed edge must pass. | Same tests and an actual language tool in a temporary project |
| workflow / 3 | none | Document project-owned policies in README, DESIGN, init, verify, checklist and gate. Make source tools optional, keep evidence and extension anchors. | `node --test tests/check-playbooks.test.mjs` and `npm run validate` |
| integration | 1–3 | Same command locally and in CI. Generated files require review before adoption. | Node 24 `npm test`, validate and `sh -n` on hooks and reference |

Input is a flat object with tier M, S or C and an argument vector for each named step. Explicit null means no build or tier M architecture disabled. Exit 2 indicates invalid input. No writes during generation. Existing projects keep their entry point. Roll back a proposed pipeline by discarding the preview. Apply protected changes only with project approval. Keep the generator independent of project languages so native tools can handle import resolution and package rules.
