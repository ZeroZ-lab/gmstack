export const STATUSES = ["NOT STARTED", "IN PROGRESS", "PASS", "FAIL", "BLOCKED", "N/A"];
export const BLOCKING_GATES = new Set(["GATE-01", "GATE-02", "GATE-03", "GATE-04", "GATE-05", "GATE-06"]);
const ID = /^[A-Z]+-\d{2}$/;
const DATED = /\b\d{4}-\d{2}-\d{2}\b|\b[0-9a-f]{7,40}\b/;
const SEPARATOR_CELL = /^:?-{3,}:?$/;
const trimCells = (line) => line.trim().replace(/^\||\|$/g, "");
const markdownCells = (line) => trimCells(line).split(/(?<!\\)\|/).map((c) => c.trim());

export function analyzeChecklist(text, cells = markdownCells) {
  return analyzeRows(visibleMarkdown(text), cells);
}

function analyzeRows(lines, cells) {
  const rows = [];
  const problems = [];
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
    const row = { id: c[0], status: col("status").toUpperCase(), evidence: col("evidence"), line: i + 1 };
    rows.push(row);
    if (!STATUSES.includes(row.status)) problems.push(`line ${row.line}: ${row.id} has unknown status "${row.status}"`);
    if (row.status === "PASS" && !DATED.test(row.evidence)) problems.push(`line ${row.line}: ${row.id} is PASS but its evidence has no date or commit`);
    if (row.status === "N/A" && !/confirmed by/i.test(row.evidence)) problems.push(`line ${row.line}: ${row.id} is N/A without "confirmed by <name>"`);
  }

  const seen = new Map();
  for (const row of rows) {
    if (seen.has(row.id)) problems.push(`line ${row.line}: ${row.id} duplicates line ${seen.get(row.id)}`);
    else seen.set(row.id, row.line);
  }

  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const row of rows) if (row.status in counts) counts[row.status]++;

  const openGates = rows.filter((row) => row.id.startsWith("GATE-") && row.status !== "PASS");
  const missingBlocking = [...BLOCKING_GATES].filter((id) => !seen.has(id));
  const openBlocking = openGates.filter((row) => blockingIds.has(row.id)).map((row) => row.id).concat(missingBlocking);
  for (const id of missingBlocking) problems.push(`${id} (blocking) is missing from the checklist`);

  return { rows, counts, openGates, openBlocking, blockingIds, problems };
}

function visibleMarkdown(text) {
  let fence;
  let comment = false;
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
    return visible;
  });
}

const isTableLine = (line) => /^ {0,3}\|/.test(line ?? "");
const GATE_HEADING = /^ {0,3}##[ \t]+Release gate — GATE(?:[ \t]+#+)?[ \t]*\r?$/;
const GATE_HEADER = ["ID", "Item", "Blocking", "Status", "Evidence (with date/commit)", "Owner"];
const GATE_ID = /^GATE-\d{2}$/;

function hasReference(value) {
  return /https?:\/\/[^\s)>]+|\bPR\s+#\d+\b|[\w./-]+:\d+\b|\bexit\s*=\s*\d+\s*·\s*`?[\w./-]+/i.test(value);
}

export function analyzeReleaseChecklist(text) {
  const lines = visibleMarkdown(text);
  const { rows, counts, problems, blockingIds } = analyzeRows(lines, markdownCells);
  const headingLines = lines.flatMap((line, i) => GATE_HEADING.test(line) ? [i] : []);
  const blockers = problems.map((reason) => ({ id: "CHECKLIST", reason }));
  const nonBlocking = [];
  const issue = (id, reason) => blockers.push({ id, reason });
  if (headingLines.length !== 1) {
    issue("CHECKLIST", "Expected one section named Release gate — GATE");
    return { counts, blockingIds, blockers, nonBlocking };
  }

  let table = headingLines[0] + 1;
  while (table < lines.length && !lines[table].trim()) table++;
  const header = markdownCells(lines[table] ?? "");
  const separator = markdownCells(lines[table + 1] ?? "");
  if (!isTableLine(lines[table]) || !isTableLine(lines[table + 1]) ||
      header.length !== GATE_HEADER.length || !GATE_HEADER.every((cell, i) => header[i] === cell) ||
      separator.length !== GATE_HEADER.length || !separator.every((cell) => SEPARATOR_CELL.test(cell))) {
    issue("CHECKLIST", "The release gate table needs ID, Item, Blocking, Status, Evidence (with date/commit), and Owner columns");
    return { counts, blockingIds, blockers, nonBlocking };
  }

  const gateLines = new Set();
  const gateIds = new Set();
  const rowsByLine = new Map(rows.map((row) => [row.line, row]));
  for (let i = table + 2; isTableLine(lines[i]); i++) {
    const cells = markdownCells(lines[i]);
    const [id, item, blocking, , evidence, owner] = cells;
    if (cells.length !== GATE_HEADER.length || !GATE_ID.test(id) || !item || !owner) {
      issue("CHECKLIST", `Line ${i + 1} is an invalid release gate row`);
      continue;
    }
    gateLines.add(i + 1);
    gateIds.add(id);
    const flag = blocking.toLowerCase();
    if (flag !== "yes" && flag !== "no") issue(id, "Blocking must be Yes or No");
    if (BLOCKING_GATES.has(id) && flag !== "yes") issue(id, "This required gate must be marked Blocking = Yes");
    const { status } = rowsByLine.get(i + 1);
    if (blockingIds.has(id)) {
      if (status !== "PASS") issue(id, `Blocking gate status is ${status || "missing"}`);
      else if (!hasReference(evidence)) issue(id, "PASS requires a command and log, CI link, file and line, or PR reference");
    } else if (status !== "PASS") {
      nonBlocking.push({ id, status });
    }
  }
  for (const id of BLOCKING_GATES) {
    if (!gateIds.has(id)) issue(id, "Required blocking gate is missing from the release gate table");
  }
  for (const row of rows) {
    if (GATE_ID.test(row.id) && !gateLines.has(row.line)) issue(row.id, "Gate row is outside the release gate table");
  }
  return { counts, blockingIds, blockers, nonBlocking };
}
