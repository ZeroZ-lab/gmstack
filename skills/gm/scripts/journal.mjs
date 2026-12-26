import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, readFileSync, linkSync, lstatSync, openSync, readSync, unlinkSync, writeFileSync } from "node:fs";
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
  if (execFileSync("git", ["ls-files", "--", ".gmstack/tasks"], { cwd: root }).length)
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

export function append(dir, event) {
  const temporary = join(dir, `.pending-${randomUUID()}`);
  const path = join(dir, `${String(event.revision).padStart(10, "0")}.json`);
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

export function scanLog(path, expected) {
  if (!lstatSync(path).isFile()) throw new Error("run log is not a regular file");
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(64 * 1024);
  const needle = expected === undefined ? null : Buffer.from(expected);
  let matched = needle === null;
  let tail = Buffer.alloc(0);
  const fd = openSync(path, "r");
  try {
    let count;
    while ((count = readSync(fd, buffer)) > 0) {
      const chunk = buffer.subarray(0, count);
      hash.update(chunk);
      if (!matched) {
        const window = Buffer.concat([tail, chunk]);
        matched = window.includes(needle);
        tail = window.subarray(Math.max(0, window.length - needle.length + 1));
      }
    }
  } finally {
    closeSync(fd);
  }
  return { hash: hash.digest("hex"), matched };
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
