# Trace indirect consumers

Start with the changed rule, value or operation. Work forward from its producer and back from an observable result. At each wrapper check which callers inherit the rule, including extensions, background jobs and tools that can bypass the usual entry point.

Use project dependency tools and actual callers as evidence. For JavaScript, TypeScript, Python or Go, the optional [read-only helper](../../gm/scripts/impact.mjs) gives leads from the Git root. Set `gm` to the path of this plugin's `gm` skill directory. Substitute real identifiers, an optional literal and one or more files.

~~~sh
node "$gm/scripts/impact.mjs" -s loadRecord,recordId -t 'record.loaded' src/store.ts
~~~

- A number gives the import distance. Follow the arrow to the imported file. Check the indicated lines for actual use.
- An `input` is a direct dependency. A `text` hit may reveal an independent reader, a registration or just a comment.
- Exit 1 flags skipped files or omitted candidates. Exit 2 means invalid input or unavailable data. Use `--help` for limits and `--files0` for an explicit archive inventory. Follow up with targeted searches.

For Go, start with a `.go` file. Use `-s` for possible same-package callers. An arrow points to the imported directory, with `./` for the root. Imports in `_test.go` count as callers. Changing a test alone never propagates to production consumers. An `input` lists a possible production file in a directly imported package.

~~~sh
node "$gm/scripts/impact.mjs" -s LoadRecord internal/store/read.go
~~~

Include the nearest `go.mod` for each directory, including nested modules, in an explicit inventory. The helper matches declared module paths without invoking Go. Check build tags, version selection, replacements, vendoring and workspace settings separately. A matching path can refer to another version.

Trace aliases, generated calls, config keys and persisted formats separately. Check dynamic uses even when the list is empty. Compare a real caller with a sibling that reaches the same destination by another route. Identify the input and final output that distinguish a regression. For a plan alone, propose that check. During implementation run it and keep unresolved paths visible.
