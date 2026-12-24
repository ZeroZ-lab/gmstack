#!/usr/bin/env node
import { createReadStream, readFileSync, statSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { runLogged } from "../../gm/scripts/journal.mjs";

function compact(log) {
  // Bound memory on verbose runs. Unknown formats pass through unchanged.
  if (statSync(log).size > 8 * 1024 * 1024) return;
  const bytes = readFileSync(log);
  const text = bytes.toString("utf8");
  if (!Buffer.from(text).equals(bytes)) return;
  const summary = /^(ℹ|#) pass (\d+)\r?\n\1 fail 0\r?\n\1 cancelled 0\r?\n\1 skipped \d+\r?\n\1 todo \d+\r?\n\1 duration_ms \d+(?:\.\d+)?\r?\n?$/m.exec(text);
  if (!summary || !text.endsWith(summary[0])) return;
  if (summary[1] === "#") {
    // Only omit flat Node TAP blocks with a matching name and timing-only metadata.
    const block = /^# Subtest: (.+)\r?\nok \d+ - \1\r?\n  ---\r?\n  duration_ms: \d+(?:\.\d+)?\r?\n(?:  type: 'test'\r?\n)?  \.\.\.\r?\n/gm;
    if (text.startsWith("TAP version 13") && !/^not ok /m.test(text) &&
        (text.match(block)?.length ?? 0) <= Number(summary[2])) return text.replace(block, "");
    return;
  }
  const pass = /^✔ .+ \(\d+(?:\.\d+)?ms\)\r?\n/gm;
  if (text.match(pass)?.length === Number(summary[2])) return text.replace(pass, "");
}

const [separator, ...command] = process.argv.slice(2);
if (separator !== "--" || !command[0]) {
  console.error("usage: test-output.mjs -- <program> [args]");
  process.exitCode = 2;
} else {
  const { log, result } = runLogged(tmpdir(), process.cwd(), command);
  const exit = result.status ?? (result.signal ? 128 + constants.signals[result.signal] :
    result.error?.code === "ENOENT" ? 127 : 126);
  process.exitCode = exit;
  console.error(JSON.stringify({ exit, log, signal: result.signal }));
  const output = exit === 0 ? compact(log) : undefined;
  if (output === undefined) createReadStream(log).pipe(process.stdout);
  else process.stdout.write(output);
}
