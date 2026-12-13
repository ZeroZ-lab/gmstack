# Shorter skill instructions

Halve the combined UTF-8 bytes of `skills/*/SKILL.md` from 43,346 at `976815a`. Keep each skill independently usable. Preserve the nine names and descriptions, all ten playbooks and every quoted step. Extensions match literal text, so editing steps could break projects outside this repo.

1. Condense `gm` and its principles. Keep direct lookups, read-only diagnosis, bug reproduction, extension fallback and task tracking distinct. Compare `check-playbooks.mjs --show` for each workflow, the flag extension, standalone release notes and the stale anchor error.
2. Shorten `plan`, `tdd`, `deslop`, `verify`, `review` and `unslop`. Check standalone instructions for missing tools, test evidence, review independence and protected changes.
3. Keep the numbered `init` stages and `checklist` format compatible with the playbooks, catalog and gate. Check stale evidence, tier changes and onboarding existing files.

Run validation, unit tests and hook syntax checks before and after. Review behavior separately from byte counts. Local checks cannot establish live model completion rates. No dependency or verification changes.
