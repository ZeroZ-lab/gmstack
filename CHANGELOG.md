# Changelog

## 0.7.3

- The default loop and standard release check verify and review the finished delivery, including checklist edits.
- Bug-fix and refactor flow evaluations require successful verification, CLI evidence from the starting and final snapshots, and independent approval of the final delivery.
- A failed refactor baseline verification invalidates its earlier pass. Verify the baseline successfully again before collecting final delivery evidence.

## 0.7.2

- Feature, bug-fix and refactor workflows now check the cleanup verification log before repeating full verification. Delivery reports record the duration and cause of each repeat.

## 0.7.1

- Scale post-review checks to the impact of the complete delta and compare refactors against public behavior.
- Record elapsed time, repeated verification and independent review findings for real delivery tasks.

## 0.7.0

- Feature evals check verification, CLI acceptance and independent review against the final delivery.
- Bug fixes and refactors run cleanup before final checks and review.
- Single-source lookups read and cite the declaration directly.

## 0.6.2

- The default feature playbook completes documentation, checklist updates and cleanup before final verification, real-surface checks and independent review.

## 0.6.1

- `count.mjs -` reads a checklist from standard input.
