# Architecture rule selection and enforcement, 2026-12-27

Six pinned repositories produced the same architecture checks from a planned layout and from a read-only inspection with the same project decisions. All 20 original, legal and restored runs passed. The other 28 runs failed with the expected rule IDs. These are targeted tests of the generated `arch` stage.

[Cases and exact revisions](../../evals/architecture/cases.mjs) · [Recorded diagnostics](2026-12-27-architecture.json) · [Replay instructions](../../evals/architecture/README.md) · [Rule library](../../skills/init/references/rule-library.md)

| Project | Stack | Layout suggestions | Selected with project evidence | Pass | Rejected |
|---|---|---|---|---:|---:|
| [Cosmic Python](https://github.com/cosmicpython/code/tree/14c84797ffa77255d53cf1a02fe6aafda2b68aeb) | Python | Domain isolation, events, layers, delivery | Those four, event publication, unit of work, observer | 3 | 8 |
| [Wild Workouts trainer](https://github.com/ThreeDotsLabs/wild-workouts-go-ddd-example/tree/8ecfcdf05b1462c4757bd2dcac9086c78e9f7791/internal/trainer) | Go | Domain isolation, layers, CQRS | Those three, aggregate invariant, state | 3 | 6 |
| [Chalk](https://github.com/chalk/chalk/tree/5dbc1e2633f3874f43c144fa4919934bc934c495) | JavaScript | None | Public entry, facade, builder | 4 | 5 |
| [Ky](https://github.com/sindresorhus/ky/tree/f9a9f3889752d033f06335868fc44877fca04953) | TypeScript | Public entry | Public entry, facade, strategy | 4 | 5 |
| [Click](https://github.com/pallets/click/tree/934813e4d421071a1b3db3973c02fe2721359a6e) | Python | None | Facade, factory | 3 | 3 |
| [chi](https://github.com/go-chi/chi/tree/71307f9b7e4e9527638bc951c42b782cd1560331) | Go | None | Decorator | 3 | 1 |

The cases bind 21 rule instances from 16 distinct templates. We chose the module roles and test commands using the checked-out code. The generator matched templates by their required roles. The eight layout-only matches are suggestions. This experiment measures the behavior of that process on known examples. It does not measure model accuracy on unseen projects or represent upstream policies.

## What the probes found

- In Wild Workouts, returning the expected rejection while modifying availability still passed the existing error check. The added aggregate check caught the state change. The `ports` directory supplies delivery handlers, so the inferred roles did not classify it as an outbound interface.
- In Cosmic Python, changing an event quantity from 10 to 11 broke only the event check. Committing instead of rolling back leaked data into the SQLite tests. Dropping one registered observer broke the message bus contract. In a separate import probe an event reached a handler, which also reached infrastructure. Three rules diagnosed that one edit.
- Removing a caller-selected strategy in Ky returned a controlled fallback response. Ignoring a supplied class in Click broke the factory contract. Skipping the outer chi middleware changed the response. Forcing a color level in Chalk broke instance isolation. Each regression kept its dependency graph unchanged.

## Full pipelines and controlled coverage

[Full pipeline replay](../../evals/architecture/pipeline.mjs) compared the complete pre-creation and inspected files in fresh Click and Chalk clones. Both clean pipelines and both restored pipelines passed, including the independent report check. Inserting a re-export of the protected module caused only `arch` to fail. Both the pipeline and the report checker returned 1. Chalk has no build step and ran 32 upstream tests plus the two focused instance tests. Click recorded 627 passed, 22 skipped and one expected failure in its upstream suite. The study added no exclusions.

An earlier Chalk probe used an unassigned import. Its lint and test stages also rejected the import. The named re-export isolated the architecture rule without changing any project checks. The other four projects ran the focused architecture stage only. The [earlier full pipeline study](2026-12-26-blueprint.md) remains separate.

The [controlled matrix](../../evals/architecture/matrix.mjs) ran 14 graph templates on each of four stacks. All 56 direct violations and 56 violations through a helper triggered their expected IDs. Clean reverse dependencies, access through a facade and restored checks passed. A [separate executable test](../../tests/architecture-library.test.mjs) exercised duplicate delivery, removed deduplication and restored it. The eight templates covered only by controlled examples were `bounded-context`, `aggregate-root`, `repository`, `anti-corruption`, `ports-adapters`, `plugin-boundary`, `adapter` and `idempotent-consumer`.

## Limits and environment

The graph checks cover the modules, platform, imports and build settings visible to the native tool. A protected importer rule cannot prove aggregate correctness, transaction isolation or safe re-exports. A behavioral check covers its assertions. The tests use local state, SQLite, an in-memory unit of work, a response recorder and replacement fetch functions. No external services or production data are required.

The run used macOS arm64, Node 24.24.0, dependency-cruiser 17.3.8, TypeScript 5.6.3 in the tool environment, Python 3.12.9, pytest 8.3.4 for Cosmic Python, Import Linter 2.7, Grimp 3.13 and Go 1.27.5. Live commands and prerequisites are in the replay instructions. The offline record covers the six architecture replays. Re-run the matrix and full pipelines separately to verify those results.
