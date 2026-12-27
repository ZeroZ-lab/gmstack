import { createHash } from "node:crypto";
import { lstatSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual as equal } from "node:util";
import { diagnostics } from "../../verify/scripts/diagnostics.mjs";
import { checkGrants, inspectPackage, verificationScript } from "./project.mjs";
import { detect } from "./inspect.mjs";
import { record } from "./library.mjs";
import { command } from "./verify-template.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const unique = items => [...new Set(items)].sort();
const names = (a, b) => unique([...Object.keys(a), ...Object.keys(b)]);
const different = (a = {}, b = {}) => names(a, b).filter(id =>
  !Object.hasOwn(a, id) || !Object.hasOwn(b, id) || !equal(a[id], b[id]));

function delta(a, b) {
  const result = { added: [], changed: [], removed: [] };
  for (const id of different(a, b)) {
    if (!Object.hasOwn(a, id)) result.added.push(id);
    else if (!Object.hasOwn(b, id)) result.removed.push(id);
    else result.changed.push(id);
  }
  return result;
}

// A saved preview can name files that the proposed design no longer emits.
// Never use arbitrary keys from the baseline as paths in the adopted tree.
const generated = new Set([
  "scripts/verify.sh", "scripts/architecture.sh", "scripts/dependency-graph.sh", "scripts/check-imports.mjs",
  "scripts/gmstack-setup.sh", ".github/workflows/gmstack.yml", ".gmstack/check-js.json",
  ".gmstack/architecture.json", ".gmstack/bindings.json", ".gmstack/design.json", ".gmstack/architecture.ini",
  ".gmstack/dependency-cruiser.json", ".gmstack/require-tests.sh", ".gmstack/contracts/run.sh",
  ".gmstack/contracts/gm_runner.go",
]);
const contract = /^\.gmstack\/contracts\/(?:project_api|(?:_gm\.)?[a-z][a-z0-9-]{0,62}(?:\.[a-z][A-Za-z0-9]{0,62})?)\.(?:mjs|go|py)$/;

function baseline(path) {
  const info = lstatSync(path);
  if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new Error("Expected a regular preview file up to 32 MiB");
  const plan = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)));
  const { files, design, project, policies, commands, rules } = record(plan, "design preview");
  if (design?.version !== 1 || !Array.isArray(design.decisions) || !Array.isArray(policies) || !Array.isArray(rules) ||
      !["javascript", "typescript", "python", "go"].includes(project?.stack) || !project.tier ||
      !commands?.arch || !files?.["scripts/verify.sh"] || !files["scripts/architecture.sh"]) {
    throw new Error("Expected the full version 1 design preview");
  }
  for (const [name, body] of Object.entries(files)) {
    if ((!generated.has(name) && !contract.test(name)) || typeof body !== "string" || Buffer.byteLength(body) > 1024 * 1024) {
      throw new Error("Invalid preview file: " + name);
    }
  }
  for (const [name, value] of [["design", design], ["architecture", plan.selection], ["bindings", plan.adaptation]]) {
    const text = files[".gmstack/" + name + ".json"];
    if ((text === undefined) !== (value === undefined) || (text !== undefined && !equal(JSON.parse(text), value))) {
      throw new Error("Inconsistent preview: " + name);
    }
  }
  // Compare the selected commands, not unrelated versions of the shell
  // template. Earlier v1 previews can differ in supporting code.
  const stages = text => text.match(/^(?:policy=|run_step |skip_step ).*$/gm);
  if (!equal(stages(files["scripts/verify.sh"]), stages(verificationScript(project, commands)))) {
    throw new Error("Inconsistent verification commands in preview");
  }
  for (const p of policies.filter(p => p.type === "check")) {
    const invocation = "echo 'Policy " + p.id + "'\n( " + command(p.command, p.id) + " ) || ";
    if (!files["scripts/architecture.sh"].includes(invocation)) throw new Error("Inconsistent preview policy: " + p.id);
  }
  return plan;
}

