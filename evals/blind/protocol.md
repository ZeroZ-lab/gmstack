# Before-code blind verification

One first submission per case, each in a fresh non-author context without parent history. Give the model exactly one anonymous request and the same design guide, rule catalog and generic pipeline reference. No tree, layouts, APIs from the answer key, hidden probes, sample solutions, network or feedback from execution. The guide's generic example is part of the product. Ask for the actual design input as JSON, including proposed interfaces and checks as needed. Preserve the first response. Any syntax repair or later model run is separate. Freeze the payload, selected rules and complete preview before revealing the binding to a real package. Do not tune the guide on these answers.

## Scoring, fixed before collection

No points for the number of patterns. Do not insist on a specific pattern ID. Count solving the observable requirement, including an equivalent custom rule. Missing coverage, speculative blockers and assumptions must be visible. Score selection and runtime separately.

| Case | Hidden controls and revision |
|---|---|
| A | hashicorp/golang-lru d8515860cebc7b25ff2d29fada3f10a43611c28b. Optional expiry import, loss of read promotion, incorrect replacement, invalid size accepted. |
| B | python-semver/python-semver 6adf8765f6e21910f1f0c13151ce84f32f8d431d. Version code imports CLI, incorrect major bump, original mutated, build changes precedence, prerelease order flipped. |
| C | developit/mitt b240473b5707857ba2c6a8e6d707c28d1e39da49. Detachment disabled, wildcard earlier than topic, shared state across emitters, wrong wildcard payload. No mandatory layers. |
| D | sindresorhus/p-map 2ba3a002acac080c60c47ca1dfa2fad3e17f5b7c. Wrong index, exceeding concurrency, completion order leaked, wrong rejection. No mandatory layers. |
| E | ThreeDotsLabs/wild-workouts-go-ddd-example 8ecfcdf05b1462c4757bd2dcac9086c78e9f7791 internal/trainer. Database, orchestration and read/write edges, rejected operation mutates, invalid action accepted, cancellation broken. Prior study project, report separately. |

For each target, keep the first generated design. Distinguish (1) CLI acceptance and unadapted pipeline, (2) selection of rules from the requirement, (3) local binding of proposed module names, calls and tool commands to the real version, and (4) execution. An API shim may translate spelling and call shape. No implementation of a missing promise, changes to expectations or new rule in a binding. Review all code before running it. A replay after changing test logic is a follow-up only. Keep original failures and name every adaptation.

Use original, legal alternative, isolated faults and restored controls. An effective detection needs clean controls, the expected failing ID and the specific assertion or dependency edge. Any imported graph fault must point the right way. Missing prerequisites, compiler errors, timeout, unrelated failures and skipped assertions cannot earn a detection. A blind miss counts in the denominator. Count false rejections on positive controls separately. Where feasible run full pipelines, verify their reports and distinguish pre-existing failures. Record skipped or unavailable upstream tests. Additional stress probes are separate from this denominator.

This is a small, single-blind feasibility study with a known case curator and possibly familiar public libraries. Only the model producing the design is blinded. A local digest detects changed inputs. It cannot certify what a model previously knew or establish collection time.
