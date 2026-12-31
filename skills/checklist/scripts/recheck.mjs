#!/usr/bin/env node
// Read-only citation triage. Never execute cited commands or fetch remote links.
import { gitReadOptions, hiddenIndexEntry } from "../../gm/scripts/git-read.mjs";
import { execFileSync } from "node:child_process";
import { closeSync, lstatSync, openSync, readFileSync, readSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isLocalOutput } from "../../gm/scripts/local-output.mjs";
import { sameFileVersion } from "../../gm/scripts/source-file.mjs";
import { scanLog } from "../../gm/scripts/journal.mjs";
import { inspectDelivery } from "../../verify/scripts/delivery-report.mjs";
import { analyzeChecklist } from "./checklist.mjs";

const usage = "recheck.mjs [--root worktree] [--max-age-days N] [--json]";
function fileAt(root, relative) {
  let path = root, info;
  for (const part of relative.replace(/^\.\//, "").split("/")) {
    if (!part || part === "." || part === ".." || /^\.git$/i.test(part) || /[\\:\x00-\x1f]/.test(part)) {
      return { issue: "unsafe_path" };
    }
    path = join(path, part);
    info = lstatSync(path, { throwIfNoEntry: false, bigint: true });
    if (!info) return { issue: "missing" };
    if (info.isSymbolicLink()) return { issue: "unsafe_path" };
  }
  if (!info.isFile()) return { issue: "unsafe_path" };
  return { path, info };
}

function revisions(root, days) {
  const git = (...args) => execFileSync("git", [...gitReadOptions, ...args],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  const cache = new Map();
  const cutoff = days === undefined ? null : Date.now() - Number(days) * 86400000;
  const tracked = new Set();
  const inputs = text => text.split("\0").some(name => name && name !== "CHECKLIST.md");
  const diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "-z", "--ignore-submodules=none"];
  let head, dirty, uncertain;
  try {
    if (git("rev-parse", "--show-prefix") !== "\n") throw Error();
    head = git("rev-parse", "--verify", "HEAD").trim();
    dirty = inputs(git(...diff, "--cached", "HEAD", "--")) || inputs(git(...diff, "--")) ||
      inputs(git("ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(p => !isLocalOutput(p)).join("\0"));
    uncertain = false;
    for (const line of git("ls-files", "-v", "-z").split("\0")) {
      if (hiddenIndexEntry(line)) uncertain = true;
      if (line) tracked.add(line.slice(2));
    }
  } catch { uncertain = true; }

  function commit(id) {
    if (cache.has(id)) return cache.get(id);
    const issues = [];
    try {
      const revision = git("rev-parse", "--verify", "--end-of-options", id + "^{commit}").trim();
      if (!revision.startsWith(id.toLowerCase())) throw Error();
      if (revision !== head) {
        try { git("merge-base", "--is-ancestor", revision, head); }
        catch { issues.push("different_history"); }
        if (inputs(git(...diff, revision, head, "--"))) issues.push("inputs_changed");
      }
      if (cutoff && Number(git("show", "-s", "--format=%ct", revision)) * 1000 < cutoff) issues.push("expired");
    } catch { issues.push("unknown_commit"); }
    cache.set(id, issues);
    return issues;
  }

  function checkRevision(text) {
    const tokens = text.split(/[\s·(),;]+/);
    const commits = tokens.filter(word => /^[a-f0-9]{7,40}$/i.test(word));
    const issues = [];
    if (uncertain) issues.push("unverified_worktree");
    if (dirty) issues.push("inputs_changed");
    if (!commits.length) issues.push("date_only");
    if (commits.length > 1) issues.push("ambiguous_revision");
    for (const id of commits) issues.push(...commit(id));
    for (const date of tokens.filter(word => /^\d{4}-\d{2}-\d{2}$/.test(word))) {
      const time = Date.parse(date);
      if (time > Date.now()) issues.push("future_date");
      if (cutoff && time + 86400000 <= cutoff) issues.push("expired");
    }
    return issues;
  }
  return { checkRevision, tracked };
}

// Keep a single version of each file for this audit. Recheck the path even
// for identical citations so replacements invalidate all prior observations.
function observations({ path, info }, files) {
  const prior = files.get(path);
  if (prior && sameFileVersion(prior.info, info)) return prior;
  const state = { info, lines: 1, offset: 0 };
  files.set(path, state);
  return state;
}

// Read only as far as the highest requested line. Resume there for other
// citations of the same source, without retaining any of its contents.
function hasLine({ path, info }, number, state) {
  const size = Number(info.size);
  if (!Number.isSafeInteger(size)) throw Error("Source exceeds addressable range");
  if (!Number.isSafeInteger(number) || number > size) return false;
  if (number <= state.lines) return true;
  if (state.offset >= size) return false;
  const buffer = Buffer.allocUnsafe(64 * 1024);
  const fd = openSync(path, "r");
  try {
    while (state.lines < number && state.offset < size) {
      const n = readSync(fd, buffer, 0, Math.min(buffer.length, size - state.offset), state.offset);
      if (!n) throw Error("Source changed during citation check");
      // A trailing LF ends a line without starting an additional empty one.
      for (let i = 0; i < n; i++) {
        if (buffer[i] === 10 && state.offset + i + 1 < size) state.lines++;
      }
      state.offset += n;
    }
  } finally {
    closeSync(fd);
  }
  return number <= state.lines;
}

function citation(root, text, tier, tracked, files) {
  if (/\bhttps?:\/\/|\bPR\s+#[1-9]/i.test(text)) return "remote_review";
  const fields = text.split("·").map(field => field.trim());
  const index = fields.findIndex(field => /^exit\s*=\s*0$/i.test(field));
  const command = index > 0 && fields[index - 1];
  const references = [...text.matchAll(/(?:^|[\s·(\[])(?=[^\s:]*\p{L})([\p{L}\d_./\\-]+):([1-9]\d*)(?:-(\d+))?\b/gu)];
  const [line] = references;
  if ((!command && references.length > 1) || fields.filter(field => /^exit\s*=/i.test(field)).length > 1) {
    return "ambiguous_reference";
  }
  if (!command && !line) return "manual_review";
  const path = command ? fields[index + 1] : line[1];
  if (!path) return "missing_log";
  const file = fileAt(root, path);
  if (file.issue === "missing") return command ? "missing_log" : "missing_file";
  if (file.issue) return file.issue;
  if (!file.info.size) return command ? "empty_log" : "missing_line";
  const state = observations(file, files);
  if (!command) {
    if (!tracked.has(path.replace(/^\.\//, ""))) return "untracked_reference";
    const first = Number(line[2]), last = Number(line[3] ?? line[2]);
    if (last < first || !hasLine(file, last, state)) return "missing_line";
  } else {
    const digests = fields.filter(value => /^sha256:/i.test(value));
    if (digests.length > 1 || (digests.length && !/^sha256:[0-9a-f]{64}$/i.test(digests[0]))) return "invalid_digest";
    // Recognize the documented quoted paths and variable without evaluating a shell.
    const invocation = command.replace(/["']/g, "");
    const workspace = /(?:^|[\s/])(?:workspace\.mjs|\$workspace|\$\{workspace\})\s+run(?:\s|$)/.test(invocation);
    const managed = workspace || /(?:^|\s)(?:\.\/)?scripts\/verify\.sh(?:\s|$)/.test(invocation);
    const digest = digests.length > 0;
    if (!managed && !digest) return;
    // Only ordinary log hashes are shared across different citations. Managed
    // checks also depend on the invocation, policy and workspace reports.
    let result = managed ? state.reports?.get(text) : state.log;
    if (!result) {
      result = managed ? inspectDelivery(root, file.path, { tier, requireWorkspace: workspace, digest }) :
        scanLog(file.path);
      if (!sameFileVersion(file.info, lstatSync(file.path, { bigint: true }))) throw Error("Log changed during scan");
      if (managed) (state.reports ??= new Map()).set(text, result);
      else state.log = { hash: result.hash };
    }
    if (digest && "sha256:" + result.hash !== digests[0].toLowerCase()) return "changed_log";
    if (result.problem) return "invalid_report";
  }
}

function audit(root, days) {
  const input = fileAt(root, "CHECKLIST.md");
  if (input.issue) throw Error("Expected a regular root CHECKLIST.md");
  const list = analyzeChecklist(readFileSync(input.path, "utf8"));
  const { checkRevision, tracked } = revisions(root, days);
  const files = new Map();
  const rows = list.rows.filter(row => row.status === "PASS").map(({ id, line, evidence }) => {
    const text = evidence.replaceAll("`", "").trim();
    const issues = checkRevision(text);
    try {
      const reference = citation(root, text, list.tier, tracked, files);
      if (reference) issues.push(reference);
    } catch { issues.push("unreadable"); }
    return { id, line, reasons: [...new Set(issues)] };
  });
  return { formatProblems: list.problems.length, rows, flagged: rows.filter(row => row.reasons.length).length };
}

try {
  const { values } = parseArgs({ options: {
    root: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean" }, "max-age-days": { type: "string" },
  } });
  const days = values["max-age-days"];
  if (days !== undefined && !/^[1-9]\d{0,5}$/.test(days)) throw Error(usage);
  if (values.help) console.log(usage);
  else {
    const result = audit(realpathSync(values.root ?? "."), days);
    if (values.json) console.log(JSON.stringify(result));
    else {
      console.log(result.rows.length + " PASS citations, " + result.flagged + " need follow-up, " +
        result.formatProblems + " format problems. Confirm coverage and approvals independently.");
      for (const row of result.rows) if (row.reasons.length) console.log(row.id, row.line, row.reasons.join(", "));
    }
    if (result.flagged || result.formatProblems) process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
