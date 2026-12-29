import { steps } from "../../verify/scripts/report.mjs";
import { readFileSync } from "node:fs";
import { inspectPackage, repositoryScope, safePath } from "./files.mjs";
import { command, guard, rejectRecursion, render } from "./verify-template.mjs";
import { detect } from "./inspect.mjs";
import { architecture } from "./architecture.mjs";
import { catalog, compileSelection, keys, proposal, record } from "./library.mjs";
import { discover, planned, validateRoots } from "./discovery.mjs";

export { inspectPackage };

function hasModule(repo, { source, stack }, name) {
  const path = source + "/" + name;
  if (stack === "python") return repo.has(path + ".py") || (repo.directory(path) && repo.has(path + "/__init__.py"));
  if (stack === "go") {
    // The root rule covers only the root package. Other paths may group subpackages.
    if (name === ".") return repo.rootFiles().some(file => /^[^._].*\.go$/.test(file) && !file.endsWith("_test.go"));
    return repo.directory(path);
  }
  return repo.has(path);
}

function profileChoices({ kind, stack }) {
  const go = stack === "go";
  const entries = {
    cli: go ? ["cmd"] : ["cli", "commands"],
    service: go ? ["cmd", "api"] : ["api", "http", "controllers"],
    library: { javascript: ["index.js", "index.mjs", "index.cjs", "index.jsx"],
      typescript: ["index.ts", "index.mts", "index.cts", "index.tsx"], python: ["api"], go: ["."] }[stack],
  };
  const choices = { core: go ? ["internal/core", "internal/domain"] : ["core", "domain"], entry: entries[kind] };
  if (kind === "service") choices.adapters = go ? ["internal/adapters", "internal/infra"] : ["adapters", "infrastructure", "infra"];
  return choices;
}

function proposedPairs(input, project, repo, review) {
  if (project.kind === "custom") {
    if (input.forbid !== undefined && !Array.isArray(input.forbid)) throw new Error("Expected a list of forbid pairs");
    return input.forbid ?? [];
  }
  if (input.forbid !== undefined) throw new Error("Use kind custom to supply forbid");
  const roles = input.roles ?? {};
  function role(name, choices) {
    if (roles[name] === null) throw new Error("Specify roles." + name + " for this layout");
    if (Object.hasOwn(roles, name)) return roles[name];
    const matches = repo ? choices.filter(path => hasModule(repo, project, path)) : [choices[0]];
    if (matches.length !== 1) throw new Error("Specify roles." + name + " for this layout");
    review.push("Confirm " + name + " → " + matches[0] + (repo ? " (layout match)." : " (proposed)."));
    return matches[0];
  }
  const choices = profileChoices(project);
  const from = role("core", choices.core);
  const pairs = [{ from, to: role("entry", choices.entry) }];
  if (choices.adapters) pairs.push({ from, to: role("adapters", choices.adapters) });
  return pairs;
}

function modulePath(name, { stack }) {
  if (stack === "go" && name === ".") return name;
  safePath(name);
  if (stack === "python" && !name.split("/").every(id => /^[A-Za-z_]\w*$/.test(id))) {
    throw new Error("Use Python module names without .py");
  }
  return name;
}

function boundaries(pairs, project) {
  const seen = new Set();
  return pairs.map(pair => {
    keys(pair, ["from", "to"], "forbid");
    const from = modulePath(pair.from, project), to = modulePath(pair.to, project);
    if (from === to || from.startsWith(to + "/") || to.startsWith(from + "/")) {
      throw new Error("Overlapping boundary: " + from + " and " + to);
    }
    const id = from + ":" + to;
    if (seen.has(id)) throw new Error("Duplicate boundary: " + id);
    seen.add(id);
    return { from, to };
  });
}

export function checkGrants(rules) {
  const covers = (outer, inner) => inner === outer || inner.startsWith(outer + "/");
  const intersect = (a, b) => covers(a, b) ? b : covers(b, a) ? a : null;
  for (const grant of rules.filter(rule => rule.type === "facade")) {
    // Each enclosing facade admits both its importer and its own internals.
    const enclosing = rules.filter(rule => rule !== grant && covers(rule.to, grant.to));
    let possible = [grant.from];
    for (const outer of enclosing.filter(rule => rule.type === "facade")) {
      possible = possible.flatMap(path => [intersect(path, outer.from), intersect(path, outer.to)]).filter(Boolean);
    }
    const exclusions = enclosing.filter(rule => rule.type !== "facade");
    if (possible.some(path => !exclusions.some(rule => covers(rule.from, path)))) continue;
    const ids = [grant, ...enclosing].map(rule => rule.id ?? "boundary-" + (rules.indexOf(rule) + 1));
    throw new Error("Conflicting grants: " + ids.join(", "));
  }
}

