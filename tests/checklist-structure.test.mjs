import { checklistBody } from "./checklist-fixture.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeChecklist, analyzeReleaseChecklist } from "../skills/checklist/scripts/checklist.mjs";

const header = "| ID | Item | Blocking | Status | Evidence (with date/commit) | Owner |";
const separator = "|---|---|---|---|---|---|";
const table = [
  checklistBody(), "## Release gate — GATE", "", header, separator,
  ...Array.from({ length: 6 }, (_, i) =>
    `| GATE-0${i + 1} | Requirement | Yes | PASS | 2026-12-01 · README.md:1 | @dev |`),
].join("\n");
const extra = "| GATE-11 | Sign-off | Yes | BLOCKED | pending | @dev |";

function rejectsBoth(text, id, reason) {
  assert.ok(analyzeChecklist(text).problems.some((p) => p.includes(id) && reason.test(p)), text);
  assert.ok(analyzeReleaseChecklist(text).blockers.some((b) => b.id === id && reason.test(b.reason)), text);
}

test("a detached gate cannot silently disappear from Count or release", () => {
  for (const gap of ["", "<!-- approval -->", "## Another section", header + "\n" + separator]) {
    rejectsBoth(`${table}\n\n${gap}\n${extra}`, "GATE-11", /outside the release gate table/);
  }
  rejectsBoth(`${table}\n<!-- approval -->\n${extra}`, "GATE-11", /outside the release gate table/);
  rejectsBoth(`${table}\n${extra.slice(2)}`, "GATE-11", /outside the release gate table/);
});

test("Count and release agree on invalid flags and demoted required gates", () => {
  for (const value of ["Y", "", "optional"]) {
    rejectsBoth(table + "\n" + extra.replace("Yes", value), "GATE-11", /Blocking must be Yes or No/);
  }
  rejectsBoth(table.replace("Yes", "No"), "GATE-01", /must be marked Blocking/);
});

test("gate examples and ordinary tables do not add blockers", () => {
  const text = [
    table, "",
    "<!--", extra, "-->", "~~~", extra, "~~~", "    " + extra,
  ].join("\n");
  const result = analyzeChecklist(text);
  assert.deepEqual(result.problems, []);
  assert.equal(result.rows.length, 51);
  assert.deepEqual(analyzeReleaseChecklist(text).blockers, []);
});

test("project blocking gates with escaped pipes still count", () => {
  const text = table + "\n" + extra.replace("Sign-off", "Sign \\| off").replace("Yes", "yEs");
  const result = analyzeChecklist(text);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.openBlocking, ["GATE-11"]);
  assert.ok(analyzeReleaseChecklist(text).blockers.some((b) => b.id === "GATE-11"));
});

function invalidChecklist(text, reason) {
  assert.match(analyzeChecklist(text).problems.join("\n"), reason);
  assert.ok(analyzeReleaseChecklist(text).blockers.some((b) => reason.test(b.reason)), String(reason));
}

test("completeness requires unambiguous metadata, even with all six mandatory gates", () => {
  for (const [before, after, reason] of [
    ["Tier: M", "Tier: X", /tier/i],
    ["Tier: M", "Tier: M\n- Tier: S", /tier/i],
    ["Tags: none", "Tags: [DB] [TYPO]", /TYPO/],
    ["Tags: none", "Tags: [DB] [DB]", /duplicate/i],
    ["Tags: none", "Tags: DB stray", /tags/i],
    ["- Tags: none", "<!-- - Tags: none -->", /tags/i],
    ["- Checklist version: v1.3", "", /version/i],
    ["v1.3", "v2.0", /version/i],
  ]) invalidChecklist(table.replace(before, after), reason);
  invalidChecklist(table.slice(table.indexOf("## Release")), /tier/i);
  assert.deepEqual(analyzeChecklist(table.replace("v1.3", "v1.2")).problems, []);
  assert.deepEqual(analyzeChecklist(table + "\n```md\n- Tier: S\n```").problems, []);
});

test("required rows follow tag additions, tier upgrades and inherited sections", () => {
  const upgraded = table.replace("Tier: M", "Tier: C").replace("Tags: none", "Tags: [DB] [SVC]");
  for (const id of ["DATA-04", "GATE-08", "GATE-10", "GATE-12"]) invalidChecklist(upgraded, new RegExp(id));
  invalidChecklist(table.replace("Tags: none", "Tags: [LLM]"), /LLM-01/);
  invalidChecklist(table.replace("Tags: none", "Tags: [API]"), /SEC-07/);
  invalidChecklist(table.replace(/^\| QA-01.*$/m, ""), /QA-01/);
  invalidChecklist(table.replace("QA-01", "QA-99"), /QA-99/);
  const service = table.replace(checklistBody(), checklistBody("C", ["DB", "SVC"])) + "\n" +
    [7, 8, 9, 10, 11, 12].map(n => extra.replace("GATE-11", "GATE-" + String(n).padStart(2, "0")).replace("Yes", "No")).join("\n");
  assert.deepEqual(analyzeChecklist(service).problems, []);
  assert.equal(analyzeChecklist(service).rows.length, 139);
  assert.deepEqual(analyzeReleaseChecklist(service).blockers, []);
  assert.equal(analyzeReleaseChecklist(service).nonBlocking.length, 6);
});

test("ordinary checks require traceable PASS and complete N/A evidence", () => {
  const replace = (status, evidence) => table.replace("NOT STARTED | pending", status + " | " + evidence);
  invalidChecklist(replace("PASS", "2026-12-01"), /DEF-01.*PASS requires/);
  invalidChecklist(replace("N/A", "confirmed by"), /DEF-01.*confirmed by/);
  assert.deepEqual(analyzeChecklist(replace("PASS", "abc1234 · PR #43")).problems, []);
});

test("a formatted or lowercase detached gate is still a gate", () => {
  for (const id of ["**GATE-11**", "`GATE-11`", "gate-11"]) {
    invalidChecklist(table + "\n\n" + extra.replace("GATE-11", id), /outside the release gate table/);
  }
});

test("a truncated row or an upgrade list cannot supply an applicable ID", () => {
  for (const replacement of [
    "| QA-01 | | | NOT STARTED |",
    "| QA-01 | A test | S | NOT STARTED | pending | @dev |",
    "| QA-01 | | M | NOT STARTED | pending | @dev |",
  ]) invalidChecklist(table.replace(/^\| QA-01.*$/m, replacement), /QA-01/);
  const preview = "\n\n## Enabled on tier upgrade\n\n| ID | Item |\n|---|---|\n| QA-01 | Test |\n| GATE-07 | Rollback |";
  invalidChecklist(table.replace(/^\| QA-01.*$/m, "") + preview, /QA-01/);
  assert.deepEqual(analyzeChecklist(table + preview.replace("QA-01", "QA-04")).problems, []);
  invalidChecklist(table + preview + "\n" + extra, /outside the release gate table/);
});
