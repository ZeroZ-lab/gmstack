#!/bin/sh
policy='gmstack-verify/v1 tier=S build=run arch=run'
# Verify entry point — see AGENTS.md. Protected file: changes need human approval.
set -u
unset CDPATH
cd "$(dirname "$0")/.." || exit 1
reports=.gmstack/reports
case "${1:-}" in
  --workspace-package|--workspace-log)
    top=$(git rev-parse --show-toplevel) || exit 2
    reports="$top/$reports" ;;
esac
[ ! -L "${reports%/*}" ] && [ ! -L "$reports" ] ||
  { echo "Refusing a linked report directory" >&2; exit 1; }
(umask 077; mkdir -p "$reports") || exit 1
ts=$(date -u +%Y%m%dT%H%M%SZ) || exit 1
log="$reports/verify-$ts-$$.log"
(umask 077; set -C; [ ! -L "$log" ] && [ ! -e "$log" ] && : >"$log") || exit 1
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
  tmp=$(cd "$tmp" && pwd -P) || exit 2
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 2' HUP INT TERM
  mkdir "$tmp/tree" || exit 2
  if git rev-parse --show-toplevel >"$tmp/root" 2>/dev/null; then
    cd "$(cat "$tmp/root")" || exit 2
    case "$tmp/" in "$(pwd -P)/"*) echo "Use a temporary directory outside the worktree"; exit 2 ;; esac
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
    # A broken or inaccessible parent checkout cannot become a source-only pass.
    parent=$(pwd -P) || exit 2
    while :; do
      [ ! -e "$parent/.git" ] && [ ! -L "$parent/.git" ] ||
        { echo "Cannot read Git worktree"; exit 2; }
      [ "$parent" != / ] || break
      parent=${parent%/*}
      parent=${parent:-/}
    done
    case "$tmp/" in "$(pwd -P)/"*) echo "Use a temporary directory outside the project"; exit 2 ;; esac
    echo "No Git metadata: scanning source files only"
    find . \( -name .git -o -path ./.gmstack/reports -o -path ./.gmstack/tasks -o -path ./.gmstack/trail \) \
      -prune -o -type f -print0 >"$tmp/paths" || exit 2
  fi

  # Preserve project-relative paths for scanner rules. Never traverse a replaced parent symlink.
  xargs -0 sh -ec '
    for path do
      path=${path#./}
      parent=$path
      while [ "${parent%/*}" != "$parent" ]; do
        parent=${parent%/*}
        [ ! -L "./$parent" ] || continue 2
      done
      [ ! -L "./$path" ] && [ -f "./$path" ] || continue
      printf "./%s\000" "$path"
    done
  ' sh <"$tmp/paths" >"$tmp/regular" || exit 2

  # Keep the NUL list intact. Check both ends of the pipe on POSIX shells,
  # even when a reader accepts a truncated but otherwise valid archive.
  unset TAR_OPTIONS
  export COPYFILE_DISABLE=1
  (tar --no-recursion --null -cf - -T "$tmp/regular" && : >"$tmp/complete") |
    tar -xf - -C "$tmp/tree" || exit 2
  [ -f "$tmp/complete" ] || exit 2
  if [ -s "$tmp/regular" ]; then
    # A successful process exit alone cannot prove every selected file arrived.
    xargs -0 sh -ec '
      cd "$1"
      shift
      for path do
        [ ! -L "$path" ] && [ -f "$path" ] || exit 2
      done
    ' sh "$tmp/tree" <"$tmp/regular" || { echo "Incomplete scan copy"; exit 2; }
  else
    echo "No regular candidate files"
  fi
  # Resolve project settings and a relative PATH before moving into the copy.
  project=$PWD
  if [ -f .gitleaks.toml ] && [ -z "${GITLEAKS_CONFIG:-}${GITLEAKS_CONFIG_TOML:-}" ]; then
    export GITLEAKS_CONFIG="$project/.gitleaks.toml"
  fi
  case "${GITLEAKS_CONFIG:-}" in
    ""|/*) ;;
    *) export GITLEAKS_CONFIG="$project/$GITLEAKS_CONFIG" ;;
  esac
  scanner=$(command -v gitleaks) || { echo "Missing gitleaks" >&2; exit 127; }
  case "$scanner" in /*) ;; *) scanner="$project/$scanner" ;; esac
  # An absolute target under an excluded ancestor (e.g. node_modules) can
  # pass with zero bytes scanned. Only expose candidate-relative paths.
  (
    cd "$tmp/tree" || exit 2
    "$scanner" dir --no-banner --redact --gitleaks-ignore-path "$project" .
  )
)

run_step format      npm run format:check
run_step lint        npm run lint
run_step typecheck   npm run typecheck
run_step build       npm run build
run_step test        npm test
run_step arch        npm run arch
if [ "${1:-}" = "--workspace-package" ]; then
  summary="$summary| secret-scan | PENDING | - | - |\n"
  [ "$failed" -ne 0 ] || failed=3
else
run_step secret-scan gmstack_scan
fi

printf '\n%s\n| Step | Result | Exit | Time |\n|---|---|---|---|\n%b' "$policy" "$summary" | tee -a "$log" || exit 1
printf 'Log: %s\n' "$log"
exit $failed