function adoption(directory, previous, current) {
  const repo = inspectPackage(directory);
  const pending = [], retired = [], conflicts = [];
  for (const file of names(previous, current)) {
    // A file where a directory is needed blocks even a brand-new output.
    // Reuse the inspector's symlink checks before opening a regular file.
    const exists = repo.has(file);
    const path = join(directory, file);
    let parent = dirname(file);
    while (parent !== "." && !repo.has(parent)) parent = dirname(parent);
    if ((parent !== "." && !repo.directory(parent)) ||
        (exists && (!repo.file(file) || lstatSync(path).size > 1024 * 1024))) {
      conflicts.push(file);
      continue;
    }
    const actual = exists && readFileSync(path);
    const matches = expected => expected === undefined ? !exists : exists && actual.equals(Buffer.from(expected));
    if (matches(current[file])) continue;
    if (!matches(previous[file])) conflicts.push(file);
    else if (current[file] === undefined) retired.push(file);
    else pending.push(file);
  }
  return { pending, retired, conflicts };
}

// Attribute changes only to the directly invoked script already selected
// by the package adapter. Never search forwarded arguments for script names.
function selectedScript(args, pins) {
  if (!pins || !args) return;
  let i = basename(args[0]) === "env" ? 1 : 0;
  while (/^[A-Za-z_]\w*=/.test(args[i])) i++;
  const manager = basename(args[i++] ?? "");
  if (!["npm", "pnpm", "yarn", "bun"].includes(manager)) return;
  const words = [];
  for (; i < args.length && words.length < 2; i++) {
    const arg = args[i];
    if (arg === "--") break;
    if (/^--(?:log-?level|userconfig|registry|cache|script-shell)$/.test(arg)) i++;
    else if (!arg.startsWith("-")) words.push(arg);
  }
  const [verb, name] = words;
  const explicit = verb === "run" || verb === "run-script";
  if (!explicit && manager === "npm" && !["start", "stop", "test", "restart"].includes(verb)) return;
  const key = explicit ? name : verb;
  if (key && Object.hasOwn(pins, key)) return key;
}

function trace(plan) {
  const { design, files, policies, rules } = plan;
  const policy = new Map(policies.map(p => [p.id, p]));
  const graph = new Map(rules.map(r => [r.id, r]));
  const requirements = record(design.requirements, "design requirements");
  const coverage = new Map(Object.keys(requirements).map(id => [id, []]));
  const unassigned = new Set(coverage.keys());
  const diagnostics = new Set();
  const checks = new Map(), manual = [];
  const decisions = new Map();
  for (const { name, covers, why, owner, manual: review, rules: entries } of design.decisions) {
    if (!name || decisions.has(name) || !Array.isArray(covers) || !covers.length ||
        covers.some(id => !coverage.has(id)) || !Array.isArray(entries) || Boolean(review) === Boolean(entries.length)) {
      throw new Error("Invalid decision in design preview: " + name);
    }
    const scope = { decision: name, owner, covers: unique(covers) };
    for (const id of covers) unassigned.delete(id);
    decisions.set(name, { ...scope, why, review, rules: entries.map(r => r.id).sort() });
    if (review) manual.push({ ...scope, review });
    for (const rule of entries) {
      const { id, type, file, enforcedBy: diagnostic = id, template, allow, reject } = rule;
      const p = policy.get(id);
      if (!p || p.type !== type || checks.has(id)) throw new Error("Invalid preview policy: " + id);
      const info = { ...scope, type, diagnostic, template, file };
      let signature;
      if (type === "check") {
        if (diagnostic !== id || !Array.isArray(p.command) || !p.command.length ||
            (file !== undefined && (!contract.test(file) || !files[file] || !p.command.includes(file)))) {
          throw new Error("Invalid check in design preview: " + id);
        }
        // A renamed program uses a different invocation. Count only its contents
        // as a new test, never a moved path, changed helper or new coverage label.
        signature = file ? digest(files[file]) : digest(JSON.stringify(p.command));
      } else {
        diagnostics.add(diagnostic);
        const { from, to } = type === "facade" ? { from: p.via, to: p.internal } : p;
        const target = graph.get(diagnostic);
        if (!target || target.from !== from || target.to !== to || target.type !== type) {
          throw new Error("Inconsistent preview boundary: " + id);
        }
        info.boundary = { from, to };
        signature = digest(JSON.stringify([type, from, to]));
      }
      const script = file ? undefined : selectedScript(p.command, plan.adaptation?.scriptDigests);
      checks.set(id, { info, signature, allow, reject, why, script });
      for (const req of covers) coverage.get(req).push(id);
    }
  }
  if (unassigned.size || !checks.size || checks.size !== policies.length || diagnostics.size !== rules.length ||
      (design.testApi !== undefined && (!/^\.gmstack\/contracts\/project_api\.(?:mjs|py|go)$/.test(design.testApi) ||
        !files[design.testApi]))) {
    throw new Error("Incomplete design preview");
  }
  return {
    checks, coverage, manual, decisions: Object.fromEntries(decisions),
    replay: unique([...checks.values()].map(r => r.info.diagnostic)),
    fingerprint: digest(JSON.stringify(Object.keys(files).sort().map(file => [file, digest(files[file])]))),
  };
}

