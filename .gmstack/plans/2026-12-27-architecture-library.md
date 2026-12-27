# Project-aware architecture rules

Keep existing generation, project policies, approvals and release checks. Preserve all uncommitted work at intake. No framework runtime packages, edits to user CI or auto-installation. Use read-only recommendations followed by a reviewed, reproducible brief.

## Decision

Separate declarative templates from project bindings. Use named architecture groups for multiple contexts, conventions as leads and explicit examples as behavior evidence. Compile into the existing forbid, facade and check policies. Support a separate JSON library for team rules with no executable template code. Keep commands in reviewed project input. A rule cannot infer aggregate correctness or a design pattern from a name. A missing or ambiguous role stays visible. A collision or contradictory grant must fail before emitting a writable preview. Existing blueprints keep their files unchanged.

| ID | Depends on | Scope and acceptance | Check |
|---|---|---|---|
| catalog | none | skills/init/references/library.json, scripts and CLI. Expose stable IDs, rationale, required facts, positive and negative examples. Reject executable or shadowing extensions. | node --test tests/architecture-library.test.mjs |
| choose | catalog | Select from explicit pre-creation facts or a read-only real package layout. Explain the source of matches and report ambiguity. No activation from a guessed name. | node --test tests/architecture-library.test.mjs |
| compile | choose | Compile scoped policies to all four existing stacks, combine with manual policies and honor stricter existing rules. Test conflicts, drift, real findings and clean recovery. | node --test tests/architecture-library.test.mjs tests/blueprint*.test.mjs |
| real | compile | evals/architecture and docs/evals. Pin real projects. Compare initial cases, legal alternatives, individual violations and recovery. Check intended failure signals and tie observations to exact cases. | node evals/architecture/check.mjs plus live replay in disposable roots |
| integrate | compile | Wire to init and planning, document the review boundary. Preserve published evaluation and CLI compatibility. | npm run validate, npm test, offline npm pack, old checks and CLI examples |

Preflight target projects include Cosmic Python allocation and Wild Workouts trainer, with real JavaScript, TypeScript and additional project pattern checks. Use fixed revisions and only selected public checks. Compare positive and negative controls under one runtime per case. Record setup errors separately. Run architecture graph tests and behavior tests independently of upstream network services. Record exact limitations.

Roll out by previewing the catalog version and bindings, then checking both directions of each rule in a disposable copy. Adopt approved changes through existing project procedures. Roll back the versioned brief, optional catalog and generated outputs together. No changes to existing journal or evidence schemas.

## Verification refinements

Use the [six pinned cases](../../evals/architecture/cases.mjs) for layout-only and project-informed selection. Use the [controlled matrix](../../evals/architecture/matrix.mjs) to exercise every graph template in each stack. For Click and Chalk use [full pipeline controls](../../evals/architecture/pipeline.mjs) to isolate an architecture failure while ordinary checks pass. A side-effect-only import also failed XO, so the full Chalk probe uses a named re-export. Keep both findings in the [study](../../docs/evals/2026-12-27-architecture.md).

## Repeated suggestions

A group's optional `roots` preserves the source-relative location used for discovery. Keep the project root separate from named contexts when a layout changes or a recommendation has no matched roles. Multiple candidates stay unresolved until an explicit decision or new evidence settles them. Check empty and partial groups, same-name additions, disappearing directories, profile priority and invalid paths in both CLI modes. Existing input without this field remains valid. The field guides discovery only. Runtime checks use the reviewed bindings.
