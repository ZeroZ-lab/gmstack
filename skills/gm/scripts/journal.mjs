import { gitReadOptions } from "./git-read.mjs";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, readFileSync, linkSync, lstatSync, openSync, opendirSync, readSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Resolve only real, untracked directories in this worktree. Reads create nothing.
export function taskDirectory(root, ...parts) {
  let dir = root;
  for (const part of [".gmstack", "tasks", ...parts]) {
    dir = join(dir, part);
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat?.isFile() && dir === join(root, ".gmstack", "tasks"))
      throw new Error(".gmstack/tasks is reserved for journals. Preserve the existing file. Write manual notes under .gmstack/reports/.");
    if (stat && !stat.isDirectory()) throw new Error("invalid task directory: " + dir);
  }
  if (execFileSync("git", [...gitReadOptions, "ls-files", "--", ".gmstack/tasks"], { cwd: root }).length)
    throw new Error("task storage must be untracked");
  return dir;
}

export function prepareTasks(root) {
  const dir = taskDirectory(root);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ignore = join(dir, ".gitignore");
  try {
    writeFileSync(ignore, "*\n", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  if (!lstatSync(ignore).isFile() || readFileSync(ignore, "utf8").trim() !== "*")
    throw new Error("expected a single * in .gmstack/tasks/.gitignore");
}

// Only complete, atomically published revision names participate. A
// contiguous set of N distinct nonnegative numbers ends at N - 1.
export function lastRevision(dir) {
  let handle;
  try {
    handle = opendirSync(dir);
  } catch (error) {
    if (error.code === "ENOENT") return -1;
    throw error;
  }
  let count = 0, last = -1;
  try {
    while (true) {
      const entry = handle.readSync();
      if (!entry) break;
      if (!/^\d{10}\.json$/.test(entry.name)) continue;
      count++;
      last = Math.max(last, Number(entry.name.slice(0, 10)));
    }
  } finally {
    handle.closeSync();
  }
  if (last !== count - 1) throw Error("invalid checkpoint history: missing revision");
  return last;
}

export function revisionFile(dir, revision) {
  return join(dir, String(revision).padStart(10, "0") + ".json");
}

export function append(dir, event) {
  const temporary = join(dir, `.pending-${randomUUID()}`);
  const path = revisionFile(dir, event.revision);
  writeFileSync(temporary, JSON.stringify(event), { flag: "wx", mode: 0o600 });
  try {
    // Publishing a fully written revision never replaces an earlier writer's record.
    linkSync(temporary, path);
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  } finally {
    unlinkSync(temporary);
  }
}

// A visitor may inspect each chunk synchronously. The buffer is reused on
// the next read. Supplied buffers and regular files follow the same parser.
export function scanLog(source, expected, { visit, digest = true } = {}) {
  const hash = digest ? createHash("sha256") : null;
  const size = 64 * 1024;
  const needle = expected === undefined ? null : Buffer.from(expected);
  const overlap = needle?.length ? needle.length - 1 : 0;
  let matched = needle === null;
  // Only the marker search sees the overlap. Hash and visit new bytes once.
  function consume(bytes, kept) {
    const chunk = kept ? bytes.subarray(kept) : bytes;
    hash?.update(chunk);
    if (!matched) matched = bytes.includes(needle);
    visit?.(chunk);
  }
  if (Buffer.isBuffer(source)) {
    for (let start = 0; start < source.length; start += size) {
      const kept = matched ? 0 : Math.min(start, overlap);
      consume(source.subarray(start - kept, start + size), kept);
    }
  } else {
    if (!lstatSync(source).isFile()) throw new Error("run log is not a regular file");
    const buffer = Buffer.allocUnsafe(size + overlap);
    const fd = openSync(source, "r");
    try {
      let count, kept = 0;
      while ((count = readSync(fd, buffer, kept, size)) > 0) {
        const bytes = buffer.subarray(0, kept + count);
        consume(bytes, kept);
        kept = matched ? 0 : Math.min(bytes.length, overlap);
        if (kept) bytes.copyWithin(0, bytes.length - kept);
      }
    } finally {
      closeSync(fd);
    }
  }
  return { hash: hash?.digest("hex"), matched };
}

export function validLog(event) {
  try {
    return scanLog(event.log).hash === event.logSha256;
  } catch {
    return false;
  }
}

export function runLogged(dir, root, command) {
  const log = join(dir, `run-${randomUUID()}.log`);
  const fd = openSync(log, "wx", 0o600);
  let result;
  try {
    result = spawnSync(command[0], command.slice(1), { cwd: root, stdio: ["ignore", fd, fd], shell: false });
    if (result.error) writeFileSync(fd, `${result.error.message}\n`);
  } finally {
    closeSync(fd);
  }
  return { log, result };
}
