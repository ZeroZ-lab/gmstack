#!/usr/bin/env node
import { readJson } from "./json-input.mjs";
// Local feature evidence. The runner observes command results; review is supplied by the host caller.
import { execFileSync, spawnSync } from "node:child_process";
import { taskDirectory, prepareTasks, lastRevision, revisionFile, append, runLogged, scanLog, validLog } from "./journal.mjs";
import { existsSync, lstatSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { candidateId, verificationRuntime } from "./candidate.mjs";
import { inspectDelivery } from "../../verify/scripts/delivery-report.mjs";

const USAGE = "flow.mjs feature start|run|reuse|review|check <task-id> [options]";
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const MODES = new Set(["tdd", "baseline", "probe"]);
const RUNS = new Set(["verify", "surface", "red", "green", "baseline"]);
const STRING = { type: "string" };
const REPEATED = { type: "string", multiple: true };
function checkProfile(profile) {
  if (profile !== undefined && process.env.GMSTACK_VERIFY_PROFILE !== profile) {
    reject("The current GMSTACK_VERIFY_PROFILE must match the task profile. Use a new task for different verification conditions.", 1);
  }
}

function reviewHead(root) {
  const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: root, encoding: "utf8" });
  if (result.status === 0) return result.stdout.trim();
  if (result.status === 1) return "unborn";
  throw result.error ?? new Error("cannot resolve review HEAD");
}

function reject(message, exitCode = 2) {
  throw Object.assign(new Error(message), { exitCode });
}

function identifier(value, name) {
  if (!ID.test(value ?? "")) reject(`${name} must be 1–80 letters, digits, dots, underscores, or hyphens and start with a letter or digit`);
  return value;
}

function required(value, name) {
  if (!value?.trim()) reject(`${name} is required`);
  return value.trim();
}

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
}

// Validate every event in revision order. Retain full command payloads only
// for a requested retry and the latest verification. A check or review
// needs just the last matching evidence for each criterion on its candidate.
function readHistory(dir) {
  const revision = lastRevision(dir);
  if (revision < 0) return;
  function read(index) {
    const file = revisionFile(dir, index);
    if (!lstatSync(file).isFile()) reject("invalid feature record");
    const event = readJson(file, "feature journal");
    if (event?.revision !== index || (index === 0 && ![1, 2].includes(event.schemaVersion))) {
      reject("feature history is incomplete or uses a different schema version");
    }
    return event;
  }
  const definition = read(0);
  function scan({ request, candidate } = {}) {
    const matches = new Map();
    let retry, verify;
    for (let index = 1; index <= revision; index++) {
      const event = read(index);
      if (request !== undefined && event.request === request) retry ??= event;
      if (event.kind === "verify") verify = event;
      if (!candidate) continue;
      const { kind, ac, accepted, log, logSha256, verdict, head } = event;
      if (!matches.has(kind)) matches.set(kind, new Map());
      const criteria = matches.get(kind);
      const target = kind === "baseline" ? definition.candidate : candidate;
      // Red is historical. Later successful runs on other candidates do
      // not replace an attempt made on the candidate under review.
      if (kind === "red" ? accepted : event.candidate === target) {
        criteria.set(ac, { revision: index, accepted, log, logSha256, verdict, head });
      } else if (!criteria.has(ac)) criteria.set(ac, null);
    }
    // null means evidence exists only for a different candidate.
    const latest = (kind, ac) => matches.get(kind)?.get(ac);
    return { definition, revision, retry, verify, latest };
  }
  // Reading a long history or validating a large log can overlap an edit or
  // another writer. Recheck the inputs before reporting positive evidence.
  function confirm(root, candidate, head) {
    if (candidate !== candidateId(root, definition)) reject("verification candidate changed", 1);
    if (head !== undefined && head !== reviewHead(root)) reject("review HEAD changed", 1);
    if (lastRevision(dir) !== revision) reject("feature history changed, run check again", 1);
  }
  return { definition, scan, confirm };
}

