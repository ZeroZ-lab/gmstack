import { gitReadOptions, hiddenIndexEntry } from "../../gm/scripts/git-read.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, posix } from "node:path";
import { inspectMetadata, repositoryRoot } from "../../init/scripts/files.mjs";
import { guard } from "../../init/scripts/verify-template.mjs";
import { checklistTier } from "../../checklist/scripts/checklist.mjs";
import { scanLog } from "../../gm/scripts/journal.mjs";
import { isLocalOutput } from "../../gm/scripts/local-output.mjs";
import { readSource } from "../../gm/scripts/source-file.mjs";
import { addGoImports } from "./go-workspace.mjs";
import { policyProblem, scriptPolicy } from "./report.mjs";

export const digest = value => createHash("sha256").update(value).digest("hex");
export const configFile = ".gmstack/workspace.json";
const gitOutput = (cwd, args, maxBuffer) => execFileSync("git", [...gitReadOptions, ...args],
  { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer });
const git = (cwd, ...args) => gitOutput(cwd, args, 128 * 1024 * 1024);
const decode = data => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);

// Resolve against the declared map only. A manifest must never cause reads
// from an external directory or the package registry.
function localImport(path, name, spec, names, packages) {
  const workspace = spec.startsWith("workspace:");
  const target = spec.replace(/^(?:workspace|link|file|portal):/, "");
  if (/^(?:file|link|portal):/.test(spec) || /^(?:\.{1,2}\/|\/)/.test(target)) {
    if (posix.isAbsolute(target) || target.includes("\\") || !target) return null;
    const dir = posix.join(path, target).replace(/\/$/, "");
    return packages.has(dir) ? dir : owner(packages, dir) ?? null;
  }
  if (workspace) {
    const alias = /^((?:@[^/]+\/)?[^@/]+)@/.exec(target);
    return names.get(alias?.[1] ?? name) ?? null;
  }
  return names.get(name);
}

function checkDirectory(root, repo, path) {
  if (!repo.directory(path)) throw Error("Missing workspace package: " + path);
  if (repositoryRoot(join(root, path)) !== root) throw Error("Not in the same worktree: " + path);
}

// Preserve explicit edges for every stack. Supplement them with local package
// names, including test and peer consumers that may be absent from a production graph.
function addNodeImports(root, repo, packages) {
  const names = new Map(), manifests = new Map();
  let unresolved = false;
  for (const path of packages.keys()) {
    checkDirectory(root, repo, path);
    const file = path + "/package.json";
    if (!repo.file(file)) continue;
    const manifest = JSON.parse(repo.read(file));
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw Error("Invalid manifest in " + path);
    manifests.set(path, manifest);
    if (!manifest.name) continue;
    if (typeof manifest.name !== "string" || names.has(manifest.name)) throw Error("Ambiguous workspace name in " + path);
    names.set(manifest.name, path);
  }
  for (const [path, manifest] of manifests) {
    const edges = new Set(packages.get(path));
    for (const type of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      if (manifest[type] === undefined) continue;
      if (!manifest[type] || typeof manifest[type] !== "object" || Array.isArray(manifest[type])) {
        throw Error("Invalid " + type + " in " + path);
      }
      for (const [name, spec] of Object.entries(manifest[type])) {
        if (typeof spec !== "string") throw Error("Invalid " + type + " in " + path);
        const dep = localImport(path, name, spec, names, packages);
        if (dep === null) unresolved = true;
        if (dep && dep !== path) edges.add(dep);
      }
    }
    packages.set(path, [...edges]);
  }
  return unresolved;
}

// Walk directory components once per path instead of scanning every package.
function owner(packages, file) {
  for (let i = file.indexOf("/"); i !== -1; i = file.indexOf("/", i + 1)) {
    const prefix = file.slice(0, i);
    if (packages.has(prefix)) return prefix;
  }
}

function packagePath(path) {
  return typeof path === "string" && path.split("/").every(part =>
    /^[\p{L}\p{N}_@][\p{L}\p{N}\p{M}_.@+ -]*$/u.test(part) && part === part.trimEnd());
}

function declarations(config) {
  if (config?.version !== 1 || !Array.isArray(config.packages) || !config.packages.length ||
      Object.keys(config).some(k => !["version", "packages"].includes(k))) throw Error("Expected version 1 workspace packages");
  const packages = new Map();
  for (const item of config.packages) {
    const path = item?.path;
    if (!packagePath(path)) throw Error("Expected a relative workspace package path");
    if (Object.keys(item).some(k => !["path", "dependsOn"].includes(k)) || !Array.isArray(item.dependsOn) ||
        item.dependsOn.some(name => typeof name !== "string")) throw Error("Declare dependsOn for " + path);
    if (packages.has(path)) throw Error("Duplicate workspace package: " + path);
    packages.set(path, item.dependsOn);
  }
  return packages;
}

