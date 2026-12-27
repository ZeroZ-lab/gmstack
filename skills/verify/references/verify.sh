#!/bin/sh
policy='gmstack-verify/v1 tier=S build=run arch=run'
# Verify entry point — see AGENTS.md. Protected file: changes need human approval.
set -u
cd "$(dirname "$0")/.." || exit 1
mkdir -p .gmstack/reports || exit 1
ts=$(date -u +%Y%m%dT%H%M%SZ)
log=".gmstack/reports/verify-$ts-$$.log"
(set -C; : >"$log") || exit 1
summary=""
failed=0

run_step() { # name, command...
  name=$1; shift
  start=$(date +%s)
  printf '\n===== %s: %s\n' "$name" "$*" >>"$log" || exit 1
  if ( "$@" ) >>"$log" 2>&1; then res=PASS; code=0; else code=$?; res=FAIL; failed=1; fi
  dur=$(( $(date +%s) - start ))
  summary="$summary| $name | $res | $code | ${dur}s |\n"
}

skip_step() { # name, reason
  printf '\n===== %s: SKIPPED (%s)\n' "$1" "$2" >>"$log" || exit 1
  summary="$summary| $1 | SKIPPED | - | - |\n"
}

run_step format      npm run format:check
run_step lint        npm run lint
run_step typecheck   npm run typecheck
run_step build       npm run build
run_step test        npm test
run_step arch        npm run arch
run_step secret-scan gitleaks detect --no-banner --redact

printf '\n%s\n| Step | Result | Exit | Time |\n|---|---|---|---|\n%b' "$policy" "$summary" | tee -a "$log" || exit 1
printf 'Log: %s\n' "$log"
exit $failed
