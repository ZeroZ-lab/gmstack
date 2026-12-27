import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { keys, record } from "./library.mjs";
import { blueprint, checkGrants, verificationScript } from "./project.mjs";

const text = value => typeof value === "string" && value.trim() && !value.includes("\0");
const name = value => typeof value === "string" && /^[a-z][a-z0-9-]{0,62}$/.test(value);

function inventory(requirements, decisions, assumptions) {
  const needs = Object.entries(record(requirements, "requirements"));
  if (!needs.length || needs.some(([id, need]) => !name(id) || !text(need))) throw new Error("Invalid requirement");
  if (!Array.isArray(assumptions) || !assumptions.every(text)) throw new Error("Invalid assumptions");
  if (!Array.isArray(decisions)) throw new Error("Expected decisions");
  const names = new Set();
  const uncovered = new Set(Object.keys(requirements));
  for (const decision of decisions) {
    keys(decision, ["name", "covers", "why", "owner", "modules", "checks", "use", "custom", "manual"], "decision");
    const { name: id, covers, why, owner } = decision;
    if (!name(id) || names.has(id)) throw new Error("Invalid or duplicate decision name: " + id);
    names.add(id);
    if (!text(why) || (owner !== undefined && !text(owner))) throw new Error("Expected why and a valid owner if given: " + id);
    if (!Array.isArray(covers) || !covers.length || new Set(covers).size !== covers.length) {
      throw new Error("Expected distinct requirement IDs in covers for " + id);
    }
    for (const ref of covers) {
      if (!name(ref) || !Object.hasOwn(requirements, ref)) throw new Error("Unknown requirement: " + ref);
      uncovered.delete(ref);
    }
  }
  if (uncovered.size) throw new Error("Uncovered requirements: " + [...uncovered].join(", "));
}

function examples({ allow, reject }, id) {
  if (!text(allow) || !text(reject) || allow.trim() === reject.trim()) {
    throw new Error("Supply distinct allow and reject examples for " + id);
  }
  return { allow, reject };
}

function template(ext) {
  return readFileSync(new URL("templates/contract." + ext, import.meta.url), "utf8");
}

// Project code is data throughout preview and comparison. Only a reviewed
// copy of the emitted pipeline runs the separate project-owned files.
function programs({ stack, source }, testApi) {
  const files = {};
  const paths = new Map();
  const dir = ".gmstack/contracts/";
  const ext = stack === "go" ? "go" : stack === "python" ? "py" : "mjs";
  const api = dir + "project_api." + ext;
  if (testApi !== undefined) {
    if (!text(testApi)) throw new Error("Expected testApi source");
    if (stack === "python" && source?.split("/").at(-1) === "project_api") {
      throw new Error("testApi would shadow project_api. Import the package directly in code.");
    }
    files[api] = testApi.trimEnd() + "\n";
  }
  function executable(check, id) {
    keys(check, ["allow", "reject", "command", "code"], "check for " + id);
    examples(check, id);
    if (check.code === undefined) return check.command;
    if (check.command !== undefined || !text(check.code)) throw new Error("Choose code or command for " + id);
    // Python puts the script directory before PYTHONPATH. A bare identifier
    // such as calendar.py would mask both project and standard modules.
    const stem = stack === "python" && !/[.-]/.test(id) ? "_gm." + id : id;
    const file = dir + stem + "." + ext;
    paths.set(id, file);
    files[dir + "run.sh"] ??= template("sh");
    const run = ["sh", dir + "run.sh"];
    files[file] = check.code.trimEnd() + "\n";
    if (stack === "go") {
      const runner = dir + "gm_runner.go";
      files[runner] ??= template("go");
      return [...run, "go", "run", file, runner, ...(testApi ? [api] : [])];
    }
    files[file] += "\n" + template(ext);
    if (stack === "python") {
      const parent = source?.split("/").slice(0, -1).join("/") || ".";
      return [...run, "env", "PYTHONPATH=" + parent, "python", file];
    }
    return [...run, "node", file];
  }
  return { files, paths, api, executable };
}

function policy({ name: id, owner, why, custom }, executable) {
  const { type, allow, reject, ...fields } = record(custom, "custom rule");
  examples(custom, id);
  const result = { id, owner, why, type };
  if (type === "check") return { ...result, command: executable({ allow, reject, ...fields }, id) };
  keys(fields, type === "forbid" ? ["from", "to"] : ["via", "internal"], "custom rule");
  return { ...result, ...fields };
}

function trace(decision, matches, paths) {
  const { name, covers, why, owner, manual, custom, modules = {}, checks = {} } = decision;
  const entry = { name, covers, why, owner, rules: [] };
  if (manual !== undefined) return { ...entry, manual };
  if (custom) {
    const { code, ...fields } = custom;
    return { ...entry, rules: [{ id: name, ...fields, file: paths.get(name) }] };
  }
  const used = { modules: new Set(), checks: new Set() };
  for (const match of matches.filter(m => m.scope === name)) {
    const { id, template, type, requires, enforcedBy } = match;
    const check = type === "check";
    for (const role of requires) used[check ? "checks" : "modules"].add(role);
    const file = check ? paths.get(name + "." + requires[0]) : undefined;
    entry.rules.push({ id, template, type, enforcedBy, file, ...examples(check ? checks[requires[0]] : match, id) });
  }
  for (const [kind, roles] of Object.entries({ modules, checks })) {
    for (const role of Object.keys(roles)) {
      if (!used[kind].has(role)) throw new Error("Unused " + kind + " role: " + name + "." + role);
    }
  }
  return entry;
}