// Lazy so repositories without a multi-module Go workspace pay no extra
// Git or source-reading cost. Reuse the same bounded inventory if overlapping
// module names require a second pass to locate package directories.
function goSources(root, packages, read = (file, limit) => readSource(file, limit, root)) {
  const args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ":(glob)**/*.go"];
  let names;
  function* files() {
    names ??= decode(gitOutput(root, args, 4 * 1024 * 1024));
    for (const [file] of names.matchAll(/[^\0]+/g)) yield { path: owner(packages, file) ?? ".", file };
  }
  return { files, read };
}

function graph(packages, root, repo, visible, readGo) {
  for (const path of packages.keys()) {
    const parent = owner(packages, path);
    if (parent) throw Error("Overlapping packages: " + parent + " and " + path);
  }
  const unknownNode = addNodeImports(root, repo, packages);
  const unknownGo = addGoImports(repo, visible, packages, goSources(root, packages, readGo));
  return { packages: dependencyOrder(packages), unresolved: unknownNode || unknownGo };
}

// Match depth-first declaration order without depending on the JS call stack.
export function dependencyOrder(packages) {
  const visiting = new Set(), ordered = new Map(), stack = [];
  function enter(path) {
    if (!packages.has(path)) throw Error("Unknown dependency: " + path);
    if (visiting.has(path)) throw Error("Workspace cycle at " + path);
    visiting.add(path);
    stack.push({ path, dependencies: packages.get(path), next: 0 });
  }
  for (const path of packages.keys()) {
    if (ordered.has(path)) continue;
    enter(path);
    while (stack.length) {
      const frame = stack.at(-1);
      if (frame.next < frame.dependencies.length) {
        const dep = frame.dependencies[frame.next++];
        if (!ordered.has(dep)) enter(dep);
      } else {
        visiting.delete(frame.path);
        ordered.set(frame.path, frame.dependencies);
        stack.pop();
      }
    }
  }
  return ordered;
}

function changes(root, base) {
  const names = (...args) => decode(git(root, ...args)).split("\0").slice(0, -1);
  const diff = ["diff", "--name-only", "-z", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=none"];
  const flags = names("ls-files", "-v", "-z");
  if (flags.some(hiddenIndexEntry)) throw Error("Index flags hide paths. Run full verification.");
  return new Set([
    ...names(...diff, base, "HEAD", "--"),
    ...names(...diff, "--cached", "HEAD", "--"),
    ...names(...diff, "--"),
    ...names("ls-files", "--others", "--exclude-standard", "-z").filter(name => !isLocalOutput(name)),
  ]);
}

const metadata = new Set([
  "package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
  "yarn.lock", "bun.lock", "bun.lockb", "go.mod", "go.sum", "go.work", "go.work.sum",
  "pyproject.toml", "setup.cfg", "setup.py", "Pipfile", "Pipfile.lock", "poetry.lock", "pdm.lock", "uv.lock",
]);
const scanSettings = new Set([".gitleaks.toml", ".gitleaksignore"]);
const dependencyInput = name => metadata.has(name) || /^requirements[^/]*\.txt$/.test(name);

function select(packages, files, unresolved, localInputs) {
  if (unresolved) return { selected: [...packages.keys()], reason: "unresolved local dependency" };
  if (localInputs) return { selected: [...packages.keys()], reason: "ignored verification inputs" };
  const selected = new Set();
  let shared = false;
  for (const file of files) {
    const name = posix.basename(file);
    if (dependencyInput(name) || /^[^/]+\.lock$/.test(name)) {
      return { selected: [...packages.keys()], reason: "dependency metadata changed" };
    }
    const path = owner(packages, file);
    if (path) selected.add(path);
    else shared = true;
  }
  if (shared) return { selected: [...packages.keys()], reason: "shared or unmapped change" };
  if (!selected.size) return { selected: [...packages.keys()], reason: "no visible changes" };
  // Topological order guarantees every affected dependency precedes its consumers.
  for (const [path, dependencies] of packages) {
    if (dependencies.some(dep => selected.has(dep))) selected.add(path);
  }
  return { selected: [...packages.keys()].filter(name => selected.has(name)), reason: "changed packages and consumers" };
}

// Compare the entire generated shell around the scanner. An otherwise
// identical function can still use a package-specific config or executable.
// Normalize only the renderer's literal argv lines, declared policy and guard.
const stage = /^(?:run_step|skip_step) (format|lint|typecheck|build|test|arch)(?: '(?:[^'\n]|'\\'')*')+$/gm;
const localPath = '\nexport PATH="$PWD/node_modules/.bin:$PATH"\n';
function scanContract(source) {
  return source.replace(/^policy='gmstack-verify\/v1 tier=[MSC] build=(run|skip) arch=(run|skip)'$/m, "policy")
    .replace("\n" + guard("VERIFY") + "reports=", "\nreports=")
    .replace(localPath, "\n")
    .replace(stage, "stage $1")
    .replace(/^run_step secret-scan 'gmstack_scan'$/m, "run_step secret-scan gmstack_scan");
}