function start(dir, root, args, local) {
  const { values } = parseArgs({ args, options: { author: REPEATED, ac: REPEATED, profile: STRING } });
  const authors = (values.author ?? []).map((author) => required(author, "--author"));
  const criteria = (values.ac ?? []).map((value) => {
    const match = /^([^:]+):([^:]+):([\s\S]+)$/.exec(value);
    if (!match || !MODES.has(match[2])) reject("--ac requires ID:tdd|baseline|probe:observable acceptance criterion");
    return { id: identifier(match[1], "criterion ID"), mode: match[2], goal: required(match[3], "criterion goal") };
  });
  if (!authors.length || !criteria.length) reject("start requires --author and at least one --ac");
  if (new Set(criteria.map(({ id }) => id)).size !== criteria.length) reject("acceptance criterion IDs must be unique");
  const profile = values.profile === undefined ? undefined : required(values.profile, "--profile");
  checkProfile(profile);
  const runtime = profile ? verificationRuntime().join("/") : undefined;
  const definition = { authors, criteria, profile, runtime };
  if (local) prepareTasks(root);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const prior = readHistory(dir)?.scan().definition;
  if (!prior) {
    const event = { schemaVersion: profile ? 2 : 1, revision: 0, ...definition, candidate: candidateId(root, { profile }) };
    if (append(dir, event)) return { exitCode: 0, body: { ...event, replayed: false } };
  }
  const first = prior ?? readHistory(dir).scan().definition;
  if (JSON.stringify(definition) !== JSON.stringify({ authors: first.authors, criteria: first.criteria, profile: first.profile, runtime: first.runtime })) {
    reject("task ID already has a different definition", 1);
  }
  return { exitCode: 0, body: { ...first, replayed: true } };
}

function verifyLog(root, event, profile) {
  try {
    const { hash, problem } = inspectDelivery(root, event.log, { profile, digest: true });
    return { valid: hash === event.logSha256, problem };
  } catch {
    return { valid: false };
  }
}

function blockersFor(root, { definition, latest }, includeReview, head) {
  const blockers = [];
  let lastEvidenceRevision = 0;
  const checkRun = (kind, ac) => {
    const current = latest(kind, ac);
    if (!current?.accepted) {
      const why = current ? "failed" : current === null ? "stale" : "missing";
      blockers.push({ code: `${kind}_${why}`, ...(ac ? { ac } : {}) });
    } else if (kind === "verify") {
      const { valid, problem } = verifyLog(root, current, definition.profile);
      if (!valid) blockers.push({ code: "verify_log_invalid" });
      else if (problem) blockers.push({ code: "verify_failed" });
    } else if (!validLog(current)) {
      blockers.push({ code: `${kind}_log_invalid`, ...(ac ? { ac } : {}) });
    }
    if (current) lastEvidenceRevision = Math.max(lastEvidenceRevision, current.revision);
    return current;
  };
  checkRun("verify");
  for (const { id, mode } of definition.criteria) {
    if (mode === "tdd") {
      const red = latest("red", id);
      if (!red) blockers.push({ code: "red_missing", ac: id });
      else {
        if (!validLog(red)) blockers.push({ code: "red_log_invalid", ac: id });
        lastEvidenceRevision = Math.max(lastEvidenceRevision, red.revision);
      }
      const green = checkRun("green", id);
      if (red && green && green.revision < red.revision) blockers.push({ code: "green_before_red", ac: id });
    }
    if (mode === "baseline") {
      const baseline = checkRun("baseline", id);
      const green = checkRun("green", id);
      if (baseline && green && green.revision < baseline.revision) blockers.push({ code: "green_before_baseline", ac: id });
    }
    checkRun("surface", id);
  }
  if (includeReview) {
    const review = latest("review");
    if (!review) blockers.push({ code: review === null ? "review_stale" : "review_missing" });
    else if (review.verdict !== "approve") blockers.push({ code: "review_blocked" });
    else if (review.head !== head || review.revision < lastEvidenceRevision) blockers.push({ code: "review_stale" });
  }
  return blockers;
}

