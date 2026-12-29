import { readJson } from "../../gm/scripts/json-input.mjs";
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { design } from "./design.mjs";
import { discover } from "./discovery.mjs";
import { detect } from "./inspect.mjs";
import { catalog, keys, record, safePath } from "./library.mjs";
import { inspectPackage, nodeSourceFile, projectLayout } from "./project.mjs";
import { command, rejectRecursion, rejectRecursiveScript } from "./verify-template.mjs";

function readBindings(file) {
  if (file === undefined) return {};
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 1024 * 1024) throw new Error("Expected a regular binding file up to 1 MiB");
  const value = readJson(file, "binding");
  keys(value, ["source", "modules", "testApi", "commands"], "binding");
  if (value.modules !== undefined) record(value.modules, "module binding");
  return value;
}

// Only literal paths can be substituted in a helper. Conditions, export maps
// and build products the inspector cannot resolve need the host's attention.
function nodeEntry(repo, manifest) {
  const exports = manifest.exports;
  const target = exports === undefined ? manifest.main : exports?.["."] ?? exports;
  if (target && typeof target === "object" &&
      Object.keys(target).some(key => !["types", "import", "require", "default"].includes(key))) return;
  const value = typeof target === "string" ? target :
    Object.entries(target ?? {}).find(([key]) => key === "import" || key === "default")?.[1];
  if (value === undefined && exports === undefined && repo.file("index.js")) return "index.js";
  if (typeof value !== "string") return;
  const path = value.replace(/^\.\//, "");
  if (/\.[cm]?js$/.test(path) && path.split("/").every(part => /^[\w][\w.-]*$/.test(part))) return path;
}

export function packageInfo(repo, stack) {
  const runtime = {};
  const put = (key, value) => {
    if (typeof value === "string" && value.trim() && value.length <= 128 && !/[\0\n\r]/.test(value)) {
      runtime[key] = value.trim();
    }
  };
  if (stack === "go") {
    const mod = repo.read("go.mod");
    for (const name of ["go", "toolchain"]) put(name, mod.match(new RegExp("^[ \\t]*" + name + "\\s+(\\S+)", "m"))?.[1]);
    if (repo.has(".go-version")) put(".go-version", repo.read(".go-version").trim());
  } else if (stack === "python") {
    const config = repo.has("pyproject.toml") ? repo.read("pyproject.toml") : "";
    put("requires-python", config.match(/^[ \t]*requires-python\s*=\s*["']([^"'\n]+)["']/m)?.[1]);
    if (repo.has(".python-version")) put(".python-version", repo.read(".python-version").trim());
  } else {
    const manifest = JSON.parse(repo.read("package.json"));
    put("engines.node", manifest.engines?.node);
    put("packageManager", manifest.packageManager);
    for (const file of [".nvmrc", ".node-version"]) if (repo.has(file)) put(file, repo.read(file).trim());
    return { runtime, target: nodeEntry(repo, manifest), scripts: manifest.scripts };
  }
  return { runtime };
}

function sourceChoice(repo, input, override, target) {
  const { stack, source } = input;
  if (stack === "go") {
    if (override !== undefined && override !== ".") throw new Error("Use the Go module root");
    return { source: "." };
  }
  const found = path => stack === "python" ? repo.file(path + "/__init__.py")
    : repo.directory(path) || nodeSourceFile(repo, path, stack);
  if (override !== undefined) {
    if (!found(safePath(override))) throw new Error("Missing source: " + override);
    return { source: override };
  }
  if (source !== undefined && found(safePath(source))) return { source };
  // Unlike a plain brief, the first pass must return every viable choice
  // when the predicted root doesn't exist. Only the selected one is probed.
  const paths = stack === "python" ? ["src", "."].filter(repo.directory).flatMap(dir =>
    repo.dirs(dir).filter(name => /^[A-Za-z_]\w*$/.test(name) && !["tests", "test", "docs"].includes(name))
      .map(name => dir === "." ? name : "src/" + name)) : ["src", "source", "lib"];
  const candidates = paths.filter(found);
  if (!candidates.length && target && nodeSourceFile(repo, target, stack)) candidates.push(target);
  return candidates.length === 1 ? { source: candidates[0] } : { candidates };
}

function endpoints({ modules, custom }) {
  if (modules) return modules;
  if (custom?.type === "forbid") return { from: custom.from, to: custom.to };
  if (custom?.type === "facade") return { via: custom.via, internal: custom.internal };
  return {};
}

function directCommand(args) {
  const words = [...args];
  if (basename(words[0]) === "env") words.shift();
  while (/^[A-Za-z_]\w*=/.test(words[0])) words.shift();
  return [basename(words.shift() ?? ""), ...words];
}

function rewritesFiles(args) {
  let [tool, ...flags] = directCommand(args);
  if (/^(?:python|pypy|py)(?:\d+(?:\.\d+)?)?$/.test(tool) && flags.includes("-m")) {
    [tool, ...flags] = flags.slice(flags.indexOf("-m") + 1);
  }
  if (flags.some(arg => /^(?:--?w|--fix|--fix-only|--write)(?:=|$)/.test(arg))) return true;
  if (tool === "go") {
    const action = /^--?C$/.test(flags[0]) ? flags[2] : /^--?C=/.test(flags[0]) ? flags[1] : flags[0];
    return action === "fmt";
  }
  if (tool === "black" || (tool === "ruff" && flags.includes("format"))) return !flags.includes("--check");
  return false;
}

// gofmt -l and -d can report a difference on stdout and still exit zero.
// Preserve the original argv, output and any nonzero tool status.
function checkGoFormat(args) {
  const [tool, ...flags] = directCommand(args);
  if (tool !== "gofmt") return args;
  if (!flags.some(flag => /^--?[ld](?:=true)?$/.test(flag))) throw new Error("Use gofmt -l or -d for a format check");
  return ["sh", "-ec", 'status=0; files=$("$@") || status=$?; if [ -n "$files" ]; then printf "%s\\n" "$files"; [ "$status" != 0 ] || exit 1; fi; exit "$status"',
    "check-gofmt", ...args];
}

// Resolve direct invocations only. Shell wrappers and chains still require
// review. Keep a digest of each selected script, never its shell text.
function directScript(args, names) {
  if (!args) return;
  const [manager, ...rest] = directCommand(args);
  if (!["npm", "pnpm", "yarn", "bun"].includes(manager)) return;
  const words = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--") break;
    if (["--loglevel", "--log-level", "--userconfig", "--registry", "--cache", "--script-shell"].includes(arg)) i++;
    else if (!arg.startsWith("-")) words.push(arg);
  }
  const [verb, name] = words;
  if (verb === "run" || verb === "run-script") {
    if (!name) throw new Error("Specify a direct package script name");
    return name;
  }
  if (words.includes("run") || words.includes("run-script")) {
    throw new Error("Cannot resolve package script. Use a direct invocation at the package root.");
  }
  if (manager === "npm") return ["start", "stop", "test", "restart"].includes(verb) ? verb : undefined;
  if (names.includes(verb)) return verb;
}

