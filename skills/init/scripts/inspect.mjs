import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { rejectRecursiveScript } from "./verify-template.mjs";

// Read only package metadata and directory entries, never the package's code.
export function inspect(root) {
  if (!lstatSync(root).isDirectory()) throw new Error("Expected a real package directory");
  function stat(name) {
    let file = root;
    let info;
    for (const part of name.split("/")) {
      if (info && !info.isDirectory()) return;
      file = join(file, part);
      info = lstatSync(file, { throwIfNoEntry: false });
      if (!info) return;
      if (info.isSymbolicLink()) throw new Error("Refusing symlink: " + name);
    }
    return info;
  }
  function read(name) {
    const info = stat(name);
    if (!info?.isFile() || info.size > 1024 * 1024) throw new Error("Invalid manifest: " + name);
    return readFileSync(join(root, name), "utf8");
  }
  const has = name => Boolean(stat(name));
  const dirs = name => readdirSync(join(root, name), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const rootFiles = () => readdirSync(root, { withFileTypes: true }).filter(entry => entry.isFile()).map(entry => entry.name);
  return { has, read, dirs, rootFiles, directory: name => stat(name)?.isDirectory() };
}

function nodeFacts(repo, input) {
  const manifest = JSON.parse(repo.read("package.json"));
  const candidates = ["src", "source", "lib"].filter(repo.directory);
  if (input.source === undefined && candidates.length !== 1) throw new Error("Specify a single source directory");
  const source = input.source ?? candidates[0];
  const hasEntry = extensions => extensions.some(ext => repo.has(source + "/index." + ext));
  const js = hasEntry(["js", "jsx", "mjs", "cjs"]);
  const ts = hasEntry(["ts", "tsx", "mts", "cts"]);
  if (!input.stack && js && ts) throw new Error("Mixed entry points. Specify stack");
  const stack = input.stack ?? (ts || (!js && repo.has("tsconfig.json")) ? "typescript" : "javascript");
  const locked = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["package-lock.json", "npm"],
    ["npm-shrinkwrap.json", "npm"], ["bun.lock", "bun"], ["bun.lockb", "bun"]]
    .filter(([name]) => repo.has(name)).map(([, tool]) => tool);
  const manager = manifest.packageManager?.split("@")[0] ?? locked[0] ?? "npm";
  if (!["npm", "pnpm", "yarn", "bun"].includes(manager) || locked.some(tool => tool !== manager)) {
    throw new Error("Unsupported or conflicting package manager");
  }
  const deps = { ...manifest.dependencies, ...manifest.devDependencies };
  const scripts = Object.keys(manifest.scripts ?? {}).filter(name => typeof manifest.scripts[name] === "string"
    && manifest.scripts[name].trim().length);
  // Catch common hazards in selected scripts. A human still reviews the full chain.
  for (const step of ["format:check", "lint", "typecheck", "build", "test", "arch"]) {
    const key = step === "format:check" ? "format" : step;
    if (!scripts.includes(step) || Object.hasOwn(input.commands ?? {}, key)) continue;
    for (const name of ["pre" + step, step, "post" + step]) {
      const text = manifest.scripts[name];
      if (typeof text !== "string") continue;
      rejectRecursiveScript(text, "package script " + name);
      if (["format", "lint"].includes(key) && /(?:^|\s)--(?:fix|write)(?=$|[\s;&|])/.test(text)) {
        throw new Error("Supply a read-only commands." + key + " instead of the rewriting package script " + name);
      }
    }
  }
  const tools = ["xo", "tsd", "typescript", "eslint", "prettier", "vitest", "jest"].filter(tool => Object.hasOwn(deps, tool));
  const runners = tools.filter(name => name === "vitest" || name === "jest");
  if (runners.length > 1 && !scripts.includes("test") && !input.commands?.test) {
    throw new Error("Multiple test runners. Specify commands.test");
  }
  return {
    stack, source, manager, scripts, tools, test: runners.length === 1 ? runners[0] : undefined,
    editorconfig: repo.has(".editorconfig"), types: Boolean(manifest.types),
    jsconfig: repo.has("jsconfig.json"), tsconfig: repo.has("tsconfig.json"),
  };
}

export function detect(repo, input) {
  if (input.stack !== undefined && !["typescript", "javascript", "go", "python"].includes(input.stack)) {
    throw new Error("Unsupported stack");
  }
  const manifests = [["package.json", "node"], ["pyproject.toml", "python"], ["go.mod", "go"]]
    .filter(([file]) => repo.has(file));
  if (!repo.has("pyproject.toml") && (repo.has("setup.py") || repo.has("src/setup.py") ||
      (repo.has("setup.cfg") && /^\[metadata\]/m.test(repo.read("setup.cfg"))))) {
    manifests.push(["setup", "python"]);
  }
  let selected = ["typescript", "javascript"].includes(input.stack) ? "node" : input.stack;
  if (selected === undefined && manifests.length === 1) selected = manifests[0][1];
  if (!manifests.some(([, lang]) => selected === lang)) {
    throw new Error("Specify one stack and select its package root with --root");
  }
  if (selected === "node") return nodeFacts(repo, input);
  if (selected === "go") {
    const module = repo.read("go.mod").match(/^[ \t]*module\s+(\S+)/m)?.[1];
    if (!module) throw new Error("Missing module in go.mod");
    return { stack: "go", source: ".", module };
  }
  const config = repo.has("pyproject.toml") ? repo.read("pyproject.toml") : "";
  let source = input.source;
  if (source === undefined) {
    const packages = [];
    for (const dir of repo.directory("src") ? ["src", "."] : ["."]) {
      for (const name of repo.dirs(dir).filter(s => /^[A-Za-z_]\w*$/.test(s))) {
        const path = dir === "." ? name : dir + "/" + name;
        if (!["tests", "test", "docs"].includes(name) && repo.has(path + "/__init__.py")) packages.push(path);
      }
    }
    if (packages.length !== 1) throw new Error("Specify source as the Python import package directory");
    source = packages[0];
  }
  const tools = ["mypy", "ruff", "pyright", "pytest", "importlinter"].filter(tool =>
    new RegExp("^\\[tool\\." + tool + "(?:\\.|\\])", "m").test(config));
  const mypyFiles = /^\[tool\.mypy\][^\[]*?\n[ \t]*files\s*=/m.test(config);
  const importConfigs = [".importlinter", "importlinter.toml"].filter(repo.has);
  if (tools.includes("importlinter")) importConfigs.push("pyproject.toml");
  if (repo.has("setup.cfg") && /^\[importlinter\]/m.test(repo.read("setup.cfg"))) importConfigs.push("setup.cfg");
  return { stack: "python", source, tools, mypyFiles, importConfigs, build: /^\[build-system\]/m.test(config) };
}
