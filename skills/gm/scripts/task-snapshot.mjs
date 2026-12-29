import { gitReadOptions, hiddenIndexEntry } from "./git-read.mjs";
import { isLocalOutput } from "./local-output.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { scanLog } from "./journal.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");

// Never follow a replaced directory into files outside the worktree.
function content(root, path) {
  let file = root;
  const parts = path.split("/");
  for (const [i, part] of parts.entries()) {
    file = join(file, part);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return "missing";
    if (i < parts.length - 1) {
      if (!stat.isDirectory()) return "missing";
    } else if (stat.isSymbolicLink()) return "link:" + hash(readlinkSync(file, { encoding: "buffer" }));
    // Git reports the deleted file and each replacement child separately.
    else if (stat.isDirectory() && !path.endsWith("/") && !lstatSync(join(file, ".git"), { throwIfNoEntry: false })) return "missing";
    else if (stat.isFile()) return (stat.mode & 0o111) + ":" + scanLog(file).hash;
    else throw new Error("unsupported changed path: " + path);
  }
}

// Inspect Git deltas, not the contents of every tracked file on every checkpoint.
export function snapshot(root, start, indexModes) {
  const git = (...args) => execFileSync("git", [...gitReadOptions, ...args], {
    cwd: root, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 128 * 1024 * 1024,
  });
  const paths = (...args) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
    .decode(git(...args)).split("\0").slice(0, -1);
  const branch = git("branch", "--show-current").toString().trimEnd();
  const head = git("rev-parse", "--verify", "HEAD").toString().trim();
  const base = start?.base ?? head;
  if (paths("ls-files", "-v", "-z").some(hiddenIndexEntry)) {
    throw Error("Cannot verify the task with assume-unchanged or skip-worktree paths. Inspect git ls-files -v.");
  }
  const files = new Map();
  const diff = ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=none", "-z"];
  for (const [kind, args] of [["commit", [base, head]], ["index", ["--cached", base]]]) {
    if (kind === "commit" && base === head) continue;
    const fields = paths(...diff, "--raw", "--no-abbrev", ...args, "--");
    for (let i = 0; i < fields.length; i += 2) {
      const path = fields[i + 1];
      if (fields[i].endsWith(" U") || /^(?::160000|:\d+ 160000) /.test(fields[i]))
        throw new Error("resolve merge or submodule changes separately");
      files.set(path, (files.get(path) ?? "") + kind + fields[i]);
    }
  }
  // Reconciliation needs the preimage mode of each tracked worktree edit.
  // Read it from the same NUL-delimited diff, without a pathspec per file.
  const record = path => files.set(path, (files.get(path) ?? "") + "work:" + content(root, path));
  if (indexModes) {
    const fields = paths(...diff, "--raw", "--");
    for (let i = 0; i < fields.length; i += 2) {
      const mode = fields[i].slice(1, 7);
      const path = fields[i + 1];
      if (mode === "100644" || mode === "100755") indexModes.set(path, parseInt(mode, 8) & 0o111);
      record(path);
    }
  } else {
    for (const path of paths(...diff, "--name-only", "--")) record(path);
  }
  for (const path of paths("ls-files", "--others", "--exclude-standard", "-z")) {
    if (!isLocalOutput(path)) record(path);
  }
  const entries = [...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const fingerprint = hash(JSON.stringify([branch, head, entries]));
  if (!start) return { base, branch, entries, fingerprint };
  const original = new Map(start.entries);
  const changed = [...new Set([...original.keys(), ...files.keys()])].filter(path => original.get(path) !== files.get(path));
  return { branchChanged: branch !== start.branch, fingerprint, changed };
}

// Only pin regular worktree content. Index entries, deletions, links, mode
// changes and new untracked paths need separate ownership review.
export function pinExternal(root, previous, paths, fingerprint) {
  const modes = new Map();
  const now = snapshot(root, undefined, modes);
  if (now.base !== previous.initial.base || now.fingerprint !== fingerprint) return;
  const workMode = value => /^work:(\d+):[0-9a-f]{64}$/.exec(value)?.[1];
  const current = new Map(now.entries);
  const external = new Map(previous.external);
  const prior = new Map([...previous.initial.entries, ...external]);
  for (const path of paths) {
    const value = current.get(path);
    const expected = prior.has(path) ? workMode(prior.get(path)) : modes.get(path);
    if (expected === undefined || workMode(value) !== String(expected)) return;
    external.set(path, value);
  }
  return [...external];
}
