#!/usr/bin/env node
// File-level dependency hints. Never load the target project's modules.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { isLocalOutput } from "./local-output.mjs";

const usage = "impact.mjs [-s name,other] [-t substring] [--callers-only] [--files0] [--depth 4] [--limit 50] [--] source-file ...";
const help = `${usage}

Run at the Git root with JS, TS or Python source paths. Use --files0 to
supply a NUL-separated list of project-relative paths on stdin instead.
Numbers show reverse import distance. The arrow points to the imported
file. An input is a direct dependency of a starting file. --callers-only
omits those input hints. A text match can be unrelated to the import graph.

Use -s for exact identifiers and repeat -t for literal snippets. Each
term shows up to six line numbers per file. Follow imports up to --depth
(1–12) and list up to --limit (1–300) candidates. Exit 1 means incomplete
output or skipped sources. Exit 2 means invalid input or unavailable data.
Always check actual usage, dynamic registration and non-code consumers.`;
const extensions = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts"];
const python = /\.(py|pyi)$/;
const unsafe = /^[a-z]:|[\\\x00-\x1f\x7f]|(?:^|\/)(?:\.\.?|\.git)(?:\/|$)/i;
const testFile = /(?:^|\/)(?:__tests__|tests|specs)\/|(?:^|\/)test_|[._](?:test|spec)[.]/;

function options(args) {
  const files = new Set(), symbols = new Set(), literals = new Set();
  let depth = 4, limit = 50, flags = true, files0 = false, callersOnly = false;
  for (let i = 0; i < args.length; i++) {
    const item = args[i];
    if (flags && item === "--") flags = false;
    else if (flags && item === "--callers-only") callersOnly = true;
    else if (flags && item === "--files0") files0 = true;
    else if (flags && item === "-t") {
      const value = args[++i];
      if (!value?.trim() || value.length > 128 || /[\x00-\x1f\x7f]/.test(value)) throw Error(usage);
      literals.add(value);
    } else if (flags && item === "-s" && args[i + 1]) {
      for (const name of args[++i].split(",")) {
        if (!/^[$_\p{ID_Start}][$\p{ID_Continue}]*$/u.test(name)) throw Error(usage);
        symbols.add(name);
      }
    } else if (flags && (item === "--depth" || item === "--limit")) {
      const value = args[++i];
      if (!/^[1-9]\d*$/.test(value) || +value > (item === "--depth" ? 12 : 300)) throw Error(usage);
      if (item === "--depth") depth = +value;
      else limit = +value;
    } else {
      const path = item.replace(/^\.\/+/, "");
      if ((flags && item.startsWith("-")) || !path || path.startsWith("/") || unsafe.test(path)) throw Error(usage);
      files.add(path);
    }
  }
  if (!files.size || symbols.size + literals.size > 24) throw Error(usage);
  return { files, symbols, literals, depth, limit, files0, callersOnly };
}

// Use an explicit, NUL-separated inventory for source archives. Never fall
// back to walking an arbitrary directory when Git is unavailable.
async function inventory(files0) {
  const paths = new Set(), maxBuffer = 16 * 1024 * 1024;
  function add(data, local = false) {
    const list = new TextDecoder("utf-8", { fatal: true }).decode(data).split("\0");
    if (list.pop() !== "") throw Error("expected NUL-separated paths");
    for (const item of list) {
      const path = item.replace(/^\.\/+/, "");
      if (!path || path.startsWith("/") || unsafe.test(path)) throw Error("invalid inventory path");
      if (local && isLocalOutput(path)) continue;
      if (python.test(path) || extensions.includes(posix.extname(path))) paths.add(path);
    }
  }
  if (files0) {
    if (process.stdin.isTTY) throw Error("pipe a NUL-separated file list into --files0");
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > maxBuffer) throw Error("inventory too large");
      chunks.push(chunk);
    }
    add(Buffer.concat(chunks));
  } else {
    const git = (...args) => execFileSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
      { stdio: ["ignore", "pipe", "pipe"], maxBuffer });
    if (git("rev-parse", "--show-prefix").toString().trim()) throw Error("run at the Git worktree root");
    add(git("ls-files", "--cached", "-z"));
    add(git("ls-files", "--others", "--exclude-standard", "-z"), true);
  }
  return paths;
}

