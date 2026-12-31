import { posix } from "node:path";
import { goImports, goModuleName } from "../../gm/scripts/go-impact.mjs";
import { sourceLines } from "../../gm/scripts/source-file.mjs";

// Read one directive at a time. Local paths can be double-quoted. Do not
// guess at string escapes, native path separators or incomplete groups.
function words(line) {
  const tokens = /\s+|\/\/.*|"[^"\\]*"|[()]|[^\s()"\\]+/gy;
  const fields = [];
  while (tokens.lastIndex < line.length) {
    const token = tokens.exec(line)?.[0];
    if (!token) return;
    if (token.startsWith("//")) break;
    if (/^\s/.test(token)) continue;
    // The longest supported line is "replace old v1 => new v2".
    if (fields.length === 6) return;
    fields.push(token.startsWith('"') ? token.slice(1, -1) : token);
  }
  return fields;
}

function references(text, dir, overrides) {
  const required = new Set(), replacements = new Map(), uses = new Set();
  let group;
  for (const line of sourceLines(text)) {
    const args = words(line);
    if (!args) return;
    if (!args.length) continue;
    if (group && args.length === 1 && args[0] === ")") {
      group = undefined;
      continue;
    }
    const kind = group ?? args.shift();
    if (!group && args.length === 1 && args[0] === "(") {
      group = kind;
      continue;
    }
    if (kind === "require") {
      if (args.length !== 2) return;
      required.add(args[0]);
    } else if (kind === "use") {
      if (args.length !== 1) return;
      uses.add(args[0]);
    } else if (kind === "replace") {
      const arrow = args.indexOf("=>");
      if (arrow !== 1 && arrow !== 2) return;
      // An unversioned go.work directive overrides all member replacements
      // for this name, even when it points to a remote module.
      if (arrow === 1) overrides?.add(args[0]);
      // A version on the right denotes a module, not a local directory.
      if (args.length === arrow + 3 && /^v[0-9]/.test(args.at(-1)) &&
          !/^(?:\.{1,2}\/|\/)/.test(args[arrow + 1])) continue;
      if (args.length !== arrow + 2) return;
      if (!replacements.has(args[0])) replacements.set(args[0], new Set());
      replacements.get(args[0]).add(target(dir, args[arrow + 1]));
    }
  }
  if (!group) return { required, replacements, uses };
}

// Resolve against the declared paths only. Never follow a use or replace
// target to inspect an external directory or invoke Go.
function target(dir, name) {
  if (!name || posix.isAbsolute(name) || name.includes("\\") || /^[a-z]:/i.test(name)) return;
  return posix.join(dir, name).replace(/\/$/, "");
}

function* moduleFiles(repo, visible, sources, paths, read) {
  let files = 0;
  for (const { path, file } of sources.files()) {
    if (!paths.has(path)) continue;
    const relative = path === "." ? file : file.slice(path.length + 1);
    const parts = relative.split("/");
    if (parts.some(name => /^[._]/.test(name) || name === "vendor" || name === "testdata")) continue;
    let dir = path === "." ? "" : path + "/", nested = false;
    for (const name of parts.slice(0, -1)) {
      dir += name + "/";
      if (visible.has(dir + "go.mod") && repo.file(dir + "go.mod")) {
        nested = true;
        break;
      }
    }
    if (nested) continue;
    // Source reads already check every component. Only the directory index
    // and paths beyond the read budget need a separate existence check.
    if ((!read || files === 10000) && !repo.has(file)) continue;
    if (files === 10000) throw Error("Go source inventory exceeds 10000 files");
    const source = read?.(file);
    if (read && !source) continue;
    files++;
    yield { path, relative, source };
  }
}

// A longer module path does not guarantee it contains a given package.
// Index Git paths only, never open a path assembled from an import string.
function packageDirectories(repo, visible, sources, consumers) {
  const groups = new Set(Array.from(consumers.values(), entry => entry.providers));
  const dirs = new Map();
  for (const providers of groups) {
    for (const path of providers.values()) if (path) dirs.set(path, new Set());
  }
  // Go's ambiguity check counts directories with only test files too.
  for (const { path, relative } of moduleFiles(repo, visible, sources, dirs)) {
    dirs.get(path).add(posix.dirname(relative));
  }
  return dirs;
}

