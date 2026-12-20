#!/usr/bin/env node
// Run at the project root. No project code, shell expansion or persistent cache.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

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
    if (!parts.length || parts.includes("..") || parts.includes(".git")) throw new Error("Invalid path");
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

function readLines(file, remaining) {
  let path = ".";
  for (const part of file.split("/")) {
    path = join(path, part);
    if (lstatSync(path).isSymbolicLink()) throw new Error("Refusing symlink: " + path);
  }
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > remaining) throw new Error("Not a regular file or input limit exceeded: " + file);
  const bytes = readFileSync(path);
  if (bytes.includes(0)) throw new Error("Binary input: " + file);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return { lines, size: bytes.length };
}

function windows(lines, request, symbols, found, radius) {
  const ranges = request.ranges;
  if (request.search) {
    lines.forEach((line, i) => {
      let hit = false;
      for (const token of line.matchAll(/[$\p{ID_Continue}]+/gu)) {
        if (!symbols.has(token[0])) continue;
        found.add(token[0]);
        hit = true;
      }
      if (hit) ranges.push([Math.max(1, i + 1 - radius), Math.min(lines.length, i + 1 + radius)]);
    });
  }
  const merged = [];
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

function main({ files, symbols, seen, radius, budget, ids }) {
  const found = new Set(), shown = new Map();
  let output = "", remaining = 4 * 1024 * 1024;
  let omitted = 0, first;
  for (const [file, request] of files) {
    const { lines, size } = readLines(file, remaining);
    remaining -= size;
    if (request.ranges.some(([, end]) => end > lines.length)) throw new Error(file + " has " + lines.length + " lines");
    for (const [start, end] of windows(lines, request, symbols, found, radius)) {
      const label = file + ":" + start + "-" + end;
      const body = lines.slice(start - 1, end).join("\n");
      const id = createHash("sha256").update(body).digest("hex").slice(0, 32);
      const prior = shown.get(body);
      const block = prior ? label + " = " + prior + "\n"
        : seen.has(id) ? label + " = seen #" + id + "\n"
        : label + (ids ? " #" + id : "") + "\n" + body + "\n";
      const length = Buffer.byteLength(block);
      if (length > budget) {
        first ??= label;
        omitted++;
        continue;
      }
      budget -= length;
      output += block;
      if (!prior && !seen.has(id)) shown.set(body, label);
    }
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