function safeSource(path, remaining) {
  let file = ".", stat;
  for (const part of path.split("/")) {
    file = posix.join(file, part);
    stat = lstatSync(file);
    if (stat.isSymbolicLink()) throw Error("symlink");
  }
  if (!stat.isFile() || stat.size > Math.min(remaining, 2 * 1024 * 1024)) throw Error("unsafe file or input limit");
  const bytes = readFileSync(file);
  if (bytes.includes(0)) throw Error("binary");
  return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), size: bytes.length };
}

function jsImports(path, lines, edge) {
  let prefix = "";
  for (const [i, raw] of lines.entries()) {
    const line = prefix + raw.replace(/(?:^|\s)\/\/.*$/, "");
    if (/^\s*(?:\/\*|\*)/.test(line)) continue;
    prefix = line.trimEnd().match(/\b(?:from|(?:import|require)(?:\s*\()?)$/)?.[0] || "";
    const re = /\b(?:from\s*|(?:import|require)\s*(?:\(\s*)?)["'](\.{1,2}\/[^'"\\]+)["']/g;
    for (const [, spec] of line.matchAll(re)) {
      const literal = posix.join(posix.dirname(path), spec);
      if (edge(literal, i)) continue;
      const base = posix.join(posix.dirname(path), spec.split(/[?#]/, 1)[0]);
      if (base !== literal && edge(base, i)) continue;
      const ext = posix.extname(base);
      if ([".js", ".jsx", ".mjs", ".cjs"].includes(ext)) {
        const stem = base.slice(0, -ext.length);
        const types = { ".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };
        for (const suffix of types[ext]) edge(stem + suffix, i);
      } else if (!extensions.includes(ext)) {
        // A dot can belong to the stem of an extensionless import.
        for (const suffix of extensions) {
          edge(base + suffix, i);
          edge(base + "/index" + suffix, i);
        }
      }
    }
  }
}

function pyImports(path, lines, edge) {
  function resolve(name, index, children = []) {
    const dots = name.match(/^\.+/)?.[0].length ?? 0;
    const tail = name.slice(dots).replaceAll(".", "/");
    const roots = dots ? [posix.join(posix.dirname(path), "../".repeat(dots - 1))] : [".", "src"];
    for (const root of roots) {
      const base = posix.join(root, tail);
      function link(module) {
        let found = false;
        for (const ext of [".py", ".pyi"]) {
          if (edge(module + ext, index)) found = true;
          if (edge(module + "/__init__" + ext, index)) found = true;
        }
        return found;
      }
      // from pkg import child usually addresses the child module. Only
      // unresolved names suggest a package re-export.
      const resolved = children.map(child => link(posix.join(base, child)));
      if (!children.length || resolved.includes(false)) link(base);
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].split("#", 1)[0];
    const from = line.match(/^\s*from\s+([\w.]+)\s+import\s+(.+)/);
    if (from) {
      const start = i;
      let list = from[2];
      if (list.startsWith("(")) {
        while (!list.includes(")") && i + 1 < lines.length && i - start < 200) list += " " + lines[++i].split("#", 1)[0];
      }
      resolve(from[1], start, list.replace(/[()]/g, "").split(",").map(p => p.trim().split(/\s/)[0]).filter(Boolean));
    } else if (/^\s*import\s+/.test(line)) {
      for (const group of line.trim().slice(6).split(",")) resolve(group.trim().split(/\s/)[0], i);
    }
    for (const [, name] of line.matchAll(/\b(?:import_module|__import__)\(\s*["']([\w.]+)["']/g)) resolve(name, i);
  }
}

async function main({ files, symbols, literals, depth, limit, files0, callersOnly }) {
  const paths = await inventory(files0);
  const graph = new Map(), reached = new Map(), hits = new Map(), inputs = new Map();
  const unmatched = new Set([...symbols, ...[...literals].map(s => JSON.stringify(s))]);
  let remaining = 64 * 1024 * 1024, skipped = 0;
  const visit = path => {
    if (!paths.has(path)) throw Error("missing or unsupported source: " + path);
    const { text, size } = safeSource(path, remaining);
    remaining -= size;
    function edge(target, index) {
      if (!paths.has(target)) return false;
      if (!callersOnly && files.has(path) && !files.has(target) && !inputs.has(target)) {
        inputs.set(target, { file: path, line: index + 1 });
      }
      if (!graph.has(target)) graph.set(target, new Map());
      const consumers = graph.get(target);
      if (target !== path && !consumers.has(path)) consumers.set(path, index + 1);
      return true;
    }
    const lines = text.split(/\r?\n/);
    (python.test(path) ? pyImports : jsImports)(path, lines, edge);
    if ((symbols.size || literals.size) && !files.has(path)) {
      const names = new Map();
      function record(key, n) {
        unmatched.delete(key);
        if (!names.has(key)) names.set(key, []);
        const positions = names.get(key);
        if (positions.length <= 6 && positions.at(-1) !== n) {
          positions.push(positions.length < 6 ? n : "...");
        }
      }
      for (const [i, line] of lines.entries()) {
        if (symbols.size) {
          for (const [token] of line.matchAll(/[$\p{ID_Continue}]+/gu)) {
            if (symbols.has(token)) record(token, i + 1);
          }
        }
        for (const value of literals) {
          if (line.includes(value)) record(JSON.stringify(value), i + 1);
        }
      }
      if (names.size) hits.set(path, names);
    }
  };
  for (const f of files) {
    visit(f);
    reached.set(f, { distance: 0 });
  }
  for (const other of paths) {
    if (files.has(other)) continue;
    try { visit(other); } catch { inputs.delete(other); skipped++; }
  }

  // Map insertion order gives one shortest path even in a cyclic graph.
  for (const [target, { distance }] of reached) {
    for (const [file, line] of graph.get(target) ?? []) {
      if (!reached.has(file)) reached.set(file, { distance: distance + 1, line, target });
    }
  }
  // A data consumer can share a field name without importing the producer.
  // Keep those text matches visibly separate from import paths.
  const all = new Set([...reached.keys(), ...hits.keys(), ...inputs.keys()]);
  for (const f of files) all.delete(f);
  const rank = f => Number(!hits.has(f)) * 2 + Number(testFile.test(f));
  const distance = f => reached.get(f)?.distance ?? Infinity;
  const proximity = f => inputs.has(f) ? Math.min(distance(f), 1.5) : distance(f);
  const shown = [...all].filter(f => distance(f) <= depth || hits.has(f) || inputs.has(f))
    .sort((a, b) => rank(a) - rank(b) || proximity(a) - proximity(b) || a.localeCompare(b, "en")).slice(0, limit);
  console.log("Possible paths (one per file). Verify actual calls, registration and data flow.");
  for (const file of shown) {
    const entry = reached.get(file), names = hits.get(file), input = inputs.get(file);
    const detail = names ? "  " + [...names].map(([key, n]) => key + ":" + n.join(",")).join(" ") : "";
    let path;
    if (distance(file) <= depth) path = entry.distance + "  " + file + ":" + entry.line + " <- " + entry.target;
    else if (input) path = "input  " + file + "  via " + input.file + ":" + input.line;
    else path = "text  " + file + ":" + names.values().next().value[0];
    console.log(path + detail);
  }
  const omitted = all.size - shown.length;
  if (unmatched.size) console.error("No external matches in scanned sources for " + [...unmatched].join(", "));
  if (skipped || omitted) {
    console.error("Incomplete: " + skipped + " skipped sources, " + omitted + " omitted candidates.");
    process.exitCode = 1;
  }
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") console.log(help);
  else await main(options(args));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