function run(root, dir, candidate, kind, ac, expectedOutput, command, profile) {
  const { log, result } = runLogged(dir, root, command);
  const stable = candidateId(root, { profile }) === candidate;
  const { hash: logSha256, matched: matchingOutput, problem: issue } = kind === "verify" ?
    inspectDelivery(root, log, { profile, expected: expectedOutput, digest: true }) : scanLog(log, expectedOutput);
  const matchingExit = kind === "red" ? result.status !== 0 : result.status === 0;
  return {
    kind, ac, candidate, command, log, logSha256, exitCode: result.status, signal: result.signal,
    ...(issue ? { reportProblem: issue } : {}),
    stable, accepted: stable && result.status !== null && matchingExit && matchingOutput && !issue,
  };
}

function record(dir, history, values, payload, create) {
  const request = identifier(values.request, "--request");
  if (!/^\d{1,10}$/.test(values.revision ?? "")) reject("--revision must be an integer returned by check or the previous write");
  const fingerprint = JSON.stringify(payload);
  const response = (event, replayed) => ({
    exitCode: event.accepted === false ? 1 : 0,
    body: { revision: event.revision, replayed, evidence: event },
  });
  const replay = old => {
    if (!old) return;
    if (old.fingerprint !== fingerprint) reject(`request ${request} already recorded with a different payload`, 1);
    return response(old, true);
  };
  const state = history.scan({ request, candidate: payload.candidate });
  const previous = replay(state.retry);
  if (previous) return previous;
  const revision = Number(values.revision);
  if (revision !== state.revision) reject("revision conflict; run check and retry if still applicable", 1);
  const event = { ...create(state), revision: revision + 1, request, fingerprint };
  if (!append(dir, event)) {
    const retry = replay(readHistory(dir).scan({ request }).retry);
    if (retry) return retry;
    reject("revision conflict; run check and retry if still applicable", 1);
  }
  return response(event, false);
}

function commandArgs(args, kind, options) {
  const split = args.indexOf("--");
  if (split === -1 || !args[split + 1]) reject("requires -- <program> [args]");
  const { values } = parseArgs({ args: args.slice(0, split), options: {
    request: STRING, expect: STRING, ...options,
  } });
  if (kind === "red" || values.expect !== undefined) required(values.expect, "--expect");
  const payload = { kind, ac: values.ac, command: args.slice(split + 1), expected: values.expect };
  return { values, payload };
}

function reuseVerify(root, history, args) {
  const { values, payload } = commandArgs(args, "verify");
  const { command } = payload;
  const request = identifier(values.request, "--request");
  const { verify: event, revision } = history.scan();
  if (!event) reject("verification missing", 1);
  if (event.request !== request) reject("request is not the latest verification", 1);
  if (!event.accepted || !event.stable || event.exitCode !== 0) reject("verification failed or changed the candidate", 1);
  if (event.fingerprint !== JSON.stringify(payload) || JSON.stringify(event.command) !== JSON.stringify(command)) {
    reject("verification command or --expect changed", 1);
  }
  const { valid, problem } = verifyLog(root, event, history.definition.profile);
  if (!valid) reject("verification log missing or changed", 1);
  if (problem) reject(problem, 1);
  history.confirm(root, event.candidate);
  const { candidate, log, exitCode, revision: evidenceRevision } = event;
  return { exitCode: 0, body: { candidate, command, exitCode, log, request, evidenceRevision, revision } };
}

function runCommand(dir, root, history, kind, args) {
  if (!RUNS.has(kind)) reject("run kind must be verify, surface, red, green, or baseline");
  const { values, payload } = commandArgs(args, kind, { revision: STRING, ac: STRING });
  const { ac, command } = payload;
  const criterion = history.definition.criteria.find(({ id }) => id === ac);
  if (kind === "verify" && ac !== undefined) reject("verify applies to the whole candidate; omit --ac");
  if (kind !== "verify" && !criterion) reject("--ac must name a configured acceptance criterion");
  if (kind === "red" && criterion.mode !== "tdd") reject("red requires a tdd criterion");
  if (kind === "green" && criterion.mode === "probe") reject("green requires a tdd or baseline criterion");
  if (kind === "baseline" && criterion.mode !== "baseline") reject("baseline requires a baseline criterion");
  return record(dir, history, values, payload, () => {
    const candidate = candidateId(root, history.definition);
    if (kind === "baseline" && candidate !== history.definition.candidate) reject("baseline must run against the original candidate", 1);
    return run(root, dir, candidate, kind, ac, values.expect, command, history.definition.profile);
  });
}