function capabilities() {
  const template = readFileSync(new URL("../references/verify.sh", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const contract = scanContract(template.replace(/^run_step +(format|lint|typecheck|build|test|arch) .+$/gm, "stage $1"));
  return { template, contract, logging: template.match(/^case .*?^esac\n/ms)?.[0] };
}

function sharedScan(dir, source, { template, contract }) {
  if (source === template) return true;
  if (source.includes(localPath) && ["gitleaks", "git", "tar", "xargs"].some(name =>
    lstatSync(join(dir, "node_modules/.bin", name), { throwIfNoEntry: false }))) return false;
  return scanContract(source) === contract;
}

function visibleFiles(root) {
  // Keep Git argument count independent of package count. Check exact paths
  // below, including tracked files that also match an ignore rule.
  const names = ["scripts/verify.sh", "CHECKLIST.md", ...metadata, ...scanSettings, "requirements*.txt"];
  return new Set(decode(git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--",
    configFile, ...names.map(name => ":(glob)**/" + name))).split("\0"));
}

function verificationInputs(root, packages, visible) {
  function requireVisible(name) {
    if (!visible.has(name)) throw Error("Missing or ignored workspace input: " + name);
  }
  const paths = [], goParents = new Set();
  for (const path of [...packages.keys(), "."]) {
    const prefix = path === "." ? "" : path + "/";
    if (isLocalOutput(prefix)) throw Error("Workspace package under local output: " + path);
    requireVisible(prefix + "scripts/verify.sh");
    for (const entry of readdirSync(join(root, path), { withFileTypes: true })) {
      const name = entry.name, file = prefix + name;
      if (name !== "CHECKLIST.md" && !dependencyInput(name) && !scanSettings.has(name)) continue;
      if (!entry.isFile()) throw Error("Expected a regular workspace input: " + file);
      if (name === "go.mod") {
        for (let dir = posix.dirname(path); dir !== "." && !goParents.has(dir); dir = posix.dirname(dir)) {
          goParents.add(dir);
        }
      }
      if (name === "CHECKLIST.md" || name === "package.json") requireVisible(file);
      else if (!visible.has(file)) paths.push(file);
    }
  }
  // Go also searches the directories between a module and the Git root.
  // A private go.work there can shadow the visible workspace declaration.
  for (const dir of goParents) {
    for (const name of ["go.work", "go.work.sum"]) {
      const file = dir + "/" + name;
      const stat = lstatSync(join(root, file), { throwIfNoEntry: false });
      if (!stat) continue;
      if (!stat.isFile()) throw Error("Expected a regular workspace input: " + file);
      if (!visible.has(file)) paths.push(file);
    }
  }
  // Local go.work and lockfiles can legitimately be ignored. Git cannot
  // compare them to a base commit. Bind reuse to their exact current bytes.
  if (!paths.length) return;
  paths.sort();
  const inputs = paths.map(path => {
    const file = join(root, path);
    return [path, lstatSync(file).mode & 0o111, scanLog(file).hash];
  });
  return { paths, digest: digest(JSON.stringify(inputs)) };
}

function entry(root, path, features) {
  const dir = join(root, path);
  const repo = inspectMetadata(dir);
  const source = repo.read("scripts/verify.sh");
  const policy = scriptPolicy(source);
  if (!policy) throw Error("Expected a generated scripts/verify.sh in " + path);
  const tier = repo.has("CHECKLIST.md") ? checklistTier(repo.read("CHECKLIST.md")) : null;
  if (repo.has(".gmstack/reports") && !repo.directory(".gmstack/reports")) throw Error("Invalid report directory");
  const issue = policyProblem(policy, tier);
  if (issue) throw Error(path + ": " + issue);
  const builtin = sharedScan(dir, source, features);
  const central = path !== "." && Boolean(features.logging) && source.includes(features.logging);
  return { path, policy, tier, central, script: digest(source), builtin };
}

function inspectWorkspace(directory) {
  const root = realpathSync(directory);
  const repo = inspectMetadata(root);
  if (decode(git(root, "rev-parse", "--show-toplevel")) !== root + "\n") throw Error("Run at the Git root");
  if (git(root, "ls-files", "-z", "--", ".gmstack/reports/workspace-latest.json").length) {
    throw Error("Workspace evidence must be untracked");
  }
  const visible = visibleFiles(root);
  const configured = repo.has(configFile);
  if (configured && !visible.has(configFile)) throw Error("Missing or ignored workspace input: " + configFile);
  return { root, repo, visible, configured };
}

function wouldIgnoreConfig(root) {
  try {
    git(root, "check-ignore", "-q", "--", configFile);
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw error;
  }
}

// Preview only. A manifest by itself could be a fixture, example or generated
// copy. Add only packages with their own verification policy declaration.
export function discoverWorkspace(directory) {
  const { root, repo, visible, configured } = inspectWorkspace(directory);
  const declared = configured ? declarations(JSON.parse(repo.read(configFile))) : new Map();
  const manifests = new Set(["package.json", "pyproject.toml", "setup.py", "setup.cfg", "Pipfile", "go.mod"]);
  const candidates = new Set(), hints = new Set();
  for (const file of visible) {
    // A cached path can have been deleted from the current checkout.
    if (!file.includes("/") || isLocalOutput(file)) continue;
    if (file.endsWith("/scripts/verify.sh") && repo.has(file)) candidates.add(posix.dirname(posix.dirname(file)));
    if (manifests.has(posix.basename(file)) && repo.has(file)) hints.add(posix.dirname(file));
  }
  const added = [], custom = [], unsupported = [];
  for (const path of [...candidates].sort()) {
    if (declared.has(path)) continue;
    if (!packagePath(path)) {
      unsupported.push(path);
      continue;
    }
    checkDirectory(root, repo, path);
    if (!scriptPolicy(repo.read(path + "/scripts/verify.sh"))) {
      custom.push(path);
      continue;
    }
    added.push(path);
    declared.set(path, []);
  }
  const unmapped = [...hints].filter(path => !candidates.has(path) && !declared.has(path) && !owner(declared, path)).sort();
  // Keep the hand-written order and edges. Inferred edges are displayed
  // separately so a stale inferred dependency is never copied into the draft.
  const draft = declared.size ? {
    version: 1, packages: [...declared].map(([path, dependsOn]) => ({ path, dependsOn })),
  } : null;
  const result = { mode: "discovery", configured, draft, added, custom, unsupported, unmapped };
  if (!draft) return { ...result, ok: false, problem: "No package with a verification entry" };
  const { packages, unresolved } = graph(declared, root, repo, visible);
  if (!visible.has("scripts/verify.sh") || !repo.file("scripts/verify.sh")) {
    return { ...result, ok: false, problem: "Missing or ignored root scripts/verify.sh" };
  }
  if (!configured && wouldIgnoreConfig(root)) {
    return { ...result, ok: false, problem: "Ignored workspace configuration path: " + configFile };
  }
  const localInputs = verificationInputs(root, packages, visible);
  const features = capabilities();
  for (const path of [...packages.keys(), "."]) entry(root, path, features);
  return { ...result, dependencies: Object.fromEntries(packages), unresolved, ...(localInputs && { localInputs }) };
}

export function workspacePlan(directory, since, jobs = 1, readGo) {
  if (!Number.isSafeInteger(jobs) || jobs < 1) throw Error("Expected a positive --jobs count");
  const { root, repo, visible, configured } = inspectWorkspace(directory);
  if (!configured) throw Error("Missing " + configFile + ". Preview a draft with workspace.mjs discover.");
  const raw = repo.read(configFile);
  const { packages, unresolved } = graph(declarations(JSON.parse(raw)), root, repo, visible, readGo);
  const localInputs = verificationInputs(root, packages, visible);
  const mode = since === undefined ? "full" : "incremental";
  const base = since === undefined ? null :
    decode(git(root, "rev-parse", "--verify", "--end-of-options", since + "^{commit}")).trim();
  const { selected, reason } = base ? select(packages, changes(root, base), unresolved, localInputs) :
    { selected: [...packages.keys()], reason: "full verification" };
  selected.push(".");
  const features = capabilities();
  const entries = selected.map(path => entry(root, path, features));
  const shared = entries.at(-1).builtin;
  for (const item of entries) item.deferred = item.central && shared && item.builtin;
  // Preserve the serial v1 identity. A change in concurrency invalidates reuse.
  return { mode, base, selected, reason, ...(jobs > 1 && { jobs }),
    ...(localInputs && { localInputs }), config: digest(raw), dependencies: Object.fromEntries(packages), entries };
}
