#!/usr/bin/env node
// Usage: node catalog.mjs <M|S|C> [TAG ...]
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const tiers = ["M", "S", "C"];
const source = readFileSync(new URL("../references/checklist-v1.3.md", import.meta.url), "utf8");
const tagsOf = (text) => [...text.matchAll(/\[([A-Z0-9]+)\]/g)].map((match) => match[1]);
const declaredTags = (text) => tagsOf(text.split(/^## /m, 1)[0]);

function validateTags(tags, allowed, context) {
  if (!Array.isArray(tags)) throw new Error(`${context}: expected an array of tags`);
  for (const [index, tag] of tags.entries()) {
    if (!allowed.includes(tag)) throw new Error(`${context}: unknown tag ${tag}`);
    if (tags.indexOf(tag) !== index) throw new Error(`${context}: duplicate tag ${tag}`);
  }
}

export function parseCatalog(text) {
  const items = [];
  const seen = new Set();
  const allowed = declaredTags(text);
  if (new Set(allowed).size !== 9 || allowed.length !== 9) throw new Error("catalog: expected nine distinct tags");
  let sectionTags = [];
  let inSection = false;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const where = `catalog line ${index + 1}`;
    if (line.startsWith("## ")) {
      inSection = true;
      if (!/^## [^\[\]]+(?: \[[A-Z0-9]+\])?$/.test(line)) throw new Error(`${where}: invalid section`);
      sectionTags = tagsOf(line);
      validateTags(sectionTags, allowed, where);
      continue;
    }
    if (!inSection || !line.startsWith("- ")) continue;
    const match = line.match(/^- ([A-Z]+-\d{2}) (.+) · (M|S|C|blocking)(?: ((?:\[[A-Z0-9]+\])+))?$/);
    if (!match) throw new Error(`${where}: invalid item`);
    const [, id, item, tier, suffix] = match;
    if (seen.has(id)) throw new Error(`${where}: duplicate ID ${id}`);
    seen.add(id);
    if (sectionTags.length && suffix) throw new Error(`${where}: item and section both specify tags`);
    const tags = suffix ? tagsOf(suffix) : sectionTags;
    validateTags(tags, allowed, where);
    if (/^GATE-0[1-6]$/.test(id) !== (tier === "blocking") || (tier === "blocking" && tags.length)) {
      throw new Error(`${where}: only GATE-01 through GATE-06 must be unconditional blocking gates`);
    }
    items.push({ id, item, tier, tags });
  }
  for (let n = 1; n <= 12; n++) {
    const id = `GATE-${String(n).padStart(2, "0")}`;
    if (!seen.has(id)) throw new Error(`catalog: missing ${id}`);
  }
  if (items.length !== 166) throw new Error(`catalog: expected 166 items, found ${items.length}`);
  for (const tag of allowed) {
    if (!items.some((item) => item.tags.includes(tag))) throw new Error(`catalog: unused tag ${tag}`);
  }
  return items;
}

export const catalog = parseCatalog(source);
export const TAGS = declaredTags(source);

export function applicableItems(tier, tags = []) {
  if (!tiers.includes(tier)) throw new Error("Expected tier M, S or C");
  validateTags(tags, TAGS, "checklist");
  return catalog.filter((entry) => entry.tier === "blocking" ||
    (tiers.indexOf(entry.tier) <= tiers.indexOf(tier) &&
      (!entry.tags.length || entry.tags.some((tag) => tags.includes(tag)))));
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , tier, ...tags] = process.argv;
    console.log(applicableItems(tier, tags).map(({ id }) => id).join("\n"));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
