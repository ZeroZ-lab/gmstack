import assert from "node:assert/strict";
import { test } from "node:test";
import { evidenceProblem } from "../skills/checklist/scripts/evidence.mjs";

test("PASS accepts the documented evidence forms, with either a commit or a real date", () => {
  for (const evidence of [
    "2024-02-29 · README.md:1-12",
    "2026-12-01 a.js:1",
    "2026-12-01 · [README.md:1](README.md#L1)",
    "2026-12-01 · C:\\repo\\README.md:3",
    "abc1234 · .github/workflows/ci.yml:7",
    "commit (abc1234) · 文档/说明.md:1",
    "2026-12-01 · [CI](https://ci.example.org/build/1234567)",
    "abcdef1234567890 · PR #42",
    "2026-12-01 · scripts/verify.sh · exit=0 · .gmstack/reports/verify.log",
    "abc1234 · `npm test` · exit = 0 · `test.log`",
  ]) assert.equal(evidenceProblem("PASS", evidence), undefined, evidence);
});

test("PASS needs a separate date or commit, including when the reference contains a long ID", () => {
  for (const evidence of [
    "", "README.md:1", "2026-02-29 · README.md:1", "abc123 · PR #42",
    "https://ci.example.org/build/1234567", "PR #1234567",
  ]) assert.match(evidenceProblem("PASS", evidence), /is PASS but its evidence has no date or commit/, evidence);
});

test("a date alone, placeholders or an incomplete command do not establish PASS", () => {
  for (const evidence of [
    "2026-12-01", "abc1234 · done", "abc1234 · PR #0", "abc1234 · README.md:0",
    "2026-12-01 · https://?", "2026-12-01 · npm test · exit=0 · no log",
    "2026-12-01 10:30", "2026-12-01 · https://<link>",
    "2026-12-01 · exit=0 · verify.log", "2026-12-01 · npm test · exit=0",
    "2026-12-01 · npm test · exit=0 · <log>", "abc1234 · npm test · exit=1 · test.log",
    "2026-12-01 · npm test · exit=1 · https://ci.example.org/42",
  ]) assert.match(evidenceProblem("PASS", evidence), /PASS requires/, evidence);
});

test("N/A requires a reason, named approver and real approval date", () => {
  for (const evidence of [
    "N/A — Offline only — confirmed by @alex on 2026-12-01",
    "N/A — 本地工具 — confirmed by 王小明 on 2024-02-29",
  ]) assert.equal(evidenceProblem("N/A", evidence), undefined, evidence);
  for (const evidence of [
    "confirmed by", "not confirmed by @alex on 2026-12-01",
    "N/A —  — confirmed by @alex on 2026-12-01",
    "N/A — <reason> — confirmed by @alex on 2026-12-01",
    "N/A — Offline only — confirmed by <name> on 2026-12-01",
    "N/A — Offline only — confirmed by TBD on 2026-12-01",
    "N/A — Offline only — confirmed by  on 2026-12-01",
    "N/A — Offline only — confirmed by @alex on 2026-02-29",
  ]) assert.match(evidenceProblem("N/A", evidence), /confirmed by/, evidence);
});

test("open work does not need PASS or exemption evidence", () => {
  for (const status of ["NOT STARTED", "IN PROGRESS", "BLOCKED", "FAIL"]) {
    assert.equal(evidenceProblem(status, ""), undefined);
  }
});