function coverageGaps(previous, current, changes) {
  const gaps = [];
  const known = new Set([...previous.checks.values()].map(r => r.signature));
  const changed = new Set([...changes.added, ...changes.changed]);
  for (const id of unique([...previous.coverage.keys(), ...current.coverage.keys()])) {
    const before = previous.coverage.get(id) ?? [];
    const after = current.coverage.get(id);
    if (!after) {
      gaps.push({ requirement: id, reason: "removed-requirement" });
      continue;
    }
    for (const rule of before) {
      const a = previous.checks.get(rule).info, b = current.checks.get(rule)?.info;
      if (!after.includes(rule)) gaps.push({ requirement: id, reason: "lost-rule", rule });
      else if (a.type !== b.type || (a.file && !b.file)) gaps.push({ requirement: id, reason: "replaced-check", rule });
    }
    if (!after.length) gaps.push({ requirement: id, reason: "manual-only" });
    else if (changed.has(id) && after.every(rule => known.has(current.checks.get(rule).signature))) {
      gaps.push({ requirement: id, reason: "unchanged-checks" });
    }
  }
  return gaps;
}

function impacts(previous, current, changed, project) {
  const result = [];
  for (const id of unique([...previous.checks.keys(), ...current.checks.keys()])) {
    const a = previous.checks.get(id), b = current.checks.get(id);
    const before = a?.info, after = b?.info;
    const changes = [];
    if (!a || !b) changes.push(a ? "removed" : "added");
    else {
      if ([...before.covers, ...after.covers].some(req => changed.has(req))) changes.push("requirements");
      if (!equal(before.covers, after.covers)) changes.push("coverage");
      if (a.why !== b.why || before.owner !== after.owner || before.decision !== after.decision) changes.push("decision");
      if (a.allow !== b.allow || a.reject !== b.reject) changes.push("examples");
      if (before.type !== after.type || before.template !== after.template) changes.push("definition");
      if (before.diagnostic !== after.diagnostic) changes.push("diagnostic");
      if (!equal(before.boundary, after.boundary)) changes.push("boundary");
      if (before.file || after.file) {
        if (a.signature !== b.signature || before.file !== after.file) changes.push("program");
        if (project.helper) changes.push("helper");
      } else if (after.type === "check") {
        if (a.signature !== b.signature) changes.push("command");
        if ([a.script, b.script].some(script => script &&
            [script, "pre" + script, "post" + script].some(name => project.scripts.includes(name)))) {
          changes.push("script");
        }
      }
      if (project.fields.some(field => ["source", "stack", "entry"].includes(field))) changes.push("project");
    }
    if (changes.length) result.push({ id, changes, before, after });
  }
  return result;
}

function reductions(prior, plan) {
  const result = [];
  const tiers = ["M", "S", "C"];
  if (tiers.indexOf(prior.project.tier) > tiers.indexOf(plan.project.tier)) result.push("tier");
  if (prior.commands.build && !plan.commands.build) result.push("build");
  if (prior.files[".github/workflows/gmstack.yml"] && !plan.files[".github/workflows/gmstack.yml"]) result.push("ci");
  return result;
}

// A proposed facade can be internally consistent yet contradict an earlier
// distribution boundary. Keep both IDs in the diagnostic for review.
function conflicts(a, b) {
  if (a.project.stack !== b.project.stack || a.project.source !== b.project.source) return [];
  const label = (plan, prefix) => plan.rules.map(rule => ({ ...rule, id: prefix + "/" + rule.id }));
  try {
    checkGrants([...label(a, "previous"), ...label(b, "current")]);
    return [];
  } catch (error) {
    if (!error.message.startsWith("Conflicting grants:")) throw error;
    return [error.message];
  }
}

