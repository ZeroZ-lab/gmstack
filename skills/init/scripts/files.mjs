import { lstatSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { inspect } from "./inspect.mjs";

export function safePath(value) {
  if (typeof value !== "string" || !value.split("/").every(part => /^[A-Za-z0-9_][\w.-]*$/.test(part))) {
    throw new Error("Expected a relative module path, got " + JSON.stringify(value));
  }
  return value;
}

export function inspectPackage(root) {
  // join() would remove ".." lexically, even after a symlink. Never inspect
  // a different package from the one the caller selected on disk.
  const absolute = resolve(root);
  const requested = lstatSync(root, { bigint: true });
  const normalized = lstatSync(absolute, { bigint: true });
  if (requested.dev !== normalized.dev || requested.ino !== normalized.ino) {
    throw new Error("Ambiguous directory. Use the physical package path without symlink traversal.");
  }
  const repo = inspect(absolute);
  // Reject symlinks in every component before checking the final entry type.
  return { ...repo, file: name => repo.has(name) && lstatSync(join(absolute, name)).isFile() };
}

// A Git file is also a checkout boundary (linked worktrees and submodules).
// Inspect metadata only. Previewing a package must never run project tools.
export function repositoryRoot(root) {
  for (let dir = realpathSync(root); ; dir = dirname(dir)) {
    if (lstatSync(join(dir, ".git"), { throwIfNoEntry: false })) return dir;
    if (dir === dirname(dir)) return;
  }
}

export function repositoryScope(root, top = repositoryRoot(root)) {
  return !top ? "export" : top === realpathSync(root) ? "root" : "nested";
}
