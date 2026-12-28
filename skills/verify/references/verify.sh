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

gmstack_scan() (
  umask 077
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/gmstack-scan.XXXXXXXX") || exit 2
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 2' HUP INT TERM
  mkdir "$tmp/tree" || exit 2
  case "$(cd "$tmp" && pwd -P)/" in "$(pwd -P)/"*) echo "Use a temporary directory outside the project"; exit 2 ;; esac
  if git rev-parse --show-toplevel >"$tmp/root" 2>/dev/null; then
    [ "$(cat "$tmp/root")" = "$(pwd -P)" ] || { echo "Run verification at the Git root"; exit 2; }
    if git rev-parse --verify -q HEAD >/dev/null; then
      gitleaks detect --no-banner --redact || exit $?
    else
      ref=$(git symbolic-ref HEAD) || exit 2
      git show-ref --verify --quiet "$ref" && exit 2
      [ "$?" -eq 1 ] || exit 2
      echo "Unborn branch: no history to scan"
    fi
    git ls-files --unmerged >"$tmp/conflicts" || exit 2
    [ ! -s "$tmp/conflicts" ] || { echo "Unmerged index"; exit 2; }
    gitleaks git --staged --no-banner --redact || exit $?
    git ls-files -z --cached --others --exclude-standard \
      --exclude=/.gmstack/reports/ --exclude=/.gmstack/tasks/ --exclude=/.gmstack/trail/ >"$tmp/paths" || exit 2
  else
    [ ! -e .git ] && [ ! -L .git ] || exit 2
    echo "No Git metadata: scanning source files only"
    find . \( -name .git -o -path ./.gmstack/reports -o -path ./.gmstack/tasks -o -path ./.gmstack/trail \) \
      -prune -o -type f -print0 >"$tmp/paths" || exit 2
  fi

  # Preserve project-relative paths for scanner rules. Never traverse a replaced parent symlink.
  xargs -0 sh -ec '
    dest=$1; shift
    for path do
      path=${path#./}
      parent=$path
      while [ "${parent%/*}" != "$parent" ]; do
        parent=${parent%/*}
        [ ! -L "./$parent" ] || continue 2
      done
      [ ! -L "./$path" ] && [ -f "./$path" ] || continue
      target="$dest/$path"
      [ -d "${target%/*}" ] || mkdir -p "${target%/*}"
      cp "./$path" "$target"
    done
  ' sh "$tmp/tree" <"$tmp/paths" || exit 2
  if [ -z "$(ls -A "$tmp/tree")" ]; then echo "No regular candidate files"; fi
  if [ -f .gitleaks.toml ] && [ -z "${GITLEAKS_CONFIG:-}${GITLEAKS_CONFIG_TOML:-}" ]; then
    export GITLEAKS_CONFIG="$PWD/.gitleaks.toml"
  fi
  gitleaks dir --no-banner --redact "$tmp/tree"
)

run_step format      npm run format:check
run_step lint        npm run lint
run_step typecheck   npm run typecheck
run_step build       npm run build
run_step test        npm test
run_step arch        npm run arch
run_step secret-scan gmstack_scan

printf '\n%s\n| Step | Result | Exit | Time |\n|---|---|---|---|\n%b' "$policy" "$summary" | tee -a "$log" || exit 1
printf 'Log: %s\n' "$log"
exit $failed
