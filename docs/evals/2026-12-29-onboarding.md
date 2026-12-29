# Package onboarding and verification checks

Run on Linux x86-64 with Node 24.22.3, Python 3.12.14, Git 2.56.1, bubblewrap 0.12.0 and Gitleaks 8.30.1. The [replay guide](../../evals/onboarding/README.md) pins each public revision. The [observed results](2026-12-29-onboarding.json) contain metadata hints, contract exits and Go log comparisons. The type-only check used TypeScript 6.0.3 and tagged-tag 1.0.0. The two Go runs used 1.21.13 and 1.24.4 and produced identical result JSON.

## Project checks

| Project | Observation |
|---|---|
| sindresorhus/is-stream | Detected JavaScript, Node >=18 and CI entries for 18 and 23. The preview retained the npm test command. |
| sindresorhus/type-fest | Detected a type-only root export, TypeScript, Node >=22 and a CI entry for 26. The preview recommends a compile-time assertion. |
| pallets/itsdangerous | Detected Python >=3.10, four CPython versions and PyPy 3.11. Ruff settings did not trigger false standalone isort or flake8 detections. |
| google/uuid | Detected Go and the CI matrix of 1.19, 1.20.x and 1.21. The pinned go.mod provides no Go version. |

## Focused behavior checks

For the first three packages, the original, equivalent edit and restored version each passed. Two intentional regressions per project failed at the expected assertion. These trials exercised the generated architecture stage. They did not run the complete upstream test suites.

| Project | Equivalent edit | First regression | Second regression |
|---|---|---|---|
| is-stream | Reverse the operands of a null comparison | Changing conjunction to disjunction accepted a one-way stream as duplex | Changing the default open-state check accepted a closed stream |
| itsdangerous | Pass the encoding and error policy by name | Latin-1 replaced the expected default UTF-8 encoding | Trimming binary data lost a trailing space |
| type-fest | Label the tuple elements | Accepting an empty array failed `RejectsEmpty` | Removing the read-only constraint failed `RejectsWrite` |

The JavaScript and Python runners returned 1 for each rejection. The compiler returned 2 and reported exactly one TS2344 error at the matching [consumer assertion](../../evals/onboarding/tuple.ts). It loaded the package through its public type export. The TypeScript check used strict mode, exact optional property types and no emit. It did not require a JavaScript runtime entry.

## Comparing Go failures

Each trial compiled the generated helper against the real library in a disposable source export. The original failed the format stage on dce.go, hash.go, node_js.go, node_net.go, null.go, uuid.go and version4.go. Both toolchains listed those same seven files. The harness preserved all upstream files and kept the nonzero result.

| Temporary change | Baseline failure | Additional failures | Evidence |
|---|---|---|---|
| Original | format | None | Other six stages passed |
| Use the array length for the size check | format | None | Native tests and contract passed |
| Return one fewer byte | format | test, arch | TestNullUUIDMarshalBinary and the byte preservation assertion failed |
| Accept inputs shorter than 16 bytes | format | arch | Native tests passed and the short-input assertion failed |
| Restore the source | format | None | Other six stages passed again |

The full Go entry exited 1 in every trial. The comparison distinguished the same formatting diagnostic from new regressions. The injected changes are synthetic controls. They do not describe defects in the upstream releases. Gitleaks scanned the disposable exports. History, staged changes and nested-package coverage were exercised separately on synthetic Git repositories.

## Preparation cost

The [benchmark](../../scripts/bench-scan.mjs) generated 3,000 small files in a fresh Git repository for each implementation and ran the entry five times. A fixture scanner counted the copied samples. Other package commands were stubs. Timings include shell startup and summary output.

The first round used the development template before the final private log setup. For both final rounds the harness also required a receipt from exactly one complete fixture scan in every trial. The second final round started with GNU tar to vary the order. The baseline in each round is the original template at b3ec603.

| Round | Implementation | Samples in milliseconds | Median |
|---|---|---|---|
| Development | v1.6.1, per-file copy | 4220, 4384, 4386, 4342, 4059 | 4342 ms |
| Development | Batched, GNU tar 1.35 | 176, 279, 240, 210, 209 | 210 ms |
| Development | Batched, BSD tar 3.7.4 | 308, 226, 219, 225, 275 | 226 ms |
| Final 1 | v1.6.1, per-file copy | 4677, 4421, 4997, 5993, 5258 | 4997 ms |
| Final 1 | Batched, GNU tar 1.35 | 782, 914, 736, 634, 938 | 782 ms |
| Final 1 | Batched, BSD tar 3.7.4 | 711, 839, 693, 660, 731 | 711 ms |
| Final 2 | v1.6.1, per-file copy | 7162, 7761, 5988, 4860, 7558 | 7162 ms |
| Final 2 | Batched, GNU tar 1.35 | 1166, 976, 930, 963, 882 | 963 ms |
| Final 2 | Batched, BSD tar 3.7.4 | 1276, 1217, 1044, 871, 1003 | 1044 ms |

Across the two final rounds the batched implementations reduced median preparation time by about 84–87% compared with the same round's baseline. Absolute timings varied considerably. Real scan time, large binaries and filesystem caches can change the result. Both tar implementations passed the seven [Gitleaks controls](../../scripts/check-scan.mjs) on Linux. A BSD tar run here does not establish macOS compatibility.

In a separate development fixture with 200 packages, the first workspace planner started Git for each package. Five full plans took 748, 865, 769, 609 and 797 ms. Using one root lookup and filesystem boundary checks took 103, 77, 87, 78 and 71 ms. These times cover planning only. The [workspace regression](../../tests/workspace.test.mjs) bounds Git invocations independently of wall time.

## Repeated instructions

With `--context-ids`, the first clean `--start feature` output was 4,653 bytes. Repeating the request with the two visible instruction IDs emitted 117 bytes. A feature-context read of README.md lines 1–3 emitted 6,436 bytes, then 494 bytes with three guide IDs and the source still included. See the [usage example](../workflows.md#avoid-rereading-the-same-instructions). These are UTF-8 byte counts for fixed requests. They do not estimate model tokens, cost or delivery quality.
