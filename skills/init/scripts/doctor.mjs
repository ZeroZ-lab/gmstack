#!/usr/bin/env node
import { readJson } from "../../gm/scripts/json-input.mjs";
// Inventory metadata and executable locations. Do not invoke inspected tools.
import { accessSync, constants, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { inspectMetadata, repositoryRoot, repositoryScope } from "./files.mjs";
import { packageInfo } from "./adapt.mjs";
import { declarationsOnly, declarationReview } from "./project.mjs";
import { checklistTier } from "../../checklist/scripts/checklist.mjs";
import { policyProblem, projectPolicy } from "../../verify/scripts/report.mjs";
import { check } from "../../gm/scripts/check-playbooks.mjs";

const usage = "doctor.mjs [--root package] [--plan preview.json|-] [--json]";
const key = /^[a-zA-Z0-9_][a-zA-Z0-9_.+-]*$/;
const record = value => value && typeof value === "object" && !Array.isArray(value);
const nodeTools = new Map([["dependency-cruiser", "depcruise"], ["typescript", "tsc"]]);
const nodePackages = new Map([...nodeTools].map(([pkg, bin]) => [bin, pkg]));

function inspectCI(repo, root) {
  const files = [".circleci/config.yml", ".gitlab-ci.yml"].filter(repo.file);
  if (repo.directory(".github/workflows")) {
    const names = readdirSync(join(root, ".github/workflows")).sort();
    for (const name of names) {
      if (/^[\w.-]+\.ya?ml$/.test(name) && repo.file(".github/workflows/" + name)) files.push(".github/workflows/" + name);
    }
  }
  const hints = new Set();
  const version = /^(?:v|pypy-)?\d+(?:\.(?:\d+|x)){0,3}t?$/;
  for (const file of files) {
    hints.add(file);
    let list;
    function add(name, value) {
      const pin = value.trim().replace(/^(['"])(.*)\1$/, "$2");
      if (version.test(pin)) hints.add(file + " " + name + ": " + pin);
    }
    for (const line of repo.read(file).split(/\r?\n/)) {
      const text = line.replace(/\s+#.*$/, "").trim();
      if (!text || text.startsWith("#")) continue;
      const indent = line.length - line.trimStart().length;
      if (list && indent > list.indent && text.startsWith("- ")) {
        add(list.name, text.slice(2));
        continue;
      }
      list = undefined;
      const pair = text.match(/^(?:-\s+)?(node|python|go)(-version)?\s*:\s*(.*)$/);
      if (pair) {
        const name = pair[1] + (pair[2] ?? "");
        if (!pair[3]) list = { indent, name };
        else if (/^\[[\d"'vx.\s,]+\]$/.test(pair[3])) hints.add(file + " " + name + ": " + pair[3]);
        else add(name, pair[3]);
      } else if (/^-\s*\{/.test(text)) {
        for (const [, name, value] of text.matchAll(/[,{]\s*((?:node|python|go)(?:-version)?)\s*:\s*([^,}]+)/g)) add(name, value);
      }
    }
  }
  return [...hints];
}

// Config sections and direct tool names are hints. A Ruff rule comment or
// [tool.ruff.lint.isort] does not mean the separate isort package is installed.
function pythonHints(repo, detected) {
  const names = ["ruff", "black", "pytest", "flake8", "mypy", "pyright", "isort", "unittest"];
  const direct = new RegExp("(?:^|[\\s=,'\"\\[])(" + names.join("|") + ")(?=$|[\\s<>=~!,;'\"\\[\\]])", "gi");
  for (const file of ["pyproject.toml", "setup.cfg", "tox.ini", ".pre-commit-config.yaml", ".flake8", "requirements-dev.txt"]) {
    if (!repo.file(file)) continue;
    if (file === ".flake8") detected.add("flake8");
    for (const line of repo.read(file).split(/\r?\n/)) {
      const text = line.split("#", 1)[0].trim();
      if (!text) continue;
      const section = text.match(/^\[(?:tool\.)?(\w+)(?:\.[\w.-]+)?\]$/);
      if (section) {
        if (names.includes(section[1])) detected.add(section[1]);
        continue;
      }
      for (const [, name] of text.matchAll(direct)) detected.add(name.toLowerCase());
    }
  }
}

// Match the generator's conventional source entries. A tsconfig can also
// type-check JavaScript and a .d.ts companion is not a TypeScript runtime.
function nodeStacks(repo, typesOnly, review) {
  const sources = ["src", "source", "lib"].filter(repo.directory);
  const bases = sources.length ? sources.map(dir => dir + "/index.") : ["index."];
  const has = extensions => bases.some(base => extensions.some(ext => repo.file(base + ext)));
  const js = has(["js", "jsx", "mjs", "cjs"]);
  const ts = has(["ts", "tsx", "mts", "cts"]);
  const config = repo.file("tsconfig.json");
  if (ts && !config) review.push("Check the compiler configuration for the TypeScript entry without tsconfig.json.");
  if (js && ts) {
    review.push("Mixed entry points. Confirm the source directory and stack before generating checks.");
    return ["javascript", "typescript"];
  }
  return [ts || (!js && (config || typesOnly)) ? "typescript" : "javascript"];
}

function nodeRequirements(manifest, repo, problems, review) {
  const range = manifest.engines?.node;
  if (typeof range === "string") {
    const minimum = range.trim().match(/^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
    if (!minimum) review.push("Check engines.node against the selected runtime.");
    else {
      const installed = process.versions.node.split(".").map(Number);
      const delta = minimum.slice(1).map((v, i) => installed[i] - Number(v ?? 0)).find(n => n !== 0);
      if (delta < 0) problems.push("Running Node is below engines.node");
    }
  }
  const managers = new Set();
  if (typeof manifest.packageManager === "string") managers.add(manifest.packageManager.split("@")[0]);
  for (const [file, manager] of Object.entries({ "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn",
    "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "bun.lockb": "bun", "bun.lock": "bun" })) {
    if (repo.file(file)) managers.add(manager);
  }
  if (managers.size > 1) problems.push("Conflicting package manager declarations or lockfiles");
}

function locate(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch { return false; }
}

function toolInfo(name, root, repo, local, review) {
  const localDir = join(root, "node_modules/.bin");
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(isAbsolute);
  if (local) dirs.unshift(localDir);
  const endings = process.platform === "win32" ? ["", ".cmd", ".exe", ".bat"] : [""];
  const path = dirs.flatMap(dir => endings.map(ext => join(dir, name + ext))).find(locate);
  let version;
  if (path && dirname(path) === localDir) {
    const pkg = "node_modules/" + (nodePackages.get(name) ?? name) + "/package.json";
    // pnpm commonly links the package directory. Do not follow links to
    // read metadata outside the inspected package just to display a version.
    if (lstatSync(join(root, "node_modules")).isSymbolicLink() ||
        lstatSync(dirname(join(root, pkg)), { throwIfNoEntry: false })?.isSymbolicLink()) {
      review.push("Check the linked package version for " + name);
    } else if (repo.file(pkg)) {
      const declared = JSON.parse(repo.read(pkg)).version;
      if (typeof declared === "string" && /^[\w.+-]{1,64}$/.test(declared)) version = declared;
    }
  } else if (name === "node" && path === process.execPath) version = process.versions.node;
  return { name, path: path ?? null, version };
}

function executablePath(name, root, problems) {
  if (!name.includes("/")) return false;
  if (name.split("/").includes("..") || /[\0\r\n]/.test(name)) throw Error("Unsafe tool path");
  if (!locate(resolve(root, name))) problems.push("Missing executable: " + name);
  return true;
}

function planRequirements(plan, manifest, root, problems, review) {
  if (!record(plan) || !Array.isArray(plan.tools) || !record(plan.commands)) throw Error("Expected a blueprint with tools and commands");
  // A preview lists package names and executable names. Direct commands
  // remain mandatory even if another stage uses the same Python module.
  const tools = new Set(), direct = new Set();
  for (const name of plan.tools) {
    if (typeof name !== "string") throw Error("Invalid tool name");
    if (executablePath(name, root, problems)) continue;
    if (!key.test(name)) throw Error("Invalid tool name");
    tools.add(nodeTools.get(name) ?? name);
  }
  for (const [stage, args] of Object.entries(plan.commands)) {
    if (args === null) continue;
    if (!key.test(stage) || !Array.isArray(args) || !args.length || args.some(a => typeof a !== "string" || /[\0\r\n]/.test(a)) ||
        !args[0].trim()) throw Error("Invalid stage command");
    const words = [...args];
    if (words[0] === "env") {
      tools.add(words.shift());
      while (/^[A-Za-z_]\w*=/.test(words[0])) words.shift();
    }
    const [bin, run, script] = words;
    if (!bin) throw Error("Missing executable in stage command");
    if (bin === "gmstack_scan") {
      for (const name of ["git", "gitleaks", "tar", "xargs"]) tools.add(name);
    } else if (!executablePath(bin, root, problems)) {
      if (!key.test(bin)) throw Error("Invalid executable name");
      direct.add(bin);
    }
    if (["npm", "pnpm", "yarn", "bun"].includes(bin)) {
      const target = ["run", "run-script"].includes(run) ? script : bin === "npm" && run === "test" ? "test" : undefined;
      if (target && /^[\w:.-]+$/.test(target)) {
        const command = manifest?.scripts?.[target];
        if (typeof command !== "string" || !command.trim()) problems.push("Missing package script: " + bin + " run " + target);
      } else if (run === "run" || run === "run-script") review.push("Check the package script arguments for " + stage);
    }
    if (run === "-m" && /(?:^|\/)python[\d.]*$/.test(bin) && key.test(script ?? "")) {
      if (script === "build" || script === "pytest") tools.delete(script);
      review.push("Check Python module availability for " + script);
    }
  }
  return new Set([...tools, ...direct]);
}

// Version managers typically search ancestors. Only inspect applicable pins,
// never crossing the physical Git boundary or following a linked pin.
function inheritedPins(root, top, local, stacks, runtime, review) {
  const sources = {};
  if (!top || root === top) return sources;
  const pins = new Set();
  if (stacks.includes("python")) pins.add(".python-version");
  if (stacks.includes("go")) pins.add(".go-version");
  if (stacks.some(stack => ["javascript", "typescript"].includes(stack))) pins.add(".nvmrc").add(".node-version");
  for (const file of pins) if (local.has(file)) pins.delete(file);
  for (let parent = dirname(root); pins.size; parent = dirname(parent)) {
    const repo = inspectMetadata(parent);
    for (const file of pins) {
      if (!repo.has(file)) continue;
      pins.delete(file);
      const source = relative(top, join(parent, file));
      const pin = repo.read(file).trim();
      if (pin.length > 0 && pin.length <= 128 && !/[\0\n\r]/.test(pin)) {
        sources[file] = source;
        runtime[file] = pin;
      } else review.push("Check version file " + source);
    }
    if (parent === top || dirname(parent) === parent) break;
  }
  return sources;
}

async function readPreview(path) {
  const limit = 16 * 1024 * 1024;
  if (path !== "-") {
    const info = lstatSync(path);
    if (!info.isFile() || info.size > limit) throw Error("Expected a regular preview up to 16 MiB");
    return readJson(path, "blueprint preview");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > limit) throw Error("Expected a preview up to 16 MiB");
    chunks.push(chunk);
  }
  return readJson(Buffer.concat(chunks, size), "blueprint preview");
}

async function doctor({ root = ".", plan }) {
  const repo = inspectMetadata(root);
  root = realpathSync(root);
  const problems = [], review = [], detected = new Set(), runtime = {};
  const top = repositoryRoot(root);
  const scope = repositoryScope(root, top);
  const manifest = repo.file("package.json") ? JSON.parse(repo.read("package.json")) : undefined;
  const stacks = [];
  if (manifest !== undefined && !record(manifest)) throw Error("Invalid package manifest");
  if (manifest) {
    nodeRequirements(manifest, repo, problems, review);
    const typesOnly = declarationsOnly(manifest.exports);
    stacks.push(...nodeStacks(repo, typesOnly, review));
    if (typesOnly) {
      detected.add("types-only root");
      review.push(declarationReview);
    }
    const deps = { ...manifest.dependencies, ...manifest.devDependencies };
    for (const name of ["prettier", "eslint", "typescript", "jest", "vitest", "ava", "mocha", "xo", "tsd", "biome", "@biomejs/biome"]) {
      if (Object.hasOwn(deps, name)) detected.add(name);
    }
    for (const name of ["test", "lint", "format:check", "build", "arch", "typecheck", "verify"]) {
      if (typeof manifest.scripts?.[name] === "string") detected.add("script:" + name);
    }
  }
  if (repo.file("pyproject.toml") || repo.file("setup.cfg") || repo.file("setup.py")) {
    stacks.push("python");
    pythonHints(repo, detected);
  }
  if (repo.file("go.mod")) stacks.push("go");
  for (const stack of stacks) Object.assign(runtime, packageInfo(repo, stack).runtime);
  const inherited = inheritedPins(root, top, repo, stacks, runtime, review);
  for (const file of [".nvmrc", ".node-version"]) {
    const pin = runtime[file]?.match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
    if (!pin && runtime[file]) review.push("Check Node version alias in " + (inherited[file] ?? file));
    if (pin && pin.slice(1).some((part, i) => part && part !== process.versions.node.split(".")[i])) {
      problems.push((inherited[file] ?? file) + " differs from running Node " + process.versions.node);
    }
  }
  const plugin = fileURLToPath(new URL("../../../", import.meta.url));
  const metadata = name => JSON.parse(readFileSync(join(plugin, name), "utf8"));
  const manifests = ["package.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json"]
    .filter(name => existsSync(join(plugin, name)));
  const version = manifests.length ? metadata(manifests[0]).version : undefined;
  if (!version) problems.push("No installed plugin version found");
  for (const name of manifests.slice(1)) {
    if (metadata(name).version !== version) problems.push("Plugin version mismatch in " + name);
  }
  const inventory = check(top ?? root);
  problems.push(...inventory.problems);
  review.push(...inventory.notes);
  const policy = projectPolicy(root);
  let tier;
  if (repo.file("CHECKLIST.md")) {
    try { tier = checklistTier(repo.read("CHECKLIST.md")); }
    catch (error) { problems.push(error.message); }
  }
  if (policy) {
    const issue = policyProblem(policy, tier);
    if (issue) problems.push(issue);
  } else review.push("No generated policy. Inspect the existing verification entry.");
  if (scope === "nested") review.push("Use the Git root for workspace CI and the shared scan.");
  if (scope === "export") review.push("Source export. No local Git history or staging evidence.");
  const preview = plan === undefined ? undefined : await readPreview(plan);
  const required = preview === undefined ? new Set(["node", "git"]) : planRequirements(preview, manifest, root, problems, review);
  if (preview?.project?.tier && tier && preview.project.tier !== tier) problems.push("Preview tier differs from CHECKLIST.md");
  if (preview?.project?.stack && !stacks.includes(preview.project.stack)) review.push("Confirm the preview stack against package metadata.");
  if (preview === undefined) review.push("Supply --plan to check proposed commands.");
  const local = preview && (preview.project?.stack ?
    ["javascript", "typescript"].includes(preview.project.stack) : Boolean(manifest));
  const tools = [...required].sort().map(name => toolInfo(name, root, repo, local, review));
  for (const tool of tools) if (!tool.path) problems.push("Missing executable: " + tool.name);
  const ci = inspectCI(repo, root);
  if (scope === "nested") {
    ci.push(...inspectCI(inspectMetadata(top), top).map(hint => "Git root " + hint));
  }
  return { version, node: process.versions.node, scope, stacks, runtime, inherited, ci,
    detected: [...detected].sort(), policy, tier, tools, problems: [...new Set(problems)], review: [...new Set(review)] };
}

try {
  const { values } = parseArgs({ options: {
    root: { type: "string" }, plan: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean" },
  } });
  if (values.help) console.log(usage);
  else {
    const data = await doctor(values);
    if (values.json) console.log(JSON.stringify(data));
    else {
      console.log("gmstack " + data.version + " · Node " + data.node + " · " + data.scope + " · " + data.stacks.join(", "));
      for (const [name, value] of Object.entries(data.runtime)) console.log((data.inherited[name] ?? name) + " " + value);
      for (const hint of data.ci) console.log("CI " + hint);
      for (const name of data.detected) console.log("Detected " + name);
      for (const { name, path, version } of data.tools) console.log(name, path ?? "missing", version ?? "");
      for (const message of data.review) console.log("Review " + message);
      for (const message of data.problems) console.log("Problem " + message);
    }
    if (data.problems.length) process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid JSON input or manifest" : error.message);
  process.exitCode = 2;
}
