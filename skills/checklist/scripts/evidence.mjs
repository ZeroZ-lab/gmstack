const DATE = /^\d{4}-\d{2}-\d{2}$/;
const COMMIT = /^[a-f0-9]{7,40}$/i;

function validDate(value) {
  if (!DATE.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

function filled(value) {
  return /[\p{L}\p{N}]/u.test(value) && !/^(?:<.*>|TBD|TODO|unknown|pending|missing|no log|N\/A)$/i.test(value);
}

function hasReference(text) {
  if (/\bexit\s*=\s*(?!0\b)\S/i.test(text)) return false;
  if (/\bPR\s+#[1-9]\d*\b/i.test(text)) return true;
  for (const [link] of text.matchAll(/\bhttps?:\/\/[^\s)<>]+/gi)) {
    if (URL.canParse(link)) return true;
  }
  // An HH:MM timestamp alone is not a file and line number.
  if (/(?:^|[\s·(\[])(?:[A-Za-z]:)?(?=[^\s:]*\p{L})[\p{L}\d_./\\-]+:[1-9]\d*\b/u.test(text)) return true;
  const fields = text.split("·").map((s) => s.trim());
  const exit = fields.findIndex((s) => /^exit\s*=\s*0$/i.test(s));
  if (exit < 1 || !fields[exit + 1]) return false;
  const command = fields[exit - 1];
  return filled(command) && !DATE.test(command) && !COMMIT.test(command) && filled(fields[exit + 1]);
}

export const MISSING_REFERENCE = "PASS requires a successful command and log, CI link, file and line, or PR reference";

// Check the shape of citations only. Reviewers still verify sources and approvals.
export function evidenceProblem(status, evidence = "") {
  const text = evidence.replaceAll("`", "").trim();
  if (status === "PASS") {
    // A run ID in a CI URL or a PR number is not an independent commit reference.
    const tokens = text.split(/[\s·(),;]+/);
    if (!tokens.some((word) => validDate(word) || COMMIT.test(word))) {
      return "is PASS but its evidence has no date or commit";
    }
    if (!hasReference(text)) return MISSING_REFERENCE;
  }
  if (status === "N/A") {
    const match = /^N\/A\s+—\s+(.+?)\s+—\s+confirmed by\s+(.+?)\s+on\s+(\S+)$/i.exec(text);
    if (!match || !filled(match[1].trim()) || !filled(match[2].trim()) || !validDate(match[3])) {
      return "requires N/A — <reason> — confirmed by <name> on <date>";
    }
  }
}
