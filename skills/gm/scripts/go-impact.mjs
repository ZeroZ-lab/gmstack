import { posix } from "node:path";
import { sourceLines } from "./source-file.mjs";

// Stop at the first declaration after imports. Comments, cgo preambles and
// raw strings elsewhere in a file must not manufacture dependency edges.
function* tokens(text) {
  const pattern = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\[^\n])*"|`[^`]*`|[_\p{L}][_\p{L}\p{Nd}]*|./guy;
  let index = 0;
  for (const [value] of text.matchAll(pattern)) {
    // The newline after a line comment belongs to the next whitespace token.
    if (value === ";" || value.startsWith("//")) continue;
    if (/^\s|^\/\*/.test(value)) {
      for (let i = 0; i < value.length; i++) if (value.charCodeAt(i) === 10) index++;
    } else yield { value, index };
  }
}

function unquote(value) {
  if (!/^(?:"[^"\\\n]+"|`[^`\n]+`)$/.test(value)) throw Error("Unsupported Go import path");
  return value.slice(1, -1);
}

export function goImports(text) {
  const stream = tokens(text);
  const next = () => stream.next().value ?? { value: "" };
  const name = /^[_\p{L}][_\p{L}\p{Nd}]*$/u;
  if (next().value !== "package" || !name.test(next().value)) throw Error("Expected Go package clause");
  const imports = new Map();
  function spec(token) {
    if (token.value === "." || name.test(token.value)) token = next();
    const path = unquote(token.value);
    if (!imports.has(path)) imports.set(path, token.index);
  }
  while (next().value === "import") {
    let token = next();
    if (token.value === "(") {
      while ((token = next()).value !== ")") spec(token);
    } else spec(token);
  }
  return imports;
}

export function goModuleName(text) {
  let name;
  for (const line of sourceLines(text)) {
    const directive = line.split("//", 1)[0].trim();
    if (!/^module(?:\s|$)/.test(directive)) continue;
    if (name) throw Error("Duplicate module directive");
    const path = directive.slice(6).trim();
    name = /^["`]/.test(path) ? unquote(path) : path;
    if (!/^[\w.~+-]+(?:\/[\w.~+-]+)*$/.test(name) || name.split("/").some(p => p === "." || p === "..")) {
      throw Error("Unsupported module path");
    }
  }
  if (!name) throw Error("Missing module directive");
  return name;
}

// Resolve imports within the supplied inventory only. An invalid nested
// module is still a boundary. Never fall back to a parent module across it.
export function goPackages(manifests, paths, read, skip) {
  const roots = new Map(), owners = new Map();
  for (const file of manifests) {
    const dir = posix.dirname(file);
    try {
      const name = goModuleName(read(file));
      roots.set(dir, name);
      owners.set(name, owners.has(name) ? null : dir);
    } catch {
      roots.set(dir, null);
      skip(file);
    }
  }
  const dirs = new Map(), targets = new Map(), sources = new Map();
  for (const file of paths) {
    if (!file.endsWith(".go")) continue;
    const dir = posix.dirname(file);
    if (dirs.has(dir)) continue;
    let root = dir;
    while (root !== "." && !roots.has(root)) root = posix.dirname(root);
    const name = roots.get(root);
    if (!name || owners.get(name) !== root) {
      dirs.set(dir, null);
      continue;
    }
    const suffix = posix.relative(root, dir);
    const id = suffix ? name + "/" + suffix : name;
    dirs.set(dir, id);
    targets.set(id, targets.has(id) ? null : dir + "/");
  }

  function visit(file, text, link) {
    const dir = posix.dirname(file);
    const target = targets.get(dirs.get(dir));
    if (!target) throw Error("Go source needs an unambiguous go.mod in the inventory: " + file);
    let imports;
    try { imports = goImports(text); }
    catch (error) { throw Error(error.message + ": " + file); }
    if (!file.endsWith("_test.go")) {
      if (!sources.has(target)) sources.set(target, []);
      sources.get(target).push(file);
    }
    for (const [name, index] of imports) {
      const imported = targets.get(name);
      if (imported) link(imported, index);
    }
  }
  return { visit, sources };
}
