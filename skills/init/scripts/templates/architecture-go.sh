#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
root=$(go list -m -f '{{.Path}}')
# Keep the edges from cycles for diagnostics. An incomplete graph always fails.
graph=$(go list -e -f '{{.ImportPath}} {{if .Incomplete}}!incomplete {{end}}{{join .Imports " "}} !deps {{join .Deps " "}}' ./...)
printf '%s\n' "$graph" | awk -v root="$root" '
function matches(pkg, scope, prefix) {
  if (scope == ".") return pkg == root
  prefix = root "/" scope
  return pkg == prefix || index(pkg, prefix "/") == 1
}
BEGIN {
  # RULES
}
{
  if ($2 == "!incomplete") {
    print "Incomplete Go graph:", $1
    failed = 1
  }
  for (i = 1; i <= n; i++) {
    if (matches($1, target[i])) foundTo[i] = 1
    origin = matches($1, source[i])
    if (origin) foundFrom[i] = 1
    if (facade[i] ? (origin || matches($1, target[i])) : !origin) continue
    for (j = 2; j <= NF; j++) {
      if (facade[i] && $j == "!deps") break
      if (matches($j, target[i])) {
        print label[i], $1, "->", $j
        failed = 1
        break
      }
    }
  }
}
END {
  for (i = 1; i <= n; i++) {
    if (!foundFrom[i] || !foundTo[i]) {
      print "Missing Go package for", label[i], source[i], target[i]
      failed = 1
    }
  }
  if (failed) exit 1
  print "Architecture:", NR, "packages,", n, "rules"
}'
