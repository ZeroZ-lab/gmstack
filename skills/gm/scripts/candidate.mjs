#!/usr/bin/env node
import { gitReadOptions } from "./git-read.mjs";
import { isLocalOutput } from "./local-output.mjs";
import { readSource } from "./source-file.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import crypto, { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readlinkSync, readSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function records(output) {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(output);
  return text ? text.slice(0, -1).split("\0") : [];
}

function hashFile(path, chunk, blob) {
  const hash = createHash("sha256");
  const fd = openSync(path, "r");
  try {
    let count;
    while ((count = readSync(fd, chunk)) > 0) {
      const bytes = chunk.subarray(0, count);
      hash.update(bytes);
      blob?.update(bytes);
    }
    return hash.digest();
  } finally {
    closeSync(fd);
  }
}

export function verificationRuntime() {
  return [process.platform, process.arch, process.version];
}

// One synchronous planning pass and its candidate share only raw digests
// and file identities. A later snapshot always creates a fresh reader.
export function planCandidate(root, inspect) {
  const cwd = realpathSync(root);
  const sources = new Map();
  function remember(path, stat, bytes) {
    const { dev, ino, mode, size, mtimeNs, ctimeNs } = stat;
    // Node 20 before 20.12 lacks the one-shot API.
    const digest = crypto.hash?.("sha256", bytes, "buffer") ?? createHash("sha256").update(bytes).digest();
    sources.set(path, { dev, ino, mode, size, mtimeNs, ctimeNs, digest });
  }
  const read = (file, limit) => readSource(file, limit, cwd, remember);
  const plan = inspect(read);
  return { plan, candidate: identify(root, undefined, sources) };
}

function unchanged(before, after) {
  return before.dev === after.dev && before.ino === after.ino && before.mode === after.mode &&
    before.size === after.size && before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs;
}

// Identify the Git candidate inspected by both pilots, including staged-only changes.
export function candidateId(root = process.cwd(), { profile } = {}) {
  return identify(root, profile);
}

function identify(root, profile, sources) {
  const portable = profile !== undefined;
  if (portable && (typeof profile !== "string" || !profile.trim())) {
    throw new Error("portable candidate requires a nonempty verification profile");
  }
  const cwd = realpathSync(root);
  const options = { cwd, maxBuffer: 128 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] };
  const git = (...args) => execFileSync("git", [...gitReadOptions, ...args], options);
  if (git("rev-parse", "--show-prefix").toString() !== "\n") {
    throw new Error("run from the Git worktree root");
  }
  const hash = createHash("sha256");
  // Length framing keeps file names, bytes, types and boundaries unambiguous.
  function field(value) {
    const size = Buffer.isBuffer(value) ? value.length : Buffer.byteLength(value);
    hash.update(String(size) + ":").update(value);
  }
  if (portable) {
    field("gmstack/candidate/portable-v1");
    for (const component of verificationRuntime()) field(component);
    field(profile);
  } else {
    const branch = spawnSync("git", ["symbolic-ref", "-q", "HEAD"], options);
    if (![0, 1].includes(branch.status)) throw new Error("cannot read the current branch");
    const head = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], options);
    if (head.status !== 0 && !(head.status === 1 && branch.status === 0)) throw new Error("cannot resolve HEAD");
    field("gmstack/candidate/v1");
    field(branch.stdout);
    field(head.stdout);
  }

  const staged = portable ? new Set(records(git(
    "diff", "--cached", "--ita-invisible-in-index", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "-z", "--"
  ))) : new Set();
  const objectFormat = staged.size ? git("rev-parse", "--show-object-format").toString().trim() : null;
  const index = new Map();
  const paths = new Set();
  for (const entry of records(git("ls-files", "--stage", "-z"))) {
    const split = entry.indexOf("\t");
    const [mode, oid, stage] = entry.slice(0, split).split(" ");
    if (stage !== "0" || mode === "160000") throw new Error("unmerged entries and submodules require a separate candidate check");
    const path = entry.slice(split + 1);
    if (portable) {
      if (staged.size) index.set(path, { mode, oid });
    } else {
      field("index");
      field(entry);
    }
    paths.add(path);
  }
  for (const path of staged) paths.add(path);
  for (const path of records(git("ls-files", "--others", "--exclude-standard", "-z"))) {
    if (isLocalOutput(path)) continue;
    if (path.endsWith("/")) throw new Error("nested repositories require a separate candidate check: " + path);
    paths.add(path);
  }

  const chunk = Buffer.allocUnsafe(64 * 1024);
  const checkedDirectories = new Set();
  function rejectStaged(path) {
    throw new Error("staged content differs from the worktree: " + path);
  }
  fileLoop: for (const path of [...paths].sort()) {
    const entry = index.get(path);
    if (!portable) {
      field("worktree");
      field(path);
    }
    // A replaced directory may be a symlink outside the checkout.
    let parent = cwd;
    for (const part of path.split("/").slice(0, -1)) {
      parent = join(parent, part);
      if (checkedDirectories.has(parent)) continue;
      const dir = lstatSync(parent, { throwIfNoEntry: false });
      if (!dir || !dir.isDirectory()) {
        if (entry) rejectStaged(path);
        if (!portable) field("deleted");
        continue fileLoop;
      }
      checkedDirectories.add(parent);
    }
    const file = join(cwd, path);
    const prior = sources?.get(path);
    const stat = lstatSync(file, { throwIfNoEntry: false, bigint: Boolean(prior) });
    if (!stat || stat.isDirectory()) {
      if (entry) rejectStaged(path);
      if (!portable) field(stat ? "directory" : "deleted");
      continue;
    }
    const symlink = stat.isSymbolicLink();
    const executable = Boolean(Number(stat.mode) & 0o111);
    if (!symlink && !stat.isFile()) throw new Error("unsupported candidate path: " + path);
    const link = symlink ? readlinkSync(file, { encoding: "buffer" }) : null;
    const mode = symlink ? "120000" : executable ? "100755" : "100644";
    if (staged.size && entry?.mode !== mode) rejectStaged(path);
    // Compare raw bytes against the staged blob so filters and index flags cannot hide differences.
    const blob = entry ? createHash(objectFormat).update(`blob ${link?.length ?? stat.size}\0`) : null;
    if (link) blob?.update(link);
    // The candidate walk still checks every parent, entry type and mode.
    // Reopen a changed file or any file needing a staged blob comparison.
    const reuse = !link && !blob && prior && unchanged(prior, stat);
    const bytes = link ?? (reuse ? prior.digest : hashFile(file, chunk, blob));
    if (blob && blob.digest("hex") !== entry.oid) rejectStaged(path);
    if (portable) {
      field("worktree");
      field(path);
    }
    field(symlink ? "symlink" : executable ? "executable" : "file");
    field(bytes);
  }
  return (portable ? "portable-v1:" : "sha256:") + hash.digest("hex");
}

const entrypoint = process.argv[1];
if (entrypoint && existsSync(entrypoint) && realpathSync(entrypoint) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const args = process.argv.slice(2);
    const root = args[0] === "--profile" ? undefined : args.shift();
    if (args.length === 0) console.log(candidateId(root));
    else if (args.length === 2 && args[0] === "--profile") console.log(candidateId(root, { profile: args[1] }));
    else throw new Error("usage: candidate.mjs [worktree-root] [--profile <verification-profile>]");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
