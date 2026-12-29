#!/usr/bin/env node
// Read from this plugin, never from the project being changed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n").trim();

// Keep the full text if the optional section or example boundaries change.
const plan = read("plan/SKILL.md").replace(/^## Chat-only proposals\n[\s\S]*?(?=^## )/m, "");
const tdd = read("tdd/SKILL.md");
const guide = read("tdd/references/good-tests.md").replace(/^```ts\n\/\/ BAD[^`]*?^```\n\n/gm, "");
const file = fileURLToPath(new URL("source.mjs", import.meta.url));
const sourcePath = /^[\w./@+-]+$/.test(file) ? file : "'" + file.replaceAll("'", "'\\''") + "'";
const source = [
  "# Feature source read command",
  "Optional bounded read from the project root. Replace the example symbols and files with real values from the project.",
  `node ${sourcePath} -s symbol1,symbol2 -C 2 path/to/file.mjs path/to/other.mjs:10-30`,
  "A nonzero exit means the context is incomplete. Check missing definitions, callers and tests with any suitable source tool.",
].join("\n");
const args = process.argv.slice(2);
let block;
try {
  block = ["--context-ids", "--seen-context"].includes(args[0])
    ? (await import("./context-blocks.mjs")).contextBlocks(args) : text => text;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
if (block && args.length === 1 && ["--help", "-h"].includes(args[0])) {
  console.log("feature-context.mjs [--context-ids] [--seen-context ID]... [source.mjs arguments]");
} else if (block && !args.length) {
  console.log([source, ...[plan, tdd, guide].map(block)].join("\n\n"));
} else if (block) {
  process.argv.splice(2, process.argv.length - 2, ...args);
  console.log([...[plan, tdd, guide].map(block), "# Project source"].join("\n\n"));
  // The source CLI consumes the same argv and sets the process exit code.
  await import("./source.mjs");
}
