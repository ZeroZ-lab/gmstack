import { join, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { planCandidate, verificationRuntime } from "../../gm/scripts/candidate.mjs";
import { inspectMetadata } from "../../init/scripts/files.mjs";
import { readReport, readWorkspaceReport } from "./log-reader.mjs";
import { pendingPackageProblem, reportProblem } from "./report.mjs";
import { digest, workspacePlan } from "./workspace-plan.mjs";

export const reports = ".gmstack/reports";
export const latest = reports + "/workspace-latest.json";
export const logName = /^verify-\d{8}T\d{6}Z-\d+\.log$/;
export function command(item) {
  const args = ["sh", "scripts/verify.sh"];
  if (item.central) args.push(item.deferred ? "--workspace-package" : "--workspace-log");
  return args;
}

function validate(root, item, result) {
  const { path, policy, tier, deferred } = item;
  if (typeof result.log !== "string" || Object.keys(result).some(key =>
      !["path", "deferred", "command", "exit", "log", "digest"].includes(key))) return "Invalid result";
  const name = posix.basename(result.log);
  const log = posix.join(item.central ? "." : path, reports, name);
  if (!isDeepStrictEqual(result.command, command(item)) ||
      result.path !== path || result.log !== log || !logName.test(name) ||
      result.deferred !== deferred || result.exit !== (deferred ? 3 : 0)) return "Unexpected package result";
  if (!inspectMetadata(root).file(log)) return "Missing regular log for " + path;
  const report = readReport(join(root, log));
  if (report.hash !== result.digest) return "Log changed for " + path;
  const problem = deferred ? pendingPackageProblem : reportProblem;
  return report.problem ?? problem(policy, report.output, tier);
}

export function snapshot(root, options) {
  const { plan, candidate } = planCandidate(root, read => workspacePlan(root, options.since, options.jobs, read));
  return { version: 1, runtime: verificationRuntime(), profile: options.profile ?? null,
    worktree: digest(root), candidate, ...plan };
}

export function review(root, current, data) {
  const { results, ok, record, ...identity } = data;
  if (ok !== true) return "Latest verification did not pass";
  if (!isDeepStrictEqual(identity, current)) {
    const changes = Object.keys(current).filter(key => !isDeepStrictEqual(identity[key], current[key]));
    // Also explain optional fields that disappeared, without printing
    // arbitrary extra keys from an untrusted record.
    for (const key of ["jobs", "localInputs"]) {
      if (identity[key] !== undefined && current[key] === undefined) changes.push(key);
    }
    if (!changes.length) return "Unexpected fields in workspace record";
    return "Changed verification inputs: " + changes.join(", ");
  }
  if (!Array.isArray(results) || results.length !== current.entries.length) return "Incomplete results";
  if (new Set(results.map(row => row?.log)).size !== results.length) return "Duplicate package log";
  for (const [index, item] of current.entries.entries()) {
    const result = results[index];
    if (!result || typeof result !== "object") return "Missing result for " + item.path;
    const issue = result.problem || validate(root, item, result);
    if (issue) return item.path + ": " + issue;
  }
}

export function latestRecord(repo) {
  const pointer = JSON.parse(repo.read(latest));
  if (typeof pointer?.record !== "string" || Object.keys(pointer).length !== 1 ||
      !/^\.gmstack\/reports\/workspace-[0-9a-f-]{36}\.json$/.test(pointer.record)) {
    throw Error("Invalid workspace pointer");
  }
  return pointer.record;
}

export function recheck(root, current, options) {
  try {
    const repo = inspectMetadata(root);
    const record = latestRecord(repo);
    if (!repo.file(record)) throw Error("Missing workspace record");
    const report = readWorkspaceReport(join(root, record));
    if (report.problem) throw Error(report.problem);
    const data = JSON.parse(report.output);
    if (data.record !== record) throw Error("Record mismatch");
    const issue = review(root, current, data);
    if (issue) throw Error(issue);
    if (!isDeepStrictEqual(current, snapshot(root, options))) throw Error("Candidate changed during recheck");
    if (latestRecord(repo) !== record) throw Error("Newer verification started");
    return data;
  } catch (error) {
    return { ok: false, problem: error instanceof SyntaxError ? "Invalid evidence" : error.message };
  }
}

// A direct package report, a plan, a read-only check or a partial run cannot
// establish delivery. Bind the supplied output to the latest complete attempt.
export function workspaceReportProblem(root, output, { profile, tier } = {}) {
  let parsed;
  try { parsed = JSON.parse(output); }
  catch { return "Expected full workspace verification JSON"; }
  if (parsed?.mode !== "full" || parsed.ok !== true || parsed.checked) return "Expected a passing full workspace run";
  const { reused, ...observed } = parsed;
  if (observed.profile !== null && (typeof observed.profile !== "string" || !observed.profile.trim())) {
    return "Invalid workspace profile";
  }
  if (profile !== undefined && observed.profile !== profile) return "Workspace verification profile mismatch";
  if (reused !== undefined && (reused !== true || !observed.profile)) return "Invalid workspace reuse";
  try {
    const options = { profile: observed.profile, jobs: observed.jobs };
    const current = snapshot(root, options);
    if (tier && current.entries.at(-1).tier !== tier) return "Workspace verification tier mismatch";
    const latest = recheck(root, current, options);
    if (!latest.ok) return latest.problem;
    if (!isDeepStrictEqual(observed, latest)) return "Output differs from latest workspace run";
  } catch (error) {
    return error instanceof SyntaxError ? "Invalid workspace JSON" : error.message;
  }
}
