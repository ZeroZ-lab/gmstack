#!/usr/bin/env node
import { isLocalOutput } from "../../gm/scripts/local-output.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { check as checkPlaybooks } from "../../gm/scripts/check-playbooks.mjs";
import { candidateId } from "../../gm/scripts/candidate.mjs";
import { analyzeReleaseChecklist } from "./checklist.mjs";
import { projectPolicy, reportProblem } from "../../verify/scripts/report.mjs";

const USAGE = "usage: gate.mjs [--json] [--root <worktree-root>] [--evidence <trusted-evidence.json>] [--profile <id> --review-context <id>]";
const SHA256 = /^sha256:[0-9a-f]{64}$/;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = (value) => typeof value === "string" && Boolean(value.trim());
const trustedSource = (source) => ["host", "ci"].includes(source?.kind) && nonempty(source?.reference);
const identity = (value) => value.trim().toLowerCase();
const digest = (data) => "sha256:" + createHash("sha256").update(data).digest("hex");

function readEvidence(evidencePath) {
  const stat = lstatSync(evidencePath, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile()) throw new Error("The supplied evidence path must be a regular file");
  const evidence = JSON.parse(readFileSync(evidencePath, "utf8"));
  if (!record(evidence) || evidence.version !== 1) throw new Error("Expected a version 1 gate evidence object");
  return evidence;
}

function checkVerification(verify, candidate, evidenceDir, block, { profile, root, tier }) {
  if (!record(verify) || !trustedSource(verify.source)) {
    block("VERIFY", "A verify record from the trusted host or CI is required");
    return;
  }
  if (verify.candidate !== candidate) block("VERIFY", "Verify covered a different candidate");
  if (profile !== undefined && verify.profile !== profile) {
    block("VERIFY", "Verify must reference the expected verification profile");
  }
  if (!nonempty(verify.runId) || !Array.isArray(verify.command) || !nonempty(verify.command[0]) ||
      !verify.command.every((arg) => typeof arg === "string")) {
    block("VERIFY", "Verify must identify the observed run and its command arguments");
  }
  if (verify.exitCode !== 0) {
    block("VERIFY", Number.isInteger(verify.exitCode) ? `Verify exited ${verify.exitCode}` : "Verify has no observed exit code");
  }
  if (!nonempty(verify.log?.path) || !SHA256.test(verify.log?.digest ?? "")) {
    block("VERIFY", "Verify requires a log path and SHA-256 digest");
    return;
  }
  const path = resolve(evidenceDir, verify.log.path);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) {
    block("VERIFY", "The recorded verify log is missing or is not a regular file");
    return;
  }
  if (!stat.size) block("VERIFY", "The recorded verify log is empty");
  const bytes = readFileSync(path);
  if (digest(bytes) !== verify.log.digest) {
    block("VERIFY", "The verify log differs from the recorded digest");
    return;
  }
  const policy = projectPolicy(root);
  const issue = policy && reportProblem(policy, bytes.toString("utf8"), tier);
  if (issue) block("GATE-03", issue);
}

function checkReview(review, verify, candidate, blockingIds, block, target) {
  if (!record(review) || !trustedSource(review.source)) {
    block("REVIEW", "An independent review record from the trusted host or CI is required");
    return;
  }
  if (review.candidate !== candidate) block("REVIEW", "Independent review covered a different candidate");
  if (target) {
    if (!target.commit || review.commit !== target.commit) {
      block("REVIEW", "Independent review must reference the current release commit");
    }
    if (review.context !== target.context) {
      block("REVIEW", "Independent review must reference the expected review context");
    }
  }
  if (!nonempty(review.verifyRunId) || review.verifyRunId !== verify?.runId ||
      !SHA256.test(review.verifyLogDigest ?? "") || review.verifyLogDigest !== verify?.log?.digest) {
    block("REVIEW", "Independent review must reference the current verify run");
  }
  const people = review.identities;
  if (!nonempty(people?.source) || !nonempty(people?.reviewer) || !Array.isArray(people?.authors) ||
      !people.authors.length || !people.authors.every(nonempty)) {
    block("REVIEW", "Independent review requires host-sourced reviewer and author identities");
  } else if (people.authors.some((author) => identity(author) === identity(people.reviewer))) {
    block("REVIEW", "The reviewer is one of the candidate authors");
  }
  if (review.verdict !== "pass" || !Array.isArray(review.blockingFindings) || review.blockingFindings.length !== 0) {
    block("REVIEW", "Independent review must pass with no open blocking findings");
  }
  for (const id of blockingIds) {
    const checked = review.gates?.[id];
    if (checked?.verdict !== "pass" || !nonempty(checked?.reference)) {
      block(id, "Independent review must confirm this blocking gate and cite its evidence");
    }
  }
}

function readHead(gitOptions) {
  const head = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], gitOptions);
  if (head.error) throw head.error;
  if (head.status === 1) return null;
  if (head.status !== 0) throw new Error("Cannot determine whether the project has a baseline commit");
  return head.stdout.toString("utf8").trim();
}

