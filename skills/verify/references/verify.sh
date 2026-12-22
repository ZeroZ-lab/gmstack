#!/bin/sh
# Verify entry point — see AGENTS.md. Protected file: changes need human approval.
set -u
cd "$(dirname "$0")/.."
mkdir -p .gmstack/reports || exit 1
ts=$(date -u +%Y%m%dT%H%M%SZ)
log=".gmstack/reports/verify-$ts.log"
summary=""
failed=0

run_step() { # name, command...
  name=$1; shift
  start=$(date +%s)
  printf '\n===== %s: %s\n' "$name" "$*" >>"$log"
  if "$@" >>"$log" 2>&1; then res=PASS; code=0; else code=$?; res=FAIL; failed=1; fi
  dur=$(( $(date +%s) - start ))
  summary="$summary| $name | $res | $code | ${dur}s |\n"
}

skip_step() { # name
  printf '\n===== %s: SKIPPED (not enabled)\n' "$1" >>"$log"
  summary="$summary| $1 | SKIPPED | - | - |\n"
}

run_step format      npx prettier --check .
run_step lint        npx eslint .
run_step typecheck   npx tsc --noEmit
run_step build       npm run build
run_step test        npx vitest run
skip_step arch
run_step secret-scan gitleaks detect --no-banner --redact

printf '| Step | Result | Exit | Time |\n|---|---|---|---|\n'
printf "$summary"
printf 'Log: %s\n' "$log"
exit $failed