function requireTests(plan) {
  const go = isDeepStrictEqual(plan.commands.test, ["go", "test", "./..."]);
  if (!go && !isDeepStrictEqual(plan.commands.test, ["node", "--test"])) return;
  const path = ".gmstack/require-tests.sh";
  plan.files[path] = readFileSync(new URL("templates/require-tests.sh", import.meta.url), "utf8");
  const args = go ? ["go", "test", "-json", "./..."] : ["node", "--test", "--test-reporter=tap"];
  plan.commands.test = ["sh", path, ...args];
  if (!plan.tools.includes("awk")) plan.tools = [...plan.tools, "awk"].sort();
  plan.files["scripts/verify.sh"] = verificationScript(plan.project, plan.commands);
}

// The model maps needs to responsibilities. Never use the prose, stack or
// guessed paths as evidence that another rule should be switched on.
export function design(input, extra, gofmt = false, root) {
  keys(input, ["stack", "tier", "source", "tooling", "commands", "ci", "requirements", "assumptions", "decisions", "testApi"], "design");
  const { requirements, assumptions = [], decisions, testApi, ...options } = input;
  if (gofmt && options.stack !== "go") throw new Error("--gofmt requires a Go design");
  inventory(requirements, decisions, assumptions);
  const { files, paths, api, executable } = programs(options, testApi);
  const architecture = [], policies = [], manual = [];
  for (const decision of decisions) {
    const { name, owner, modules, checks, use } = decision;
    const group = [modules, checks, use].some(value => value !== undefined);
    if ([group, decision.manual !== undefined, decision.custom !== undefined].filter(Boolean).length !== 1) {
      throw new Error("Choose one of library roles, custom or manual for " + name);
    }
    if (decision.manual !== undefined) {
      if (!text(decision.manual)) throw new Error("Expected manual review for " + name);
      manual.push(name + ": " + decision.manual);
    } else if (decision.custom !== undefined) {
      policies.push(policy(decision, executable));
    } else {
      const commands = Object.entries(checks === undefined ? {} : record(checks, "checks")).map(([role, check]) =>
        [role, executable(check, name + "." + role)]);
      architecture.push({ name, owner, modules, use, checks: Object.fromEntries(commands) });
    }
  }
  const brief = { ...options, kind: "custom", policies };
  if (architecture.length) brief.architecture = architecture;
  const plan = blueprint(brief, root, extra, true);
  if (root !== undefined || options.commands?.test === undefined) requireTests(plan);
  if (!plan.selection) checkGrants(plan.rules);
  const entries = decisions.map(d => trace(d, plan.selection?.matches ?? [], paths));
  plan.design = { version: 1, requirements, assumptions, decisions: entries };
  if (testApi) {
    if (!paths.size) throw new Error("testApi requires a generated check");
    plan.design.testApi = api;
  }
  if (paths.size && options.stack === "python") {
    if (!plan.tools.includes("python")) plan.tools = [...plan.tools, "python"].sort();
    const pkg = plan.project.source;
    const file = ".gmstack/contracts/run.sh";
    const guard = `test -f ${pkg}/__init__.py || { echo 'Missing local package: ${pkg}' >&2; exit 1; }`;
    files[file] = files[file].replace("set -eu\n", "set -eu\n" + guard + "\n");
  }
  // Match the drift reader's file size limit. The optional formatter only
  // sees source on stdin. Never evaluate project code during this step.
  if (gofmt) {
    for (const path of [...paths.values(), ...(testApi ? [api] : [])]) {
      const settings = { input: files[path], encoding: "utf8", timeout: 15000 };
      // Formatter errors can quote literals. Comparisons must capture stderr
      // before execFileSync forwards it, as well as avoid echoing the exception.
      if (gofmt.redact) settings.stdio = "pipe";
      try {
        files[path] = execFileSync("gofmt", [], settings);
      } catch (error) {
        if (!gofmt.redact) throw error;
        const location = error.stderr?.match(/^<standard input>(:\d+:\d+):/m)?.[1] ?? "";
        const cause = error.code === "ENOENT" ? " not found" : error.code === "ETIMEDOUT" ? " timed out" : " failed";
        throw new Error("gofmt" + cause + " for " + path + location);
      }
    }
  }
  Object.assign(plan.files, files);
  plan.files[".gmstack/design.json"] = JSON.stringify(plan.design, null, 2) + "\n";
  for (const [path, source] of Object.entries(plan.files)) {
    if (Buffer.byteLength(source) > 1024 * 1024) throw new Error(path + " exceeds 1 MiB");
  }
  plan.review.push(...manual);
  return plan;
}