function cleanReleaseCheckout(gitOptions) {
  const git = (...args) => execFileSync("git", args, gitOptions).toString("utf8");
  const indexFlags = git("ls-files", "-v", "-z").split("\0");
  if (indexFlags.some((entry) => /^[a-zS] /.test(entry))) return false;
  const fileMode = process.platform === "win32" ? [] : ["-c", "core.filemode=true"];
  if (git("--no-optional-locks", "-c", "core.fsmonitor=false", ...fileMode, "status", "--porcelain=v1", "-z",
    "--untracked-files=no", "--ignore-submodules=none")) return false;
  return git("ls-files", "--others", "--exclude-standard", "-z").split("\0")
    .every((path) => !path || isLocalOutput(path));
}

function evaluate(root, evidencePath, profile, reviewContext) {
  const result = { version: 1, verdict: "not_releasable", candidate: null, counts: null, blockers: [], nonBlocking: [] };
  const block = (id, reason) => result.blockers.push({ id, reason });
  if (!statSync(root).isDirectory()) throw new Error("The worktree root must be a directory");
  const extensions = checkPlaybooks(root, { start: "gate", target: "gate" });
  for (const note of extensions.notes) console.error("note: " + note);
  for (const message of extensions.problems) block("PLAYBOOK", message);
  const checklistPath = join(root, "CHECKLIST.md");
  const stat = lstatSync(checklistPath, { throwIfNoEntry: false });
  if (!stat?.isFile()) {
    block("CHECKLIST", stat ? "CHECKLIST.md must be a regular file" : "No CHECKLIST.md");
    return result;
  }
  const checklist = readFileSync(checklistPath);
  const { counts, blockers, nonBlocking, blockingIds, tier } = analyzeReleaseChecklist(checklist.toString("utf8"));
  result.counts = counts;
  result.nonBlocking = nonBlocking;
  result.blockers.push(...blockers);
  if (result.blockers.length) return result;

  const evidence = evidencePath && readEvidence(evidencePath);
  if (!evidence) {
    block("EVIDENCE", "Provide a gate evidence file from the trusted host or CI using --evidence");
    return result;
  }
  const gitOptions = { cwd: root, maxBuffer: 128 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] };
  const identifyCandidate = () => profile === undefined ? candidateId(root) : candidateId(root, { profile });
  const portableHead = profile === undefined ? null : readHead(gitOptions);
  result.candidate = identifyCandidate();
  const commit = profile === undefined ? readHead(gitOptions) : portableHead;
  if (!commit) block("GATE-03", "No baseline commit");
  const target = profile === undefined ? undefined : { commit, context: reviewContext };
  if (target) {
    result.commit = commit;
    if (commit && !cleanReleaseCheckout(gitOptions)) {
      block("CANDIDATE", "A portable release requires a clean checkout of the release commit");
    }
  }
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "CHECKLIST.md"], gitOptions);
  if (!listed.length) block("CHECKLIST", "An ignored, untracked CHECKLIST.md is outside the candidate");

  checkVerification(evidence.verify, result.candidate, dirname(evidencePath), block, { profile, root, tier });
  checkReview(evidence.review, evidence.verify, result.candidate, blockingIds, block, target);
  if (!result.blockers.length) {
    if (!readFileSync(checklistPath).equals(checklist) || identifyCandidate() !== result.candidate ||
        (target && (!cleanReleaseCheckout(gitOptions) || readHead(gitOptions) !== commit))) {
      block("CANDIDATE", "The candidate changed during the gate check");
    } else {
      result.verdict = "releasable";
    }
  }
  return result;
}

function print(result, json) {
  if (json) {
    console.log(JSON.stringify(result));
  } else {
    console.log(result.verdict.replaceAll("_", " ").toUpperCase());
    for (const { id, reason } of result.blockers) console.log(`- ${id}: ${reason}`);
  }
}

try {
  const { values } = parseArgs({
    options: {
      json: { type: "boolean" },
      root: { type: "string" },
      evidence: { type: "string" },
      profile: { type: "string" },
      "review-context": { type: "string" },
    },
  });
  if (values.root === "" || values.evidence === "") throw new Error(USAGE);
  const reviewContext = values["review-context"];
  if ((values.profile !== undefined || reviewContext !== undefined) &&
      (!nonempty(values.profile) || !nonempty(reviewContext))) {
    throw new Error("--profile and --review-context must be supplied together with nonempty values");
  }
  const result = evaluate(resolve(values.root ?? process.cwd()), values.evidence && resolve(values.evidence),
    values.profile, reviewContext);
  print(result, values.json);
  process.exitCode = result.verdict === "releasable" ? 0 : 1;
} catch (error) {
  print({
    version: 1,
    verdict: "indeterminate",
    candidate: null,
    counts: null,
    blockers: [{ id: "GATE", reason: error.message }],
    nonBlocking: [],
  }, process.argv.includes("--json"));
  console.error(USAGE);
  process.exitCode = 2;
}
