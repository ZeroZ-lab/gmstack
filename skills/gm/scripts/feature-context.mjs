#!/usr/bin/env node
// Read from this plugin, never from the project being changed.
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n").trim();

// Keep the full text if the optional section or example boundaries change.
const plan = read("plan/SKILL.md").replace(/^## Chat-only proposals\n[\s\S]*?(?=^## )/m, "");
const tdd = read("tdd/SKILL.md");
const guide = read("tdd/references/good-tests.md").replace(/^```ts\n\/\/ BAD[^`]*?^```\n\n/gm, "");

console.log([plan, tdd, guide].join("\n\n"));
