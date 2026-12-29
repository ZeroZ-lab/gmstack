# Check a package before adoption

Set `skills` to the absolute path of this plugin's skills directory. From the project root, inspect the package that owns the commands. Use Node 20 or newer.

~~~sh
pkg=packages/api
node "$skills/init/scripts/doctor.mjs" --root "$pkg"
node "$skills/init/scripts/doctor.mjs" --root "$pkg" --plan "$preview" --json
~~~

The second command expects the complete JSON preview printed by [blueprint.mjs](../scripts/blueprint.mjs). Set `preview` to a regular file outside the project or use `--plan -` to read stdin. Both accept UTF-8 JSON up to 16 MiB. Omit `--root` to inspect the current directory.

Use UTF-8 for package manifests, version files and CI configuration. The inspector reads regular text files up to 1 MiB each. An encoding error identifies the file without quoting its contents.

## Read the result

- **Scope** distinguishes a Git root, a nested package and a source export. Nested packages include CI hints from the root. A source export has no index or history evidence.
- **Stacks and runtimes** come from package manifests, tool configuration and version files. Conventional JavaScript and TypeScript entries in src, source or lib take precedence over a standalone tsconfig. Mixed entries need review. The inspector reports literal CI versions and simple matrix lists. It checks numeric Node pins and simple minimums against the current Node process. For each applicable `.nvmrc`, `.node-version`, `.python-version` and `.go-version` it uses the nearest file up to the Git root. The JSON `inherited` map names parent files relative to that root. Package manifests and tool configuration stay package-local. Resolve complex ranges, inherited CI settings, generated YAML and mixed stacks with the project owner.
- **Types-only root** identifies a direct declaration export or a root export with only a `types` condition. Use a compiler check with a consumer fixture for that entry. A standalone `types` field can accompany a JavaScript runtime. Inspect mixed conditions and other entry points separately.
- **Detected tools** are metadata hints. With a preview, the inspector also locates proposed executables on absolute PATH entries. Node previews also search the package's local bin directory first. A Go or Python preview in a mixed package uses its own PATH. It checks common package script names and identifies Python modules for review. A direct `pytest` command still requires the executable when another stage uses `python -m pytest`. It can read local package versions from regular manifests. Linked dependency metadata stays unread.
- **Problems** include missing executables or scripts, conflicting lockfiles, mismatched plugin versions, invalid workflows and a generated tier that differs from CHECKLIST.md. Check each item before adoption. **Review** lists unresolved facts.

Exit 0 means the static checks found no problems. Exit 1 reports findings. Exit 2 indicates an input or inspection error. The command does not install tools, launch them, source project scripts or rewrite files. An executable with the expected name can still be the wrong tool. Check actual versions, transitive scripts, shell wrappers, Python imports, CI jobs and required secrets in a trusted environment. JSON may include local paths.

## Preserve existing behavior

1. Choose the project's approved toolchain and record baseline command exits and logs before edits.
2. Review preview conflicts and [bind the existing interface and commands](adaptation.md). Keep existing workflows and stronger checks. Use [workspace verification](../../verify/references/workspaces.md) when packages have separate generated entries.
3. Compare [detailed logs](../../verify/references/verify-contract.md#compare-two-runs) for stages that failed before and after adoption. Check native evidence separately. Report every remaining failure and confirm the exact rule responsible for any new rejection.
