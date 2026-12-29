#!/usr/bin/env node
// Run only reviewed entries. Package checks cannot stand in for the root scan.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parseArgs } from "node:util";
import { command, latest, latestRecord, logName, recheck, reports, review, snapshot } from "./workspace-evidence.mjs";
import { inspectMetadata } from "../../init/scripts/files.mjs";
import { readReport, workspaceReportLimit } from "./log-reader.mjs";
import { pendingPackageProblem, reportProblem } from "./report.mjs";
import { digest, discoverWorkspace, workspacePlan } from "./workspace-plan.mjs";

const usage = "workspace.mjs discover [--root dir] | plan|run|check [--root dir] [--since commit] [--jobs N] [--profile id] [--reuse]";
function store(file, data) {
  const json = JSON.stringify(data, null, 2) + "\n";
  // Do not claim success for a record that check and --reuse cannot read.
  if (Buffer.byteLength(json) > workspaceReportLimit) throw Error("Workspace report exceeds 16 MiB");
  writeFileSync(file, json, { flag: "wx", mode: 0o600 });
}

// The entry writes command output to its own log. Bound captured console output
// and keep ordinary nonzero exits (including PENDING) available for inspection.
function launch(dir, args) {
  return new Promise((resolve, reject) => {
    const child = execFile("sh", args, { cwd: dir, encoding: "utf8", maxBuffer: 1024 * 1024,
      env: { ...process.env, GMSTACK_WORKSPACE_RUNNING: "1" } }, (error, stdout) => {
      if (error?.signal) reject(Error("Terminated by " + error.signal));
      else if (error && !Number.isInteger(error.code)) reject(Error("Verification process error: " + error.code));
      else resolve({ status: error?.code ?? 0, stdout });
    });
    child.stdin?.end();
  });
}

async function runEntry(root, item, sharedLogs) {
  const { path, policy, tier, deferred } = item;
  const dir = join(root, path);
  const result = { path, deferred, command: command(item) };
  try {
    const repo = inspectMetadata(root);
    const filename = posix.join(path, "scripts/verify.sh");
    if (digest(repo.read(filename)) !== item.script) throw Error("Verify entry changed during run");
    const folder = posix.join(item.central ? "." : path, reports);
    // Canonical entries create logs exclusively. Inventory their shared directory
    // once, while retaining a fresh pre-run listing for custom and legacy entries.
    const prior = item.builtin && folder === reports ? sharedLogs :
      new Set(repo.directory(folder) ? readdirSync(join(root, folder)) : []);
    const run = await launch(dir, result.command.slice(1));
    result.exit = run.status;
    const printed = run.stdout.match(/\nLog: ([^\r\n]+)\r?\n?$/)?.[1] ?? "";
    const name = posix.basename(printed);
    const expected = item.central ? join(root, reports, name) : posix.join(reports, name);
    if (printed !== expected) throw Error("Unexpected verification log path");
    if (!name || !logName.test(name) || prior.has(name)) throw Error("Missing fresh log");
    if (folder === reports) sharedLogs.add(name);
    result.log = posix.join(folder, name);
    if (!repo.file(result.log)) throw Error("Missing regular log");
    const report = readReport(join(root, result.log));
    result.digest = report.hash;
    const problem = deferred ? pendingPackageProblem : reportProblem;
    const issue = problem(policy, run.stdout, tier) ?? report.problem ?? problem(policy, report.output, tier);
    if (issue) throw Error(issue);
    if (run.status !== (deferred ? 3 : 0)) throw Error("Unexpected exit " + run.status);
  } catch (error) {
    result.problem = error.message;
  }
  return result;
}

async function runEntries(root, { entries, dependencies, jobs = 1 }) {
  const sharedLogs = new Set(readdirSync(join(root, reports)));
  const run = item => runEntry(root, item, sharedLogs);
  if (jobs === 1) {
    const results = [];
    for (const item of entries) results.push(await run(item));
    return results;
  }

  // The plan is topologically sorted. Only selected prerequisites have promises.
  // Wait outside the pool so a consumer can never occupy its dependency's slot.
  const finished = new Map();
  const waiting = [];
  let available = jobs, next = 0;
  async function schedule(item) {
    await Promise.all(dependencies[item.path].map(path => finished.get(path)));
    if (available) available--;
    else await new Promise(resolve => waiting.push(resolve));
    try {
      return await run(item);
    } finally {
      if (next < waiting.length) waiting[next++]();
      else available++;
    }
  }
  for (const item of entries.slice(0, -1)) finished.set(item.path, schedule(item));
  // Collect failures in plan order. The root scan is the last operation even
  // after package failures and never runs alongside a writer.
  const results = await Promise.all(finished.values());
  results.push(await run(entries.at(-1)));
  return results;
}

async function execute(root, current, options) {
  // Point at the new attempt before any checks. Interrupted runs and failed
  // retries cannot silently fall back to an earlier successful snapshot.
  mkdirSync(join(root, reports), { recursive: true, mode: 0o700 });
  const record = reports + "/workspace-" + randomUUID() + ".json";
  const temp = join(root, record + ".tmp");
  const pointer = join(root, latest);
  const old = lstatSync(pointer, { throwIfNoEntry: false });
  if (old && !old.isFile()) throw Error("Invalid workspace pointer");
  if (old) latestRecord(inspectMetadata(root));
  store(temp, { record });
  renameSync(temp, pointer);
  const results = await runEntries(root, current);
  const data = { ...current, results, record, ok: results.every(result => !result.problem) };
  if (data.ok) {
    const issue = review(root, snapshot(root, options), data);
    if (issue) Object.assign(data, { ok: false, problem: issue });
  }
  const repo = inspectMetadata(root);
  if (latestRecord(repo) !== record) throw Error("Newer verification started during this run");
  store(join(root, record), data);
  return data;
}

function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === "--help") return {
    usage,
    discover: "Preview a workspace draft from Git-visible verification entries. Review unmapped and custom paths.",
    plan: "Show affected checks without running them. Use --since for incremental planning.",
    run: "Run reviewed entries and the root scan. Reuse requires an explicit verification profile.",
    check: "Validate the latest matching attempt and its logs without launching project commands.",
  };
  const { values } = parseArgs({ args, options: {
    root: { type: "string" }, since: { type: "string" }, jobs: { type: "string" },
    profile: { type: "string" }, reuse: { type: "boolean" },
  } });
  if (!["discover", "plan", "run", "check"].includes(action) ||
      (action === "discover" && Object.keys(values).some(key => key !== "root")) ||
      values.root === "" || values.since === "" ||
      (values.profile !== undefined && !values.profile.trim()) || (values.reuse && (action !== "run" || !values.profile))) {
    throw Error(usage);
  }
  if (values.jobs !== undefined) {
    if (!/^[1-9]\d*$/.test(values.jobs)) throw Error("Expected a positive --jobs count");
    values.jobs = Number(values.jobs);
  }
  if (process.env.GMSTACK_WORKSPACE_RUNNING) throw Error("Recursive workspace invocation");
  const root = realpathSync(values.root ?? ".");
  if (action === "discover") return discoverWorkspace(root);
  if (action === "plan") return workspacePlan(root, values.since, values.jobs);
  const current = snapshot(root, values);
  if (action === "check" || values.reuse) {
    const cached = recheck(root, current, values);
    if (action === "check") return { ...cached, checked: true };
    if (cached.ok) return { ...cached, reused: true };
  }
  return execute(root, current, values);
}

try {
  const output = await main();
  console.log(JSON.stringify(output));
  if (output.ok === false) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid workspace JSON" : error.message);
  process.exitCode = 2;
}