function reviewCommand(dir, root, history, args) {
  const { values } = parseArgs({ args, options: {
    revision: STRING, request: STRING, candidate: STRING, head: STRING, reviewer: STRING, reference: STRING, verdict: STRING,
  } });
  const candidate = required(values.candidate, "--candidate");
  const reviewer = required(values.reviewer, "--reviewer");
  const reference = required(values.reference, "--reference");
  const verdict = values.verdict;
  if (!["approve", "block"].includes(verdict)) reject("--verdict must be approve or block");
  const portable = history.definition.schemaVersion === 2;
  const head = portable ? required(values.head, "--head from feature check") : undefined;
  if (!portable && values.head !== undefined) reject("--head applies only to portable reviews");
  const review = { kind: "review", candidate, head, reviewer, reference, verdict, source: "caller-supplied" };
  return record(dir, history, values, review, state => {
    if (candidate !== candidateId(root, history.definition)) reject("candidate changed since review", 1);
    if (portable && head !== reviewHead(root)) reject("HEAD changed since review", 1);
    if (history.definition.authors.some((author) => author.toLowerCase() === reviewer.toLowerCase())) reject("reviewer must differ from all authors", 1);
    if (verdict === "approve") {
      if (blockersFor(root, state, false).length) {
        reject("approval requires the candidate's behavior evidence, surface runs and verify first; run check", 1);
      }
      history.confirm(root, candidate, head);
    }
    return review;
  });
}

function main(argv) {
  const [flow, command, id, ...args] = argv;
  if (flow !== "feature" || !["start", "run", "reuse", "review", "check"].includes(command)) reject(USAGE);
  identifier(id, "task ID");
  const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]);
  const legacy = resolve(root, git(root, ["rev-parse", "--git-path", "gmstack/flow"]), id);
  const local = taskDirectory(root, "flow", id);
  const dir = existsSync(legacy) ? legacy : local;
  if (dir === legacy && existsSync(local)) reject("conflicting feature journals");
  if (command === "start") return start(dir, root, args, dir === local);
  const history = readHistory(dir);
  if (!history) reject(`no feature task ${id}; run start first`, 1);
  if (history.definition.schemaVersion === 2) {
    checkProfile(required(history.definition.profile, "recorded profile"));
    if (history.definition.runtime !== verificationRuntime().join("/")) {
      reject("The task runtime changed. Start a new task to record evidence under the current runtime.", 1);
    }
  }
  if (command === "reuse") return reuseVerify(root, history, args);
  if (command === "run") return runCommand(dir, root, history, args[0], args.slice(1));
  if (command === "review") return reviewCommand(dir, root, history, args);
  if (args.length) reject("check takes only a task ID");
  const candidate = candidateId(root, history.definition);
  const head = history.definition.profile ? reviewHead(root) : undefined;
  const state = history.scan({ candidate });
  const blockers = blockersFor(root, state, true, head);
  if (!blockers.length) history.confirm(root, candidate, head);
  return {
    exitCode: blockers.length ? 1 : 0,
    body: {
      task: id, status: blockers.length ? "blocked" : "complete", scope: "local",
      candidate, reviewHead: head, revision: state.revision, criteria: history.definition.criteria, blockers, journal: dir,
    },
  };
}

try {
  const { exitCode, body } = main(process.argv.slice(2));
  console.log(JSON.stringify(body));
  process.exitCode = exitCode;
} catch (error) {
  console.log(JSON.stringify({ status: "error", message: error.message }));
  process.exitCode = error.exitCode ?? 2;
}