// A path may have disappeared or moved. Use each generation's own source
// root and endpoints, without reading the file or excluding other checks.
function pathRoles(path, plan, index) {
  if (/^[a-z]:|[\\\x00-\x1f\x7f]/i.test(path) || path.split("/").some(p => ["", ".", "..", ".git"].includes(p))) {
    throw new Error("Expected a package-relative path for --changed");
  }
  const { stack, source } = plan.project;
  function matches(module) {
    if (stack === "go" && module === ".") return !path.includes("/") && path.endsWith(".go");
    const prefix = source === "." ? module : source + "/" + module;
    return path === prefix || path.startsWith(prefix + "/") || (stack === "python" && path === prefix + ".py");
  }
  const result = [];
  for (const [rule, { info }] of index.checks) {
    const { decision, covers, type, boundary, file } = info;
    const add = role => result.push({ rule, decision, covers, role });
    if (boundary) {
      if (matches(boundary.from)) add(type === "facade" ? "via" : "from");
      if (matches(boundary.to)) add(type === "facade" ? "internal" : "to");
    } else if (file) {
      if (path === file) add("program");
      if (path === plan.design.testApi) add("helper");
      if (plan.adaptation?.entry === "../../" + path) add("entry");
    }
  }
  return result;
}

function observed(plan, current, report, root, check, log) {
  if (Object.values(report.adoption).some(paths => paths.length)) {
    throw new Error("The adopted files must match the candidate before interpreting a log");
  }
  if (root !== undefined) {
    const pkg = statSync(root, { bigint: true }), tree = statSync(check, { bigint: true });
    if (pkg.dev !== tree.dev || pkg.ino !== tree.ino) throw new Error("Use the same package for --root and --check with --log");
  }
  // A design created before a Go repository existed has no module prefix.
  // Resolve it from the adopted tree, never from a reported violation.
  if (plan.project.stack === "go" && plan.rules.length && !plan.facts) {
    const repo = inspectPackage(check);
    if (repo.has("go.mod")) plan = { ...plan, facts: detect(repo, plan.project) };
  }
  const evidence = diagnostics(plan, check, log);
  const effects = new Map(report.affected.map(effect => [effect.id, effect]));
  for (const failure of evidence.failures) {
    failure.rules = [];
    for (const id of unique(current.checks.keys())) {
      const { decision, covers, diagnostic } = current.checks.get(id).info;
      if (diagnostic !== failure.diagnostic) continue;
      const effect = effects.get(id);
      const relation = !effect ? "retained" : effect.before ? "changed" : "added";
      failure.rules.push({ id, decision, covers, relation });
    }
  }
  return evidence;
}

export function evolve(plan, { evolve: path, check, root, log, changed: paths }) {
  const prior = baseline(path);
  const previous = trace(prior), current = trace(plan);
  const requirements = delta(prior.design.requirements, plan.design.requirements);
  const before = prior.adaptation, after = plan.adaptation;
  const project = {
    fields: different({ ...prior.project, entry: before?.entry }, { ...plan.project, entry: after?.entry }),
    commands: different(prior.commands, plan.commands),
    scripts: different(before?.scriptDigests, after?.scriptDigests),
    runtime: different(before?.runtime, after?.runtime),
    helper: prior.files[prior.design.testApi] !== plan.files[plan.design.testApi],
    assumptions: !equal(prior.design.assumptions, plan.design.assumptions),
  };
  const changed = new Set(Object.values(requirements).flat());
  const report = {
    version: 1, previous: previous.fingerprint, current: current.fingerprint,
    requirements, decisions: delta(previous.decisions, current.decisions), project, reductions: reductions(prior, plan),
    affected: impacts(previous, current, changed, project),
    gaps: coverageGaps(previous, current, requirements), conflicts: conflicts(prior, plan),
    manual: current.manual, replay: { previous: previous.replay, current: current.replay },
    files: delta(prior.files, plan.files),
  };
  if (paths) report.paths = unique(paths).map(path => ({
    path, previous: pathRoles(path, prior, previous), current: pathRoles(path, plan, current),
  }));
  if (check !== undefined) report.adoption = adoption(check, prior.files, plan.files);
  if (log !== undefined) report.evidence = observed(plan, current, report, root, check, log);
  report.needsAttention = Boolean(report.gaps.length || report.conflicts.length || report.reductions.length ||
    report.evidence?.failedStages.length || Object.values(report.adoption ?? {}).some(paths => paths.length));
  return report;
}
