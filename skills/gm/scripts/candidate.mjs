#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readlinkSync, readSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function records(output) {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(output);
  return text ? text.slice(0, -1).split("\0") : [];
}

function hashFile(path, chunk) {
  const hash = createHash("sha256");
  const fd = openSync(path, "r");
  try {
    let count;
    while ((count = readSync(fd, chunk)) > 0) hash.update(chunk.subarray(0, count));
    return hash.digest();
  } finally {
    closeSync(fd);
  }
}

// Identify the Git candidate inspected by both pilots, including staged-only changes.
export function candidateId(root = process.cwd()) {
  const cwd = realpathSync(root);
  const options = { cwd, maxBuffer: 128 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] };
  const git = (...args) => execFileSync("git", args, options);
  if (git("rev-parse", "--show-prefix").toString() !== "\n") {
    throw new Error("run from the Git worktree root");
  }
  const branch = spawnSync("git", ["symbolic-ref", "-q", "HEAD"], options);
  if (![0, 1].includes(branch.status)) throw new Error("cannot read the current branch");
  const head = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], options);
  if (head.status !== 0 && !(head.status === 1 && branch.status === 0)) throw new Error("cannot resolve HEAD");

  const hash = createHash("sha256");
  // Length framing keeps file names, bytes, types and boundaries unambiguous.
  function field(value) {
    const size = Buffer.isBuffer(value) ? value.length : Buffer.byteLength(value);
    hash.update(String(size) + ":").update(value);
  }
  field("gmstack/candidate/v1");
  field(branch.stdout);
  field(head.stdout);
  const paths = new Set();
  for (const entry of records(git("ls-files", "--stage", "-z"))) {
    const split = entry.indexOf("\t");
    const [mode, , stage] = entry.slice(0, split).split(" ");
    if (stage !== "0" || mode === "160000") throw new Error("unmerged entries and submodules require a separate candidate check");
    field("index");
    field(entry);
    paths.add(entry.slice(split + 1));
  }
  for (const path of records(git("ls-files", "--others", "--exclude-standard", "-z"))) {
    if (path.startsWith("reports/") || path.startsWith(".gm/trail/")) continue;
    if (path.endsWith("/")) throw new Error("nested repositories require a separate candidate check: " + path);
    paths.add(path);
  }

  const chunk = Buffer.allocUnsafe(64 * 1024);
  const checkedDirectories = new Set();
  fileLoop: for (const path of [...paths].sort()) {
    field("worktree");
    field(path);
    // A replaced directory may be a symlink outside the checkout.
    let parent = cwd;
    for (const part of path.split("/").slice(0, -1)) {
      parent = join(parent, part);
      if (checkedDirectories.has(parent)) continue;
      const dir = lstatSync(parent, { throwIfNoEntry: false });
      if (!dir || !dir.isDirectory()) {
        field("deleted");
        continue fileLoop;
      }
      checkedDirectories.add(parent);
    }
    const file = join(cwd, path);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) field("deleted");
    else if (stat.isDirectory()) field("directory");
    else if (stat.isSymbolicLink()) {
      field("symlink");
      field(readlinkSync(file, { encoding: "buffer" }));
    } else if (stat.isFile()) {
      field(stat.mode & 0o111 ? "executable" : "file");
      field(hashFile(file, chunk));
    } else throw new Error("unsupported candidate path: " + path);
  }
  return "sha256:" + hash.digest("hex");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length > 3) throw new Error("usage: candidate.mjs [worktree-root]");
    console.log(candidateId(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