function compileRules(input, project, repo, review, selection) {
  const rules = boundaries(proposedPairs(input, project, repo, review), project);
  const matches = new Map(selection?.matches.map(match => [match.id, match]));
  const key = (rule, type) => [type, rule.from, rule.to].join(":");
  const emitted = new Map(rules.map((rule, i) => [key(rule, "forbid"), "boundary-" + (i + 1)]));
  const checks = [];
  const ids = new Set(["resolve-imports"]);
  const protectedPaths = new Set();
  const { policies = [] } = input;
  if (!Array.isArray(policies)) throw new Error("Expected a list of policies");
  for (const policy of policies) {
    const facade = policy?.type === "facade";
    const fields = policy?.type === "check" ? ["command"] : facade ? ["via", "internal"] : ["from", "to"];
    keys(policy, ["id", "type", "why", "owner", ...fields], "policy");
    const { id, type, why, owner } = policy;
    if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,62}$/.test(id) || ids.has(id) || /^boundary-\d+$/.test(id)) {
      throw new Error("Invalid, reserved or duplicate policy id: " + id);
    }
    ids.add(id);
    if ([why, owner].some(v => v !== undefined && (typeof v !== "string" || !v.trim()))) {
      throw new Error("Invalid policy rationale or owner: " + id);
    }
    if (type === "check") {
      rejectRecursion(policy.command, id);
      checks.push({ id, command: command(policy.command, id) });
      continue;
    }
    if (!facade && type !== "forbid") throw new Error("Unsupported policy: " + id);
    const [pair] = boundaries([{ from: policy[fields[0]], to: policy[fields[1]] }], project);
    const previous = emitted.get(key(pair, type));
    if (previous && matches.has(id)) {
      matches.get(id).enforcedBy = previous;
      continue;
    }
    if (facade) {
      if (protectedPaths.has(pair.to)) throw new Error("Multiple facades for " + pair.to);
      protectedPaths.add(pair.to);
    }
    emitted.set(key(pair, type), id);
    rules.push({ ...pair, id, type });
  }
  if (!rules.length && !checks.length) throw new Error("Define dependency rules or an explicit project check");
  if (selection) checkGrants(rules);
  if (!rules.length) review.push("Confirm the custom checks cover every required boundary. No dependency graph was requested.");
  return { rules, checks };
}

function plannedTools(stack, tooling) {
  if (tooling === undefined) return null;
  if (stack === "go") throw new Error("Use commands for Go tool overrides");
  if (stack === "python") {
    keys(tooling, ["typecheck", "test"], "tooling");
    const { typecheck = "mypy", test = "pytest" } = tooling;
    if (!["mypy", "pyright"].includes(typecheck) || !["pytest", "unittest"].includes(test)) {
      throw new Error("Unknown Python tooling");
    }
    return { tools: [typecheck, test], build: true };
  }
  keys(tooling, ["manager", "scripts", "test", "format", "lint", "typecheck"], "tooling");
  const { manager = "npm", scripts = [], test, format, lint, typecheck } = tooling;
  if (!["npm", "pnpm", "yarn", "bun"].includes(manager)) throw new Error("Unknown package manager");
  if (!Array.isArray(scripts) || !scripts.every(name => ["format:check", "lint", "typecheck", "build", "test", "arch"].includes(name))) {
    throw new Error("Unknown planned package script");
  }
  if (test !== undefined && !["jest", "vitest", "node"].includes(test)) throw new Error("Unknown test runner");
  for (const script of scripts) {
    const key = script === "format:check" ? "format" : script;
    if (Object.hasOwn(tooling, key)) throw new Error("Choose one package script or tool for " + key);
  }
  if (![undefined, "editorconfig", "prettier"].includes(format) ||
      ![undefined, "xo", "eslint"].includes(lint) ||
      ![undefined, "tsc", "tsd"].includes(typecheck) || (typecheck === "tsd" && stack !== "javascript")) {
    throw new Error("Invalid format, lint or typecheck tool for " + stack);
  }
  const tools = [lint, typecheck === "tsc" ? "typescript" : typecheck].filter(Boolean);
  return { manager, scripts, tools, test, types: typecheck === "tsd", editorconfig: format === "editorconfig" };
}