function scriptDigests(scripts, facts, bound, policies) {
  if (!facts.manager) return {};
  const result = new Map();
  function pin(name, stage) {
    if (!name) return;
    if (!facts.scripts.includes(name)) throw new Error("Missing package script: " + name);
    for (const key of ["pre" + name, name, "post" + name]) {
      const text = scripts[key];
      if (typeof text !== "string") continue;
      rejectRecursiveScript(text, "package script " + key);
      if (["format", "lint"].includes(stage) && text.split(/[;&|\n]/).some(part =>
        rewritesFiles(part.trim().split(/\s+/).map(word => word.replace(/^["']|["']$/g, ""))))) {
        throw new Error("Supply a read-only " + stage + " instead of the rewriting package script " + key);
      }
      result.set(key, createHash("sha256").update(text).digest("hex"));
    }
  }
  for (const name of ["format:check", "lint", "typecheck", "build", "test", "arch"]) {
    if (facts.scripts.includes(name)) pin(name, name === "format:check" ? "format" : name);
  }
  for (const [stage, args] of Object.entries(bound.commands)) pin(directScript(args, facts.scripts), stage);
  for (const policy of policies) pin(directScript(policy.command, facts.scripts), "arch");
  pin(directScript(bound.ci?.setup, facts.scripts), "setup");
  return Object.fromEntries(result);
}

function bindCommands(input, commands = {}, facts) {
  keys(commands, ["format", "lint", "typecheck", "build", "test", "secret-scan"], "commands");
  for (const [stage, args] of Object.entries(commands)) {
    if (Object.hasOwn(input.commands ?? {}, stage)) throw new Error("Cannot replace a design command: " + stage);
    command(args, stage);
    rejectRecursion(args, stage);
  }
  const result = { ...input.commands, ...commands };
  for (const [stage, args] of Object.entries(result)) {
    if (["format", "lint"].includes(stage) && rewritesFiles(args)) {
      throw new Error("Supply a read-only " + stage + " command");
    }
    if (input.stack === "go" && stage === "format") result.format = checkGoFormat(args);
    const script = stage === "format" ? "format:check" : stage;
    if (!facts.scripts?.includes(script)) continue;
    const shorthand = stage === "test" && facts.manager === "npm" && isDeepStrictEqual(args, ["npm", "test"]);
    if (!shorthand && !isDeepStrictEqual(args, [facts.manager, "run", script])) {
      throw new Error("Resolve the conflict with the project package script: " + script);
    }
  }
  return result;
}

// Use role discovery as a source of candidates only. Never import another
// scope, template, test or grant from a recommendation into the design.
function resolveModules(decisions, overrides, layout, stack, extra) {
  const evidence = [], unresolved = [];
  const modules = {};
  const groups = decisions.filter(d => Object.keys(endpoints(d)).length);
  keys(overrides, groups.map(d => d.name), "module binding");
  if (!groups.length) return { modules, evidence, unresolved };
  const { aliases } = catalog(extra);
  const choices = [];
  for (const decision of groups) {
    const { name } = decision;
    const slots = endpoints(decision);
    const supplied = Object.hasOwn(overrides, name) ? overrides[name] : {};
    keys(supplied, Object.keys(slots), name);
    const bound = {};
    const pending = [];
    for (const [role, before] of Object.entries(slots)) {
      const explicit = Object.hasOwn(supplied, role);
      const path = explicit ? supplied[role] : before;
      if (layout.has(path)) {
        bound[role] = path;
        choices.push({ scope: name, role, before, path, origin: explicit ? "binding" : "design" });
      } else if (explicit) throw new Error("Missing module for " + name + "." + role + ": " + path);
      else pending.push(role);
    }
    if (pending.length) {
      const found = decision.modules && discover([{ name, modules: bound, roots: ["."] }], layout, stack, aliases, { kind: "custom" });
      for (const role of pending) {
        const before = slots[role];
        const path = found?.architecture[0].modules[role];
        if (path && !before.includes("/")) {
          bound[role] = path;
          choices.push({ scope: name, role, before, path, origin: "layout" });
        } else {
          const candidates = path ? [path] : found?.unresolved.find(gap => gap.role === role)?.candidates ?? [];
          unresolved.push({ scope: name, role, before, candidates });
        }
      }
    }
    modules[name] = bound;
  }
  // Individually unique role matches can still collapse separate boundaries.
  // Only accept this when the project explicitly binds the shared module.
  for (const choice of choices) {
    const { scope, role, path, before, origin } = choice;
    if (origin === "layout" && choices.some(other => other.path === path && other.before !== before)) {
      delete modules[scope][role];
      unresolved.push({ scope, role, before, candidates: [path], reason: "Confirm merged modules explicitly." });
    } else evidence.push(choice);
  }
  for (const group of groups) Object.assign(group.modules ?? group.custom, modules[group.name]);
  return { modules, evidence, unresolved };
}

export function adapt(input, options) {
  const { root, library, bind, suggest, gofmt } = options;
  record(input, "design");
  const repo = inspectPackage(root);
  const changes = readBindings(bind);
  const { stack } = input;
  if (!["go", "python", "javascript", "typescript"].includes(stack)) throw new Error("Specify the design stack");
  const projectFiles = [".github/workflows", ".circleci/config.yml", ".gitlab-ci.yml", "Makefile", "justfile",
    ".pre-commit-config.yaml", ".flake8", "tox.ini", "setup.cfg", ".tool-versions"].filter(repo.has);
  const { runtime, target, scripts } = packageInfo(repo, stack);
  const { source, candidates } = sourceChoice(repo, input, changes.source, target);
  if (!source) {
    if (suggest) return { runtime, projectFiles, bindings: changes, unresolved: [{ role: "source", candidates }] };
    throw new Error("Bind a single source. Candidates: " + candidates.join(", "));
  }

  // Validate the original before applying overrides, including any planned
  // tooling and unused roles. A mapping cannot repair a malformed design.
  const proposed = design(stack === "python" ? { source, ...input } : input, library);
  const { tooling, ...bound } = structuredClone(input);
  bound.source = source;
  const project = { ...proposed.project, source };
  // Always inspect the selected package scripts, even if a supplied command
  // names the very same script. Only disambiguate runners for a missing test.
  const test = input.commands?.test ?? changes.commands?.test;
  const facts = detect(repo, { stack, source, commands: !scripts?.test && test ? { test } : {} });
  bound.commands = bindCommands(input, changes.commands, facts);
  const { modules, evidence, unresolved } = resolveModules(bound.decisions, changes.modules ?? {},
    projectLayout(repo, project), stack, library);
  const entry = stack === "go" ? safePath(facts.module) : stack === "python" ? source.split("/").at(-1)
    : target ? "../../" + target : null;
  if (changes.testApi !== undefined) {
    if (!input.testApi || typeof changes.testApi !== "string" || !changes.testApi.trim() || changes.testApi.includes("\0")) {
      throw new Error("Bind an existing testApi with nonempty helper source");
    }
    bound.testApi = changes.testApi;
  }
  if (bound.testApi?.includes("{{entry}}")) {
    if (!entry) unresolved.push({ role: "testApi", reason: "No unambiguous entry. Bind the helper explicitly." });
    else bound.testApi = bound.testApi.replaceAll("{{entry}}", entry);
  }
  const adaptation = {
    version: 1, source, entry, runtime, evidence, scriptDigests: scriptDigests(scripts, facts, bound, proposed.policies),
    helper: changes.testApi !== undefined ? "binding" : input.testApi ? "design" : null,
  };
  const review = [];
  if (projectFiles.length) review.push("Compare runtime versions and tool choices with " + projectFiles.join(", ") + ".");
  if (source !== proposed.project.source) review.push("Confirm source " + proposed.project.source + " → " + source + ".");
  if (tooling) review.push("Check the inspected project tools against the proposed tooling.");
  if (evidence.some(item => item.origin === "layout")) review.push("Confirm suggested paths and pin them in the binding.");
  if (input.testApi) review.push("Check the public API helper against the local package. Calls have not been executed.");
  else if (proposed.design.decisions.some(d => d.rules.some(rule => rule.file))) {
    review.push("Check inline imports and public calls. Bindings cannot rewrite test bodies.");
  }
  if (target && !repo.file(target)) review.push("Confirm the build produces " + target + " before running the checks.");
  const draft = { project, facts, ...adaptation, projectFiles, bindings: { ...changes, source, modules }, unresolved, review };
  if (unresolved.length) {
    if (suggest) return draft;
    throw new Error("Unresolved bindings: " + unresolved.map(gap =>
      gap.scope ? gap.scope + "." + gap.role + " (" + gap.before + ")" : gap.role + ": " + gap.reason).join(", "));
  }

  const plan = design(bound, library, gofmt, root);
  const changedCommands = Object.keys(plan.commands).filter(stage => !isDeepStrictEqual(plan.commands[stage], proposed.commands[stage]));
  if (changedCommands.length) review.push("Review changed commands: " + changedCommands.join(", ") + ".");
  plan.adaptation = adaptation;
  plan.files[".gmstack/bindings.json"] = JSON.stringify(adaptation, null, 2) + "\n";
  if (Buffer.byteLength(plan.files[".gmstack/bindings.json"]) > 1024 * 1024) throw new Error("Binding report exceeds 1 MiB");
  const previous = plan.conflicts.length;
  plan.conflicts = Object.keys(plan.files).filter(repo.has);
  if (plan.conflicts.length && !previous) review.push("Review conflicts. Do not overwrite project files.");
  plan.review.push(...review);
  if (suggest) {
    const { commands, tools, conflicts, review } = plan;
    return { ...draft, commands, tools, conflicts, review };
  }
  return plan;
}
