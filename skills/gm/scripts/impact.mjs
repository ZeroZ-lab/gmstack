#!/usr/bin/env node
// File-level dependency hints. Never load the target project's modules.
import { execFileSync } from "node:child_process";
import { posix } from "node:path";
import { goPackages } from "./go-impact.mjs";
import { typescriptTarget } from "./ts-impact.mjs";
import { readSource, sourceLines } from "./source-file.mjs";
import { isLocalOutput } from "./local-output.mjs";

const usage = "impact.mjs [-s name,other] [-t substring] [--json] [--callers-only] [--files0] [--depth 4] [--limit 50] [--] source-file ...";
const help = `${usage}

Run at the Git root with JS, TS, Python or Go source paths. Use --files0
to supply a NUL-separated list of project-relative paths on stdin instead.
For .go starts, include the nearest go.mod for each module. Use -s to find
same-package names. Include tsconfig.json and its local JSON bases for
TypeScript path aliases. Numbers show reverse import distance.
The arrow points to the imported file or Go package directory. An input is
a direct dependency of a starting file. --callers-only omits input hints.
A text match can be unrelated to the import graph.
Use --json for versioned candidates, matching lines and incomplete results.

Use -s for exact identifiers and repeat -t for literal snippets. Each
term shows up to six line numbers per file. Follow imports up to --depth
(1–12) and list up to --limit (1–300) candidates. Exit 1 means incomplete
output or skipped sources. Exit 2 means invalid input or unavailable data.
Read up to 2 MiB per file and 64 MiB in total. Limit stdin to 16 MiB.
Always check actual usage, dynamic registration and non-code consumers.`;
const extensions = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts"];
const python = /\.(py|pyi)$/;
const typescript = /\.(?:[cm]?ts|tsx)$/;
const unsafe = /^[a-z]:|\/\/|[\\\x00-\x1f\x7f]|(?:^|\/)(?:\.\.?|\.git)(?:\/|$)/i;
const testFile = /(?:^|\/)(?:__tests__|tests|specs)\/|(?:^|\/)test_|[._](?:test|spec)[.]/;