function defaults(project, facts) {
  const { stack, source } = project;
  const common = {
    arch: ["sh", "scripts/architecture.sh"],
    "secret-scan": ["gmstack_scan"],
  };
  if (stack === "python") {
    const parent = source.split("/").slice(0, -1).join("/") || ".";
    return {
      ...common,
      format: ["ruff", "format", "--check", source],
      lint: ["ruff", "check", "--no-fix", source],
      typecheck: facts?.mypyFiles ? ["mypy"] : [facts?.tools.includes("pyright") && !facts.tools.includes("mypy") ? "pyright" : "mypy", source],
      build: facts && !facts.build ? null : ["python", "-m", "build", "--no-isolation"],
      test: ["env", "PYTHONPATH=" + parent, "python", "-m", facts?.tools.includes("unittest") ? "unittest" : "pytest"],
    };
  }
  if (stack === "go") return {
    ...common,
    format: ["sh", "-ec", 'files=$(gofmt -l .); if [ -n "$files" ]; then echo "$files"; exit 1; fi'],
    lint: ["go", "vet", "./..."],
    typecheck: ["go", "test", "-run=^$", "./..."],
    build: ["go", "build", "-o", "/dev/null", "./..."],
    test: ["go", "test", "./..."],
  };
  const ts = stack === "typescript";
  const commands = {
    format: ["prettier", "--check", source],
    lint: ["eslint", source],
    typecheck: ts ? ["tsc", "--noEmit"] : ["tsc", "--noEmit", "--project",
      facts?.jsconfig ? "jsconfig.json" : facts?.tsconfig ? "tsconfig.json" : ".gmstack/check-js.json"],
    build: ts ? ["tsc"] : null,
    test: { jest: ["jest"], node: ["node", "--test"], vitest: ["vitest", "run"] }[facts?.test ?? (ts ? "vitest" : "node")],
    ...common,
  };
  if (facts) {
    if (facts.editorconfig && !facts.tools.includes("prettier")) commands.format = ["editorconfig-checker", source];
    if (facts.tools.includes("xo")) commands.lint = ["./node_modules/.bin/xo"];
    if (facts.tools.includes("typescript")) commands.typecheck[0] = "./node_modules/.bin/tsc";
    if (!ts && facts.types && facts.tools.includes("tsd")) commands.typecheck = ["./node_modules/.bin/tsd"];
    for (const step of ["format", "lint", "typecheck", "build", "test"]) {
      const name = step === "format" ? "format:check" : step;
      if (facts.scripts.includes(name)) commands[step] = [facts.manager, "run", name];
    }
  }
  return commands;
}

function ciPreview(ci, files) {
  const result = { command: ["sh", "scripts/verify.sh"], logs: ".gmstack/reports/verify-*.log" };
  if (ci === undefined) return result;
  keys(ci, ["host", "setup"], "ci");
  if (ci.host !== "github") throw new Error("Only GitHub is supported for a workflow preview");
  rejectRecursion(ci.setup, "ci.setup");
  files["scripts/gmstack-setup.sh"] = "#!/bin/sh\nset -eu\n" + guard("SETUP") + "exec " + command(ci.setup, "ci.setup") + "\n";
  files[".github/workflows/gmstack.yml"] = readFileSync(new URL("templates/github.yml", import.meta.url), "utf8");
  return { ...result, host: ci.host };
}

