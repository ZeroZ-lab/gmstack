# Trace indirect consumers

Start with the changed rule, value or operation. Work forward from its producer and back from an observable result. At each wrapper check which callers inherit the rule, including extensions, background jobs and tools that can bypass the usual entry point.

Use project dependency tools and actual callers as evidence. For JavaScript, TypeScript, Python or Go, the optional [read-only helper](../../gm/scripts/impact.mjs) gives leads from the Git root. Set `gm` to the path of this plugin's `gm` skill directory. Substitute real identifiers, an optional literal and one or more files.

~~~sh
node "$gm/scripts/impact.mjs" -s loadRecord,recordId -t 'record.loaded' src/store.ts
~~~

- A number gives the import distance. Follow the arrow to the imported file. Check the indicated lines for actual use.
- An `input` is a direct dependency. A `text` hit may reveal an independent reader, a registration or just a comment.
- Exit 1 flags skipped files or omitted candidates. Exit 2 means invalid input or unavailable data. Use `--help` for limits and `--files0` for an explicit archive inventory. Follow up with targeted searches.

For TypeScript imports, the helper tries matching source files, then declarations, then JavaScript. For example, `./lib.js` can reach `lib.ts`, `lib.tsx`, `lib.d.ts`, `lib.js` or `lib.jsx` in that order. The `.mjs` and `.cjs` families use `.d.mts` and `.d.cts`. Extensionless imports also try directory entries such as `index.d.ts`. Check the runtime separately when the selected file only declares types.

For aliases, include the nearest `tsconfig.json` and any local JSON bases in the inventory. The helper reads JSON with comments and trailing commas. It follows relative `extends`, `baseUrl` and `compilerOptions.paths`. Exact keys win, then the longest matching prefix with one `*`. Substitutions are tried in order. For example, `"@app/*": ["./src/*"]` can link `@app/lib.js` to `src/lib.d.ts`.

Config reads share the source byte limits. Inheritance is bounded to 16 active configs and 256 MiB of searches over JSON filenames. Alias paths are limited to 4,096 characters and the scan allows one million wildcard and substitution attempts. Without a listed `tsconfig.json` the helper cannot infer aliases. An unreadable config, an unavailable or package-based `extends` or an exceeded budget marks the scan incomplete. Check package exports, project references and bundler-specific settings with the project's own tools.

For Go, start with a `.go` file. Use `-s` for possible same-package callers. An arrow points to the imported directory, with `./` for the root. Imports in `_test.go` count as callers. Changing a test alone never propagates to production consumers. An `input` lists a possible production file in a directly imported package.

~~~sh
node "$gm/scripts/impact.mjs" -s LoadRecord internal/store/read.go
~~~

Include the nearest `go.mod` for each directory, including nested modules, in an explicit inventory. The helper matches declared module paths without invoking Go. Check build tags, version selection, replacements, vendoring and workspace settings separately. A matching path can refer to another version.

## Structured results

Use `--json` for scripts, especially when filenames contain spaces or colons. The same ranking and exit codes apply. Parse stdout on exits 0 and 1. Exit 2 prints an error to stderr.

~~~sh
node "$gm/scripts/impact.mjs" --json --limit 12 -s loadRecord -t 'record.loaded' src/store.ts
~~~

- Version 1 includes `roots` and ranked `candidates`. Each candidate has a `file` and `kind`. A `caller` has a `distance`, `line` and imported `target`. An `input` names the importing file and line in `via`. A `text` entry has a first matching `line`.
- Each `matches` item has a `kind` of `symbol` or `literal`, the search `value`, up to six one-based `lines` and a `truncated` flag. `unmatched` lists terms with no matches outside the starting files. Missing terms alone do not make a scan partial.
- When `complete` is false, inspect `skipped` and `omitted`. `skippedPaths` names up to ten skipped sources or manifests. `omitted` counts candidates outside the requested depth or limit. A complete scan can still miss dynamic usage.

## Follow up

Trace unresolved aliases, generated calls, config keys and persisted formats separately. Check dynamic uses even when the list is empty. Compare a real caller with a sibling that reaches the same destination by another route. Identify the input and final output that distinguish a regression. For a plan alone, propose that check. During implementation run it and keep unresolved paths visible.