function options(args) {
  const files = new Set(), symbols = new Set(), literals = new Set();
  let depth = 4, limit = 50, flags = true, files0 = false, callersOnly = false, json = false;
  for (let i = 0; i < args.length; i++) {
    const item = args[i];
    if (flags && item === "--") flags = false;
    else if (flags && item === "--callers-only") callersOnly = true;
    else if (flags && item === "--json") json = true;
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
  return { files, symbols, literals, depth, limit, files0, callersOnly, json };
}

// Use an explicit, NUL-separated inventory for source archives. Never fall
// back to walking an arbitrary directory when Git is unavailable.
async function inventory(files0, includeGo, includeOther, includeConfigs) {
  const paths = new Set(), manifests = new Set(), maxBuffer = 16 * 1024 * 1024;
  const configs = { roots: new Set(), bases: [] };
  function add(data, local = false) {
    // A BOM here belongs to the first filename. Avoid allocating a string
    // array for every entry, including unrelated files and duplicates.
    const list = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    if (list && !list.endsWith("\0")) throw Error("expected NUL-separated paths");
    let start = 0, bases, used = 1;
    while (start < list.length) {
      const end = list.indexOf("\0", start);
      const path = list.slice(start, end).replace(/^\.\/+/, "");
      start = end + 1;
      if (!path || path.startsWith("/") || unsafe.test(path)) throw Error("invalid inventory path");
      if (local && isLocalOutput(path)) continue;
      if (includeGo && (path === "go.mod" || path.endsWith("/go.mod"))) manifests.add(path);
      else if (includeGo && path.endsWith(".go")) paths.add(path);
      else if (includeConfigs && /\.jsonc?$/.test(path)) {
        if (posix.basename(path) === "tsconfig.json") configs.roots.add(path);
        else {
          // Only extends needs arbitrary JSON names. Keep them NUL-delimited
          // without retaining a string and a Set entry per unrelated file.
          bases ??= Buffer.alloc(data.length + 1);
          used += bases.write(path, used) + 1;
        }
      } else if (includeOther && (python.test(path) || extensions.includes(posix.extname(path)))) paths.add(path);
    }
    if (bases) configs.bases.push(bases.subarray(0, used));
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
  return { paths, manifests, configs };
}

function jsImports(path, lines, edge, resolveTS) {
  const typed = typescript.test(path);
  let prefix = "";
  let i = -1;
  for (const raw of lines) {
    i++;
    if (!raw) continue;
    const line = prefix + raw.replace(/(?:^|\s)\/\/.*$/, "");
    if (/^\s*(?:\/\*|\*)/.test(line)) continue;
    prefix = line.trimEnd().match(/\b(?:from|(?:import|require)(?:\s*\()?)$/)?.[0] || "";
    const re = /\b(?:from\s*|(?:import|require)\s*(?:\(\s*)?)["']([^'"\\]+)["']/g;
    for (const [, spec] of line.matchAll(re)) {
      if (typed) {
        const target = resolveTS(path, spec);
        if (target) edge(target, i);
        continue;
      }
      if (!/^\.{1,2}\//.test(spec)) continue;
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
  let i = -1;
  for (const raw of lines) {
    i++;
    if (!raw) continue;
    const line = raw.split("#", 1)[0];
    const from = line.match(/^\s*from\s+([\w.]+)\s+import\s+(.+)/);
    if (from) {
      const start = i;
      let list = from[2];
      if (list.startsWith("(")) {
        while (!list.includes(")") && i - start < 200) {
          const next = lines.next();
          if (next.done) break;
          i++;
          list += " " + next.value.split("#", 1)[0];
        }
      }
      resolve(from[1], start, list.replace(/[()]/g, "").split(",").map(p => p.trim().split(/\s/)[0]).filter(Boolean));
    } else if (/^\s*import\s+/.test(line)) {
      for (const group of line.trim().slice(6).split(",")) resolve(group.trim().split(/\s/)[0], i);
    }
    for (const [, name] of line.matchAll(/\b(?:import_module|__import__)\(\s*["']([\w.]+)["']/g)) resolve(name, i);
  }
}

// Internally literal keys are JSON strings, distinct from identifier keys.
function term(key) {
  return key.startsWith('"') ? { kind: "literal", value: JSON.parse(key) } : { kind: "symbol", value: key };
}

function describe(item) {
  const { file, kind, via, matches } = item;
  let path;
  if (kind === "caller") path = item.distance + "  " + file + ":" + item.line + " <- " + item.target;
  else if (kind === "input") path = "input  " + file + "  via " + via.file + ":" + via.line;
  else path = "text  " + file + ":" + item.line;
  if (!matches.length) return path;
  return path + "  " + matches.map(match => {
    const key = match.kind === "symbol" ? match.value : JSON.stringify(match.value);
    return key + ":" + match.lines.join(",") + (match.truncated ? ",..." : "");
  }).join(" ");
}

async function main({ files, symbols, literals, depth, limit, files0, callersOnly, json }) {
  const starts = [...files];
  const includeGo = starts.some(file => file.endsWith(".go"));
  const includeOther = symbols.size || literals.size || starts.some(file => !file.endsWith(".go"));
  const includeConfigs = starts.some(file => extensions.includes(posix.extname(file)));
  const { paths, manifests, configs } = await inventory(files0, includeGo, includeOther, includeConfigs);
  const graph = new Map(), reached = new Map(), hits = new Map(), inputs = new Map();
  const unmatched = new Set([...symbols, ...[...literals].map(s => JSON.stringify(s))]);
  let remaining = 64 * 1024 * 1024;
  function read(path) {
    const { text, size } = readSource(path, Math.min(remaining, 2 * 1024 * 1024));
    remaining -= size;
    return text;
  }
  let skipped = 0;
  const skippedPaths = [];
  function skip(path) {
    skipped++;
    if (skippedPaths.length < 10) skippedPaths.push(path);
  }
  const go = includeGo ? goPackages(manifests, paths, read, skip) : null;
  const resolveTS = typescriptTarget(paths, configs, read, skip);
  const visit = path => {
    if (!paths.has(path)) throw Error("missing or unsupported source: " + path);
    const text = read(path);
    function link(target, index) {
      if (!callersOnly && files.has(path) && !files.has(target) && !inputs.has(target)) {
        inputs.set(target, { file: path, line: index + 1 });
      }
      if (!graph.has(target)) graph.set(target, new Map());
      const consumers = graph.get(target);
      if (target !== path && !consumers.has(path)) consumers.set(path, index + 1);
    }
    function edge(target, index) {
      if (!paths.has(target) || target.endsWith(".go")) return false;
      link(target, index);
      return true;
    }
    if (path.endsWith(".go")) go.visit(path, text, link);
    else if (python.test(path)) pyImports(path, sourceLines(text), edge);
    else jsImports(path, sourceLines(text), edge, resolveTS);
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
      let i = -1;
      for (const line of sourceLines(text)) {
        i++;
        if (!line) continue;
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
    try { visit(other); } catch { inputs.delete(other); skip(other); }
  }

  // A Go import references a whole directory. Expand a direct dependency
  // once and only list production files that passed the source checks.
  if (go) {
    for (const [dir, via] of inputs) {
      if (!dir.endsWith("/")) continue;
      inputs.delete(dir);
      for (const file of go.sources.get(dir) ?? []) if (!files.has(file)) inputs.set(file, via);
    }
  }
  // Map insertion order gives one shortest path even in a cyclic graph.
  // Test files can import packages but never feed production consumers.
  const expanded = new Set();
  for (const [source, { distance }] of reached) {
    let target = source;
    if (source.endsWith(".go")) {
      if (source.endsWith("_test.go")) continue;
      target = posix.dirname(source) + "/";
      if (expanded.has(target)) continue;
      expanded.add(target);
    }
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
  const candidates = shown.map(file => {
    const matches = [...(hits.get(file) ?? [])].map(([key, lines]) => ({
      ...term(key), lines: lines.slice(0, 6), truncated: lines.length > 6,
    }));
    if (distance(file) <= depth) return { kind: "caller", file, ...reached.get(file), matches };
    if (inputs.has(file)) return { kind: "input", file, via: inputs.get(file), matches };
    return { kind: "text", file, line: matches[0].lines[0], matches };
  });
  const omitted = all.size - shown.length, complete = !skipped && !omitted;
  if (!complete) process.exitCode = 1;
  if (json) {
    console.log(JSON.stringify({
      version: 1, roots: starts, candidates, unmatched: [...unmatched].map(term), skipped, skippedPaths, omitted, complete,
    }));
    return;
  }
  console.log("Possible paths (one per file). Verify actual calls, registration and data flow.");
  for (const item of candidates) console.log(describe(item));
  if (unmatched.size) console.error("No external matches in scanned sources for " + [...unmatched].join(", "));
  if (!complete) console.error("Incomplete: " + skipped + " skipped sources, " + omitted + " omitted candidates.");
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") console.log(help);
  else await main(options(args));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
