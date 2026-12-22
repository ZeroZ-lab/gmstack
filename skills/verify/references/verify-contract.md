# Verify entry-point contract

Local runs and CI share one entry point. `init` creates it and `verify` checks and runs it.

## Location

Name the entry in AGENTS.md. Prefer `scripts/verify.sh` (add `scripts/verify.ps1` for Windows), then a Makefile/justfile `verify` target, then a package.json `verify` script.

## Steps

Record every step in order, continuing after failures. Avoid global `set -e`.

`format` → `lint` → `typecheck` → `build` → `test` → `arch` → `secret-scan`

- Check formatting without rewriting.
- Run the real build with its own config even after typecheck. For projects with no build step, print `SKIPPED (no build)`.
- Tier-disabled steps print `SKIPPED (not enabled)`. Missing required tools FAIL.

## Output

Append full step output to `.gmstack/reports/verify-<UTC timestamp>.log`. Git-ignore the directory. Print a final `Step | Result | Exit | Time` table with every step, then `Log: <path>`. Use PASS or FAIL with exit code and elapsed time, or `SKIPPED | - | -`. Exit nonzero on any FAIL, zero otherwise.

## Reference implementation (POSIX sh)

When generating a shell entry point, adapt the commands in [verify.sh](verify.sh) to the stack. Keep its structure.

## Default tools by stack

| Stack | Format / Lint | Types | Tests | Architecture |
|---|---|---|---|---|
| TypeScript | Prettier + ESLint (or Biome) | `tsc --noEmit` | Vitest / Playwright | dependency-cruiser |
| Python | Ruff | mypy / pyright | pytest | import-linter |
| Go | gofmt + golangci-lint | `go vet` | `go test` | golangci-lint depguard |
| Java/Kotlin | Spotless + Checkstyle/Detekt | compiler | JUnit | ArchUnit |
| Rust | rustfmt + clippy | `cargo check` | `cargo test` | module visibility + custom checks |

## CI

- Run gitleaks pre-commit and in CI. Block merge on verification failure. Remind the user to enable branch protection.
- GitHub Actions requires top-level `permissions: contents: read` and full commit SHAs for third-party Actions.
- Upload `.gmstack/reports/` as an artifact. Enable hidden files only for that directory if needed.
