import { applicableItems, catalog } from "./catalog.mjs";
import { evidenceProblem, MISSING_REFERENCE } from "./evidence.mjs";

export const STATUSES = ["NOT STARTED", "IN PROGRESS", "PASS", "FAIL", "BLOCKED", "N/A"];
export const BLOCKING_GATES = new Set(catalog.filter((item) => item.tier === "blocking").map((item) => item.id));
const catalogTiers = new Map(catalog.map(({ id, tier }) => [id, tier]));
const ID = /^[A-Z]+-\d{2}$/;
const SEPARATOR_CELL = /^:?-{3,}:?$/;
const trimCells = (line) => line.trim().replace(/^\||\|$/g, "");
const markdownCells = (line) => trimCells(line).split(/(?<!\\)\|/).map((c) => c.trim());

function declarations(lines, tierOnly = false) {
  const fields = new Map();
  const problems = [];
  for (const line of lines) {
    const match = line.match(/^ {0,3}-\s+(Tier|Tags|Checklist version):\s*(.*?)\s*$/i);
    if (!match) continue;
    const name = match[1].toLowerCase();
    if (tierOnly && name !== "tier") continue;
    if (fields.has(name)) problems.push(`Duplicate ${name} declaration`);
    fields.set(name, match[2]);
  }
  const tier = fields.get("tier");
  if (!["M", "S", "C"].includes(tier)) problems.push("Expected Tier: M, S or C");
  return { fields, tier, problems };
}

// A verification report needs the declared tier, not completed checklist rows.
export function checklistTier(text) {
  const { tier, problems } = declarations(visibleMarkdown(text), true);
  if (problems.length) throw new Error("CHECKLIST.md: " + problems[0]);
  return tier;
}

function coverage(lines, rows) {
  const { fields, tier, problems } = declarations(lines);
  const tags = fields.get("tags");
  if (!["v1.2", "v1.3"].includes(fields.get("checklist version"))) {
    problems.push("Expected Checklist version: v1.3 or v1.2");
  }
  if (tags !== "none" && !/^(?:\[[A-Z0-9]+\]\s*)+$/.test(tags ?? "")) {
    problems.push("Expected Tags: none or bracketed tags such as [DB] [SVC]");
  }
  if (problems.length) return { tier, problems };
  let required;
  try {
    required = applicableItems(tier, tags === "none" ? [] : tags.match(/[A-Z0-9]+/g));
  } catch (error) {
    return { tier, problems: [error.message] };
  }
  const present = new Set(rows.map(({ id }) => id));
  const missing = required.filter(({ id }) => !present.has(id) && !BLOCKING_GATES.has(id));
  if (missing.length) problems.push(`Missing applicable items: ${missing.map(({ id }) => id).join(", ")}`);
  return { tier, problems };
}

export function analyzeChecklist(text, cells = markdownCells) {
  const lines = visibleMarkdown(text);
  const result = analyzeRows(lines, cells);
  const issues = [...result.issues, ...gateTableIssues(lines, cells)];
  const metadata = coverage(lines, result.rows);
  for (const reason of metadata.problems) issues.push({ id: "CHECKLIST", reason });
  const problems = issues.map(({ id, reason }) => id === "CHECKLIST" ? reason : `${id}: ${reason}`);
  return { ...result, tier: metadata.tier, issues, problems };
}

function analyzeRows(lines, cells) {
  const rows = [];
  const issues = [];
  const problem = (reason, id = "CHECKLIST") => issues.push({ id, reason });
  const blockingIds = new Set(BLOCKING_GATES);
  let header = null;
  for (const [i, line] of lines.entries()) {
    if (!line.trim().startsWith("|")) { header = null; continue; }
    const c = cells(line);
    if (c.every((x) => SEPARATOR_CELL.test(x))) continue;
    if (c[0] === "ID") { header = c.map((h) => h.toLowerCase()); continue; }
    if (!ID.test(c[0]) || !header) continue;
    const col = (name) => c[header.findIndex((h) => h.startsWith(name))] ?? "";
    if (GATE_ID.test(c[0]) && col("blocking").toLowerCase() === "yes") blockingIds.add(c[0]);
    if (!GATE_ID.test(c[0])) {
      const tier = catalogTiers.get(c[0]);
      if (!tier) problem(`line ${i + 1}: unknown checklist ID ${c[0]}`);
      else if (c.length !== header.length || !col("item") || col("tier") !== tier || !col("owner") ||
               !header.some(h => h.startsWith("evidence")) || !header.includes("status")) {
        problem(`line ${i + 1}: ${c[0]} requires Item, Tier ${tier}, Status, Evidence and Owner columns`);
      }
    }
    const row = { id: c[0], status: col("status").toUpperCase(), evidence: col("evidence"), line: i + 1 };
    rows.push(row);
    if (!STATUSES.includes(row.status)) problem(`line ${row.line}: ${row.id} has unknown status "${row.status}"`);
    const error = evidenceProblem(row.status, row.evidence);
    if (error) {
      const gate = GATE_ID.test(row.id) && error === MISSING_REFERENCE;
      problem(`line ${row.line}: ${row.id} ${error}`, gate ? row.id : "CHECKLIST");
    }
  }

  const seen = new Map();
  for (const row of rows) {
    if (seen.has(row.id)) problem(`line ${row.line}: ${row.id} duplicates line ${seen.get(row.id)}`);
    else seen.set(row.id, row.line);
  }

  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const row of rows) if (row.status in counts) counts[row.status]++;

  const openGates = rows.filter((row) => row.id.startsWith("GATE-") && row.status !== "PASS");
  const missingBlocking = [...BLOCKING_GATES].filter((id) => !seen.has(id));
  const openBlocking = openGates.filter((row) => blockingIds.has(row.id)).map((row) => row.id).concat(missingBlocking);
  for (const id of missingBlocking) problem(`${id} (blocking) is missing from the checklist`);

  return { rows, counts, openGates, openBlocking, blockingIds, issues };
}

