#!/usr/bin/env node
// Counts CHECKLIST.md rows by status and checks the release gate.
//
// Usage: node count.mjs [path/to/CHECKLIST.md|-]   (default: ./CHECKLIST.md)
//
// Reads every markdown table row whose first cell is a checklist ID (e.g. DEF-01, GATE-03).
// Prints status counts, rows that are FAIL or BLOCKED, gate items not PASS, the release
// verdict, and format problems.
//
// Exit codes: 0 = counted, no format problems · 1 = format problems found · 2 = input unreadable
import { readFileSync } from "node:fs";
import { analyzeChecklist, STATUSES } from "./checklist.mjs";

const path = process.argv[2] ?? "CHECKLIST.md";
let text;
try {
  text = readFileSync(path === "-" ? 0 : path, "utf8");
} catch (e) {
  console.error(`count: cannot read ${path}: ${e.message}`);
  process.exit(2);
}

const { rows, counts, openGates, openBlocking, problems } = analyzeChecklist(text);

console.log(`CHECKLIST: ${path} · ${rows.length} rows`);
console.log("");
console.log("| Status | Count |");
console.log("|---|---|");
for (const s of STATUSES) console.log(`| ${s} | ${counts[s]} |`);
console.log("");
const bad = rows.filter((r) => r.status === "FAIL" || r.status === "BLOCKED");
console.log(`FAIL / BLOCKED: ${bad.length ? bad.map((r) => `${r.id} (${r.status})`).join(", ") : "none"}`);
console.log(`Gate items not PASS: ${openGates.length ? openGates.map((r) => `${r.id} (${r.status})`).join(", ") : "none"}`);
if (problems.length) console.log("Release verdict: NOT RELEASABLE — invalid checklist");
else if (openBlocking.length) console.log(`Release verdict: NOT RELEASABLE — blocking gate items not PASS: ${openBlocking.join(", ")}`);
else console.log("Release verdict: blocking gate items all PASS");
console.log("");
if (problems.length) {
  console.log(`Format problems (${problems.length}):`);
  for (const p of problems) console.log(`- ${p}`);
  process.exit(1);
}
console.log("Format problems: none");
