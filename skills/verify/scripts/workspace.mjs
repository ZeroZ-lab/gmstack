#!/usr/bin/env node
// Run only reviewed entries. Package checks cannot stand in for the root scan.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parseArgs } from "node:util";
import { command, latest, latestRecord, logName, recheck, reports, review, snapshot } from "./workspace-evidence.mjs";
import { inspectPackage } from "../../init/scripts/files.mjs";
import { pendingPackageProblem, reportProblem } from "./report.mjs";
import { digest, workspacePlan } from "./workspace-plan.mjs";

const usage = "workspace.mjs plan|run|check [--root dir] [--since commit] [--profile id] [--reuse]";
const store = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });

function runEntry(root, item) {
  const { path, policy, tier, deferred } = item;
  const dir = join(root, path);
  const result = { path, deferred, command: command(item) };
  try {
    const repo = inspectPackage(root);
    const filename = posix.join(path, "scripts/verify.sh");
    if (digest(repo.read(filename)) !== item.script) throw Error("Verify entry changed during run");
    const folder = posix.join(item.central ? "." : path, reports);
    const prior = new Set(repo.directory(folder) ? readdirSync(join(root, folder)) : []);
    const run = spawnSync("sh", result.command.slice(1), { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GMSTACK_WORKSPACE_RUNNING: "1" } });
    result.exit = run.status;
    if (run.error) throw run.error;
    if (run.signal) throw Error("Terminated by " + run.signal);
    const printed = run.stdout.match(/\nLog: ([^\r\n]+)\r?\n?$/)?.[1] ?? "";
    const name = posix.basename(printed);
    const expected = item.central ? join(root, reports, name) : posix.join(reports, name);
    if (printed !== expected) throw Error("Unexpected verification log path");
    if (!name || !logName.test(name) || prior.has(name)) throw Error("Missing fresh log");
    result.log = posix.join(folder, name);
    if (!repo.file(result.log)) throw Error("Missing regular log");
    const bytes = readFileSync(join(root, result.log));
    result.digest = digest(bytes);
    const problem = deferred ? pendingPackageProblem : reportProblem;
    const issue = problem(policy, run.stdout, tier) ?? problem(policy, bytes.toString("utf8"), tier);
    if (issue) throw Error(issue);
    if (run.status !== (deferred ? 3 : 0)) throw Error("Unexpected exit " + run.status);
  } catch (error) {
    result.problem = error.message;
  }
  return result;
}

function execute(root, current, options) {
  // Point at the new attempt before any checks. Interrupted runs and failed
  // retries cannot silently fall back to an earlier successful snapshot.
  mkdirSync(join(root, reports), { recursive: true, mode: 0o700 });
  const record = reports + "/workspace-" + randomUUID() + ".json";
  const temp = join(root, record + ".tmp");
  const pointer = join(root, latest);
  const old = lstatSync(pointer, { throwIfNoEntry: false });
  if (old && !old.isFile()) throw Error("Invalid workspace pointer");
  if (old) latestRecord(inspectPackage(root));
  store(temp, { record });
  renameSync(temp, pointer);
  const results = current.entries.map(entry => runEntry(root, entry));
  const data = { ...current, results, record, ok: results.every(result => !result.problem) };
  if (data.ok) {
    const issue = review(root, snapshot(root, options), data);
    if (issue) Object.assign(data, { ok: false, problem: issue });
  }
  const repo = inspectPackage(root);
  if (latestRecord(repo) !== record) throw Error("Newer verification started during this run");
  store(join(root, record), data);
  return data;
}

function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === "--help") return { usage };
  const { values } = parseArgs({ args, options: {
    root: { type: "string" }, since: { type: "string" }, profile: { type: "string" }, reuse: { type: "boolean" },
  } });
  if (!["plan", "run", "check"].includes(action) || values.root === "" || values.since === "" ||
      (values.profile !== undefined && !values.profile.trim()) || (values.reuse && (action !== "run" || !values.profile))) {
    throw Error(usage);
  }
  if (process.env.GMSTACK_WORKSPACE_RUNNING) throw Error("Recursive workspace invocation");
  const root = realpathSync(values.root ?? ".");
  if (action === "plan") return workspacePlan(root, values.since);
  const current = snapshot(root, values);
  if (action === "check" || values.reuse) {
    const cached = recheck(root, current, values);
    if (action === "check") return { ...cached, checked: true };
    if (cached.ok) return { ...cached, reused: true };
  }
  return execute(root, current, values);
}

try {
  const output = main();
  console.log(JSON.stringify(output));
  if (output.ok === false) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid workspace JSON" : error.message);
  process.exitCode = 2;
}