function visibleMarkdown(text) {
  let fence;
  let comment = false;
  let preview = false;
  return text.split("\n").map((raw) => {
    const token = raw.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (token && token[1][0] === fence[0] && token[1].length >= fence.length && !token[2].trim()) fence = undefined;
      return "";
    }
    if (!comment && token) {
      fence = token[1];
      return "";
    }
    if (!comment && /^(?: {4}|\t)/.test(raw)) return "";
    let visible = "";
    for (const part of raw.split(/(<!--|-->)/)) {
      if (comment && part === "-->") comment = false;
      else if (!comment && part === "<!--") comment = true;
      else if (!comment) visible += part;
    }
    // Upgrade previews contain only IDs and names. Never hide a status-bearing row.
    if (/^ {0,3}##\s+/.test(visible)) preview = visible.trim() === "## Enabled on tier upgrade";
    if (preview && isTableLine(visible) && markdownCells(visible).length === 2) return "";
    return visible;
  });
}

const isTableLine = (line) => /^ {0,3}\|/.test(line ?? "");
const GATE_HEADING = /^ {0,3}##[ \t]+Release gate — GATE(?:[ \t]+#+)?[ \t]*\r?$/;
const GATE_HEADER = ["ID", "Item", "Blocking", "Status", "Evidence (with date/commit)", "Owner"];
const GATE_ID = /^GATE-\d{2}$/;

function gateTableIssues(lines, split) {
  const headingLines = lines.flatMap((line, i) => GATE_HEADING.test(line) ? [i] : []);
  const blockers = [];
  const issue = (id, reason) => blockers.push({ id, reason });
  if (headingLines.length !== 1) {
    issue("CHECKLIST", "Expected one section named Release gate — GATE");
    return blockers;
  }

  let table = headingLines[0] + 1;
  while (table < lines.length && !lines[table].trim()) table++;
  const header = split(lines[table] ?? "");
  const separator = split(lines[table + 1] ?? "");
  if (!isTableLine(lines[table]) || !isTableLine(lines[table + 1]) ||
      header.length !== GATE_HEADER.length || !GATE_HEADER.every((cell, i) => header[i] === cell) ||
      separator.length !== GATE_HEADER.length || !separator.every((cell) => SEPARATOR_CELL.test(cell))) {
    issue("CHECKLIST", "The release gate table needs ID, Item, Blocking, Status, Evidence (with date/commit), and Owner columns");
    return blockers;
  }

  const gateIds = new Set();
  let end = table + 2;
  for (; isTableLine(lines[end]); end++) {
    const cells = split(lines[end]);
    const [id, item, blocking, , , owner] = cells;
    if (cells.length !== GATE_HEADER.length || !GATE_ID.test(id) || !item || !owner) {
      issue("CHECKLIST", `Line ${end + 1} is an invalid release gate row`);
      continue;
    }
    gateIds.add(id);
    const flag = blocking.toLowerCase();
    if (flag !== "yes" && flag !== "no") issue(id, "Blocking must be Yes or No");
    if (BLOCKING_GATES.has(id) && flag !== "yes") issue(id, "This required gate must be marked Blocking = Yes");
  }
  for (const id of BLOCKING_GATES) {
    if (!gateIds.has(id)) issue(id, "Required blocking gate is missing from the release gate table");
  }
  // Scan visible lines directly: a blank or comment resets the table header in analyzeRows.
  for (const [i, line] of lines.entries()) {
    if (i >= table && i < end) continue;
    const match = line.match(/^\s*\|?\s*[`*_~]*(GATE-\d+)[`*_~]*\s*\|/i);
    if (match) issue(match[1], `Line ${i + 1} is outside the release gate table`);
  }
  return blockers;
}

export function analyzeReleaseChecklist(text) {
  const { counts, issues, blockingIds, openGates, tier } = analyzeChecklist(text);
  const blockers = [...issues];
  const nonBlocking = [];
  for (const { id, status } of openGates) {
    if (blockingIds.has(id)) blockers.push({ id, reason: `Blocking gate status is ${status}` });
    else nonBlocking.push({ id, status });
  }
  return { counts, blockingIds, blockers, nonBlocking, tier };
}