function requirements(project, commands, facts, input, hasGraph) {
  const tools = new Set(["sh"]);
  const custom = (input.policies ?? []).filter(rule => rule.type === "check").map(rule => rule.command);
  for (const args of [...Object.values(commands), ...custom, input.ci?.setup]) {
    if (!args) continue;
    const executable = args[0] === "env" ? args.slice(1).find(arg => !arg.includes("=")) : args[0];
    if (executable === "gmstack_scan") tools.add("git").add("gitleaks").add("tar").add("xargs");
    else if (executable) tools.add(executable.replace(/^\.\/node_modules\/\.bin\//, ""));
  }
  if (project.stack === "go") {
    tools.add("go").add("gofmt");
    if (hasGraph) tools.add("awk");
  } else if (project.stack === "python") {
    if (hasGraph || facts?.importConfigs?.length) tools.add("lint-imports");
    if (!input.commands?.test && commands.test.includes("pytest")) tools.add("pytest");
    if (!input.commands?.build && commands.build) tools.add("build");
  } else {
    tools.add("node");
    if (hasGraph) tools.add("dependency-cruiser");
    if (project.stack === "typescript") tools.add("typescript");
    if (facts?.scripts.includes("arch")) tools.add(facts.manager);
  }
  return [...tools].sort();
}

// A "types" field alone is common in JavaScript packages. Only infer a
// declaration-only entry from an explicit root export with no runtime branch.
export function declarationsOnly(exports) {
  const root = exports && Object.hasOwn(exports, ".") ? exports["."] : exports;
  const target = root && typeof root === "object" && Object.keys(root).length === 1 ? root.types : root;
  return typeof target === "string" && /^\.\/.+\.d\.[cm]?ts$/.test(target);
}

export const declarationReview = "The root export declares types only. Use a compile-time assertion for its public API.";

function context(input, root, allowFile = false) {
  keys(input, ["stack", "kind", "tier", "source", "roles", "forbid", "commands", "ci", "tooling", "policies", "architecture"], "brief");
  if (input.source !== undefined && input.source !== ".") safePath(input.source);
  if (input.tooling !== undefined && root !== undefined) throw new Error("Use tooling before creation only. Inspect existing package tools with --root.");
  const repo = root === undefined ? null : inspectPackage(root);
  const facts = repo ? detect(repo, input) : null;
  // Keep explicit stack choices and real JavaScript sources. A types-only export
  // disambiguates a declaration package even when it has no tsconfig.json.
  if (facts?.manager && declarationsOnly(JSON.parse(repo.read("package.json")).exports)) {
    facts.typesOnly = true;
    if (!input.stack && !["js", "jsx", "mjs", "cjs"].some(ext => repo.has(facts.source + "/index." + ext))) {
      facts.stack = "typescript";
    }
  }
  const { tier, kind } = input;
  if (tier !== undefined && !["M", "S", "C"].includes(tier)) throw new Error("Expected tier M, S or C");
  const stack = facts?.stack ?? input.stack;
  if (!["javascript", "typescript", "python", "go"].includes(stack)) throw new Error("Unsupported stack");
  if (!["library", "cli", "service", "custom"].includes(kind)) throw new Error("Expected kind library, cli, service or custom");
  if (input.roles !== undefined) {
    if (kind === "custom") throw new Error("custom expects architecture groups or policies instead of roles");
    keys(input.roles, kind === "service" ? ["core", "entry", "adapters"] : ["core", "entry"], "roles");
  }
  if (stack === "go" && input.source !== undefined && input.source !== ".") throw new Error("Use the Go module root");
  if (stack === "python" && !input.source && !facts) throw new Error("Specify source as the Python package directory");
  const source = stack === "go" ? "." : safePath(input.source === undefined ? facts?.source ?? "src" : input.source);
  if (stack === "python" && !/^[A-Za-z_]\w*$/.test(source.split("/").at(-1))) throw new Error("Invalid Python package name");
  const project = { tier, stack, kind, source };
  if (repo && stack === "python" && !repo.has(source + "/__init__.py")) {
    throw new Error("Expected a regular Python package at " + source);
  }
  if (repo && !repo.directory(source) && !(allowFile && nodeSourceFile(repo, source, stack))) {
    throw new Error("Missing source: " + source);
  }
  return { project, repo, facts };
}

export function nodeSourceFile(repo, path, stack) {
  const js = stack === "javascript" || stack === "typescript";
  return js && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.d\.[cm]?ts$/.test(path) && repo.file(path);
}

function validateModules(modules, project, repo, allowPending = false) {
  for (const name of Object.values(record(modules, "module roles"))) {
    if (allowPending && name === null) continue;
    modulePath(name, project);
    if (repo && !hasModule(repo, project, name)) throw new Error("Missing module: " + name);
  }
}

function validateBindings(groups, project, repo, allowPending = false) {
  if (!Array.isArray(groups)) throw new Error("Expected architecture groups");
  for (const group of groups) {
    const { modules = {}, checks = {} } = record(group, "architecture group");
    validateModules(modules, project, repo);
    for (const [name, args] of Object.entries(record(checks, "check roles"))) {
      if (allowPending && args === null) continue;
      rejectRecursion(args, name);
      command(args, name);
    }
  }
  validateRoots(groups);
}

export function projectLayout(repo, project) {
  return {
    origin: "layout",
    has: name => hasModule(repo, project, name === "." && project.stack === "go" ? name : safePath(name)),
    dirs: name => {
      const dir = project.source + "/" + name;
      return repo.directory(dir) ? repo.dirs(dir) : [];
    },
  };
}

export function suggest(input, root, extra) {
  const { layout, ...brief } = record(input, "brief");
  const { project, facts, repo } = context({ kind: "custom", ...brief }, root);
  validateModules(brief.roles ?? {}, project, repo, true);
  if (brief.architecture !== undefined) validateBindings(brief.architecture, project, repo, true);
  if (layout !== undefined && (repo || !Array.isArray(layout))) throw new Error("Use a layout array before creation only");
  const paths = repo ? projectLayout(repo, project) : layout && planned(layout.map(name => modulePath(name, project)));
  const library = catalog(extra);
  const found = discover(brief.architecture, paths, project.stack, library.aliases, {
    kind: project.kind, roles: brief.roles, choices: profileChoices(project),
  });
  const { architecture, ...selection } = proposal(brief.architecture, found, library);
  selection.unresolved.push(...found.profileGaps);
  for (const { bindings, requires } of selection.matches) {
    if (bindings) boundaries([{ from: bindings[requires[0]], to: bindings[requires[1]] }], project);
  }
  const reviewed = { ...brief, ...project };
  if (found.roles) reviewed.roles = found.roles;
  if (architecture.length) reviewed.architecture = architecture;
  return { project, facts, ...selection, evidence: found.evidence, brief: reviewed };
}

export function verificationScript({ stack, tier }, commands) {
  const localNodeTools = stack === "javascript" || stack === "typescript";
  return render({ tier, ...commands }, localNodeTools)
    .replace("\nreports=.gmstack/reports", "\n" + guard("VERIFY") + "reports=.gmstack/reports");
}

export function blueprint(input, root, extra, allowFile = false) {
  const { project, repo, facts } = context(input, root, allowFile);
  const { stack, source } = project;
  const review = ["Confirm dependency directions and tools before adoption."];
  let selection;
  if (input.architecture !== undefined) {
    if (input.policies !== undefined && !Array.isArray(input.policies)) throw new Error("Expected a list of policies");
    validateBindings(input.architecture, project, repo);
    const compiled = compileSelection(input.architecture, extra);
    selection = compiled.selection;
    input = { ...input, policies: [...(input.policies ?? []), ...compiled.policies] };
  } else if (extra !== undefined) throw new Error("--library requires architecture groups");
  const { rules, checks } = compileRules(input, project, repo, review, selection);
  if (input.commands !== undefined) keys(input.commands, steps.filter(name => name !== "arch"), "commands");
  for (const [name, args] of Object.entries(input.commands ?? {})) rejectRecursion(args, name);
  if (repo) {
    for (const { from, to } of rules) {
      for (const name of [from, to]) {
        if (!hasModule(repo, project, name)) throw new Error("Missing module: " + name);
      }
    }
  }
  const selected = facts ?? plannedTools(stack, input.tooling);
  const commands = { ...defaults(project, selected), ...input.commands };
  const files = architecture(project, rules, selected, checks);
  if (selection) files[".gmstack/architecture.json"] = JSON.stringify(selection, null, 2) + "\n";
  files["scripts/verify.sh"] = verificationScript(project, commands);
  if (stack === "javascript" && !input.commands?.typecheck && commands.typecheck.includes(".gmstack/check-js.json")) {
    files[".gmstack/check-js.json"] = JSON.stringify({
      compilerOptions: { allowJs: true, checkJs: true, noEmit: true, module: "NodeNext", target: "ES2022" },
      include: ["../" + source],
    }, null, 2) + "\n";
  }
  const ci = ciPreview(input.ci, files);
  const tools = requirements(project, commands, selected, input, rules.length > 0);
  const conflicts = repo ? Object.keys(files).filter(repo.has) : [];
  if (repo && repositoryScope(root) === "nested") {
    review.push("Nested package. Keep CI and cross-package checks at the Git root. The default scanner covers the entire worktree. Use workspace.mjs to share the root scan.");
  }
  if (repo?.has("scripts/verify.sh") || facts?.scripts?.includes("verify")) review.push("Keep the existing verify entry and merge only approved checks.");
  if (repo?.directory(".github/workflows")) review.push("Integrate with existing CI and retain its required jobs.");
  if (facts?.importConfigs?.length) review.push("Keep existing Import Linter rules: " + facts.importConfigs.join(", "));
  if (facts?.typesOnly) review.push(declarationReview);
  if (stack === "typescript" && !facts?.tsconfig) review.push("Provide tsconfig.json for compilation and module resolution.");
  if (conflicts.length) review.push("Review conflicts. Do not overwrite project files.");
  return { project, facts, rules, policies: input.policies ?? [], ...(selection && { selection }), commands, tools, ci, files, conflicts, review };
}
