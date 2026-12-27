#!/bin/sh
# Keep the native status and stream its output. Only a runner result counts.
set -eu
{
  status=0
  "$@" 2>&1 || status=$?
  printf '\ngmstack test exit %s\n' "$status"
} | awk -v runner="$1" '
function report(line) {
  print line
  if (runner == "go") {
    # An output event quotes user text. A package pass has no Test field.
    if (line ~ /^\{/ && line ~ /"Action":"pass"/ && line ~ /"Test":"[^"]+"/) passed = 1
  } else if (runner == "node") {
    # Comments in a TAP test body can look like individual summary rows.
    if (line ~ /^1\.\.[0-9]+$/) { summary = 1; passed = 0 }
    if (summary && line ~ /^# pass [0-9]+$/) passed = substr(line, 8) + 0
  }
}
NR > 1 { report(previous) }
{ previous = $0 }
END {
  if (previous !~ /^gmstack test exit [0-9]+$/) exit 2
  if ($4 != 0) exit $4
  if (!passed) {
    fflush()
    print "No passing tests reported by the native runner" >> "/dev/stderr"
    exit 1
  }
}'
