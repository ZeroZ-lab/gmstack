#!/usr/bin/env node
// Read from this plugin, never from the project being changed.
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n").trim();

// Keep the full text if the optional section or example boundaries change.
const plan = read("plan/SKILL.md").replace(/^## Chat-only proposals\n[\s\S]*?(?=^## )/m, "");
const tdd = read("tdd/SKILL.md");
const guide = read("tdd/references/good-tests.md").replace(/^```ts\n\/\/ BAD[^`]*?^```\n\n/gm, "");
const sourcePath = new URL("source.mjs", import.meta.url).pathname;
const source = [
  "# Feature source read command",
  "Before direct source reads, run this command from the project root. Replace the example symbols and files with real values from the project.",
  `node ${sourcePath} -s symbol1,symbol2 -C 2 path/to/file.mjs path/to/other.mjs:10-30`,
  "Use the output as the source context for steps 3-5. A nonzero exit means the context is incomplete. Narrow the request or report the omission before proceeding. Direct cat, head, tail and broad source dumps do not replace this check.",
].join("\n");
if (process.argv.length === 2) {
  console.log([source, plan, tdd, guide].join("\n\n"));
} else {
  console.log([plan, tdd, guide, "# Project source"].join("\n\n"));
  // The source CLI consumes the same argv and sets the process exit code.
  await import("./source.mjs");
}