// All modules listed in go.work are main modules. Their imports need not
// appear in require directives. Include test imports without evaluating tags.
function sourceImports(repo, visible, consumers, sources) {
  let remaining = 64 * 1024 * 1024, directories;
  function read(file) {
    try { return sources.read(file, Math.min(remaining, 2 * 1024 * 1024)); }
    catch (error) {
      // Cached paths may have been deleted. A failed open after a successful
      // path check still makes the source inventory unreliable.
      if (error.syscall === "lstat" && ["ENOENT", "ENOTDIR"].includes(error.code)) return;
      throw error;
    }
  }
  for (const { path, source } of moduleFiles(repo, visible, sources, consumers, read)) {
    const entry = consumers.get(path);
    remaining -= source.size;
    for (const name of goImports(source.text).keys()) {
      if (name.length > 4096) return false;
      const matches = [];
      for (let end = name.length; end > 0; end = name.lastIndexOf("/", end - 1)) {
        const target = entry.providers.get(name.slice(0, end));
        if (target === null) return false;
        if (target) matches.push({ target, dir: name.slice(end + 1) || "." });
      }
      if (!matches.length) continue;
      let provider = matches[0];
      if (matches.length > 1) {
        directories ??= packageDirectories(repo, visible, sources, consumers);
        const found = matches.filter(({ target, dir }) => directories.get(target)?.has(dir));
        if (found.length !== 1) return false;
        provider = found[0];
      }
      if (provider.target === ".") return false;
      if (provider.target !== path) entry.inferred.add(provider.target);
    }
  }
  return true;
}

export function addGoImports(repo, visible, packages, sources) {
  const modules = new Map(), workspaces = new Map();
  let unresolved = false;
  function moduleAt(path) {
    const file = posix.join(path, "go.mod");
    if (!visible.has(file) || !repo.file(file)) return;
    try {
      const text = repo.read(file);
      const refs = references(text, path);
      if (refs) return { name: goModuleName(text), ...refs };
    } catch {
      // Oversized or ambiguous manifests cannot narrow incremental checks.
    }
    unresolved = true;
  }
  for (const path of packages.keys()) {
    const mod = moduleAt(path);
    if (mod) modules.set(path, mod);
  }

  function workspace(dir, file) {
    const overrides = new Set();
    let refs;
    try { refs = references(repo.read(file), dir, overrides); }
    catch { unresolved = true; return; }
    if (!refs) {
      unresolved = true;
      return;
    }
    const members = new Map(), required = new Set();
    for (const use of refs.uses) {
      const path = target(dir, use);
      const mod = path === "." ? moduleAt(".") : modules.get(path);
      if (!mod || members.has(mod.name)) {
        unresolved = true;
        continue;
      }
      members.set(mod.name, path);
      for (const name of mod.required) required.add(name);
      // Member replacements can also affect a different workspace module.
      for (const [name, dirs] of mod.replacements) {
        if (overrides.has(name)) continue;
        if (!refs.replacements.has(name)) refs.replacements.set(name, new Set());
        for (const dest of dirs) refs.replacements.get(name).add(dest);
      }
    }
    // A requirement in any main module can enable a local replacement for
    // all members. The replacement itself does not become a main module.
    const providers = new Map(members);
    for (const [name, dirs] of refs.replacements) {
      if (!required.has(name) || members.has(name)) continue;
      const [path] = dirs;
      // Don't guess a version or inspect an undeclared or hidden module.
      providers.set(name, dirs.size === 1 && modules.has(path) ? path : null);
    }
    return { members, providers, replacements: refs.replacements };
  }
  function nearest(path) {
    for (let dir = path; ; dir = posix.dirname(dir)) {
      const file = posix.join(dir, "go.work");
      if (workspaces.has(file)) return workspaces.get(file);
      if (visible.has(file) && repo.file(file)) {
        const work = workspace(dir, file);
        workspaces.set(file, work);
        return work;
      }
      if (dir === ".") return;
    }
  }

  const consumers = new Map();
  for (const [path, mod] of modules) {
    const edges = new Set(packages.get(path));
    const work = nearest(path);
    const active = work?.members.get(mod.name) === path;
    const replacements = active ? work.replacements : mod.replacements;
    function add(dir) {
      if (dir === path) return;
      if (packages.has(dir)) edges.add(dir);
      else unresolved = true;
    }
    // Skip source reads only when require already covers every provider.
    let remaining = active ? work.providers.size - 1 : 0;
    for (const name of mod.required) {
      if (active && name !== mod.name && work.providers.has(name)) {
        if (work.members.has(name)) add(work.members.get(name));
        remaining--;
      }
      // Include possible version-specific targets conservatively. The
      // planner has no module cache and does not perform version selection.
      for (const dir of replacements.get(name) ?? []) add(dir);
    }
    packages.set(path, [...edges]);
    if (remaining) consumers.set(path, { providers: work.providers, inferred: new Set() });
  }
  if (consumers.size) {
    try {
      if (!sourceImports(repo, visible, consumers, sources)) return true;
    } catch {
      // Invalid source, links and inventory limits must not hide consumers.
      return true;
    }
    for (const [path, { inferred }] of consumers) {
      if (!inferred.size) continue;
      const edges = new Set(packages.get(path));
      for (const target of [...inferred].sort()) edges.add(target);
      packages.set(path, [...edges]);
    }
  }
  return unresolved;
}
