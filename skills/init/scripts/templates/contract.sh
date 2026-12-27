#!/bin/sh
# Reserve descriptor 3 for the runner. Application output, including exit
# handlers, stays on the original stdout even inside command substitution.
set -eu
exec 4>&1
receipt=$("$@" 3>&1 1>&4 4>&-) || exit $?
case "$receipt" in
  ok) printf '\ngmstack contract complete\n' ;;
  *'!'*) echo 'Contract assertion failed' >&2; exit 1 ;;
  *) echo 'Missing contract completion' >&2; exit 1 ;;
esac
