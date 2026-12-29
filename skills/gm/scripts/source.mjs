#!/usr/bin/env node
// Run at the project root. No project code, shell expansion or persistent cache.
import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import { readSource, sourceLines } from "./source-file.mjs";

const usage = "source.mjs [-s name,other] [-C 3] [--max-bytes 6000] [--ids] [--seen ID] file ... file:from-to ...";

function number(value, min, max) {
  if (!/^\d+$/.test(value) || +value < min || +value > max) throw new Error(usage);
  return +value;
}

function parse(args) {
  const files = new Map(), symbols = new Set(), seen = new Set();
  let radius = 3, budget = 6000, ids = false, options = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (options && arg.startsWith("-")) {
      if (arg === "--") options = false;
      else if (arg === "--ids") ids = true;
      else if (arg === "-C") radius = number(args[++i], 0, 100);
      else if (arg === "--max-bytes") budget = number(args[++i], 1, 65536);
      else if (arg === "--seen" && /^[0-9a-f]{32}$/.test(args[i + 1])) seen.add(args[++i]);
      else if (arg === "-s" && args[i + 1]) {
        for (const name of args[++i].split(",")) {
          if (!/^[$_\p{ID_Start}][$\p{ID_Continue}]*$/u.test(name)) throw new Error(usage);
          symbols.add(name);
        }
      } else throw new Error(usage);
      continue;
    }
    const match = arg.match(/^([^:]+)(?::(\d+)-(\d+))?$/);
    if (!match || isAbsolute(arg) || /[\\\x00-\x1f\x7f]/.test(arg)) throw new Error("Invalid path or range");
    const parts = match[1].split("/").filter(p => p && p !== ".");
    if (!parts.length || parts.includes("..") || parts.some(part => part.toLowerCase() === ".git")) throw new Error("Invalid path");
    const file = parts.join("/");
    if (!files.has(file)) files.set(file, { search: false, ranges: [] });
    const request = files.get(file);
    if (match[2]) {
      const start = number(match[2], 1, Number.MAX_SAFE_INTEGER);
      request.ranges.push([start, number(match[3], start, Number.MAX_SAFE_INTEGER)]);
    } else request.search = true;
  }
  const search = [...files.values()].some(f => f.search);
  if (!files.size || search !== Boolean(symbols.size)) throw new Error(usage);
  return { files, symbols, seen, radius, budget, ids };
}

// Merge two ordered streams. Keep one open window even when every line
// matches. Explicit ranges may bridge otherwise separate symbol windows.
function windows(file, text, request, symbols, found, radius, emit) {
  const ranges = request.ranges.sort((a, b) => a[0] - b[0]);
  let next = 0, first = 0, last = 0, count = 0;
  function include(start, end) {
    if (first && start > last + 1) {
      emit(first, last);
      first = 0;
    }
    first ||= start;
    last = Math.max(last, end);
  }
  function explicit(through) {
    while (next < ranges.length && ranges[next][0] <= through) include(...ranges[next++]);
  }
  // The slice cursor validates explicit bounds. No need to scan the rest
  // of the file for a range-only request.
  if (!request.search) {
    explicit(Infinity);
    emit(first, last);
    return;
  }
  const identifier = /[$\p{ID_Continue}]+/gu;
  for (const line of sourceLines(text)) {
    count++;
    if (!line) continue;
    let token, hit = false;
    while ((token = identifier.exec(line))) {
      if (!symbols.has(token[0])) continue;
      found.add(token[0]);
      hit = true;
    }
    if (hit) {
      const start = Math.max(1, count - radius);
      explicit(start);
      include(start, count + radius);
    }
  }
  if (ranges.some(([, end]) => end > count)) throw Error(file + " has " + count + " lines");
  explicit(count);
  if (first) emit(first, Math.min(count, last));
}

// Emitted windows never overlap, so a second cursor only moves forward.
function slices(file, text) {
  let line = 0, offset = 0;
  function advance(to) {
    while (line < to) {
      if (offset === text.length) throw Error(file + " has " + line + " lines");
      const end = text.indexOf("\n", offset);
      offset = end === -1 ? text.length : end + 1;
      line++;
    }
    return offset;
  }
  return (start, end) => {
    const from = advance(start - 1), to = advance(end);
    return text.slice(from, text[to - 1] === "\n" ? to - 1 : to);
  };
}

function main({ files, symbols, seen, radius, budget, ids }) {
  const found = new Set(), shown = new Map();
  let output = "", remaining = 4 * 1024 * 1024;
  let omitted = 0, first;
  for (const [file, request] of files) {
    const { text, size } = readSource(file, remaining);
    remaining -= size;
    const slice = slices(file, text);
    function omit(label) {
      first ??= label;
      omitted++;
    }
    windows(file, text, request, symbols, found, radius, (start, end) => {
      const label = file + ":" + start + "-" + end;
      const body = slice(start, end);
      // Even an empty block needs two line breaks. Keep scanning for
      // missing names, shorter labels in later files and invalid input.
      if (budget < label.length + 2) return omit(label);
      const prior = shown.get(body);
      const id = !prior && (ids || seen.size) ? createHash("sha256").update(body).digest("hex").slice(0, 32) : null;
      const block = prior ? label + " = " + prior + "\n"
        : seen.has(id) ? label + " = seen #" + id + "\n"
        : label + (ids ? " #" + id : "") + "\n" + body + "\n";
      const length = Buffer.byteLength(block);
      if (length > budget) return omit(label);
      budget -= length;
      output += block;
      if (!prior && !seen.has(id)) shown.set(body, label);
    });
  }
  process.stdout.write(output);
  const missing = [...symbols].filter(name => !found.has(name));
  if (missing.length) console.error("No match: " + missing.join(", "));
  if (omitted) console.error("Omitted " + omitted + " ranges starting at " + first + ". Narrow the selection or raise --max-bytes.");
  return omitted || missing.length ? 1 : 0;
}

try {
  process.exitCode = main(parse(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
