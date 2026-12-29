#!/usr/bin/env node
import { once } from "node:events";
import { closeSync, createReadStream, fstatSync, openSync, readSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { runLogged } from "../../gm/scripts/journal.mjs";

// Keep original line endings, emitting long diagnostics in bounded pieces.
// A split code point stays with the decoder until the next read.
const blockSize = 64 * 1024;
function* pieces(log) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const buffer = Buffer.allocUnsafe(blockSize);
  const fd = openSync(log, "r");
  try {
    // Avoid decoding a large non-Node log. A positional read leaves the
    // full scan at offset zero when a recognized trailer is possible.
    const { size } = fstatSync(fd);
    if (size > blockSize) {
      const n = readSync(fd, buffer, 0, 1024, size - 1024);
      if (!buffer.subarray(0, n).includes(" duration_ms ")) return;
    }
    let tail = "", count;
    while ((count = readSync(fd, buffer)) > 0) {
      const text = tail + decoder.decode(buffer.subarray(0, count), { stream: true });
      let start = 0, end;
      while ((end = text.indexOf("\n", start)) !== -1) {
        yield text.slice(start, end + 1);
        start = end + 1;
      }
      tail = text.slice(start);
      if (tail.length >= blockSize) {
        yield tail;
        tail = "";
      }
    }
    tail += decoder.decode();
    if (tail) yield tail;
  } finally {
    closeSync(fd);
  }
}

const summary = /^(ℹ|#) pass (\d+)\r?\n\1 fail 0\r?\n\1 cancelled 0\r?\n\1 skipped (\d+)\r?\n\1 todo (\d+)\r?\n\1 duration_ms \d+(?:\.\d+)?\r?\n?$/;
const specPass = /^✔ .+ \(\d+(?:\.\d+)?ms\)\r?\n$/;
const tapPass = /^# Subtest: (.+)\r?\nok \d+ - \1\r?\n  ---\r?\n  duration_ms: \d+(?:\.\d+)?\r?\n(?:  type: 'test'\r?\n)?  \.\.\.\r?\n$/;
const directive = /#[ \t]*(?:SKIP|TODO)\b/i;

function* filtered(log, state) {
  let tap, tests, trailer = "", pending = "", rows = 0, removed = 0, output = "";
  let continued = false, consumed = 0;
  for (const line of pieces(log)) {
    const first = !continued;
    continued = !line.endsWith("\n");
    tap ??= /^TAP version 13\r?\n$/.test(line);
    if (first && /^[ \t]*(?:✖|not ok\b|Bail out!)/.test(line)) return;
    const total = first && /^(?:ℹ|#) tests (\d+)\r?\n$/.exec(line);
    if (total) {
      if (tests !== undefined) return;
      tests = Number(total[1]);
    }
    if (trailer || (first && /^(?:ℹ|#) pass /.test(line))) {
      trailer += line;
      if (trailer.length > 1024) return;
    }

    if (!first || continued) {
      output += pending + line;
      pending = "";
    } else if (!tap) {
      if (specPass.test(line) && !directive.test(line)) removed++;
      else output += line;
    } else if (line.startsWith("# Subtest: ")) {
      output += pending;
      pending = line;
      rows = 1;
    } else if (pending) {
      pending += line;
      // Only flat, matching success blocks with timing-only YAML qualify.
      if (++rows === 6 || /^  \.\.\.\r?\n$/.test(line)) {
        if (tapPass.test(pending) && !directive.test(pending)) removed++;
        else output += pending;
        pending = "";
      }
    } else output += line;
    // Bound the input behind string slices, even for one short warning
    // per thousands of passes.
    consumed += line.length;
    if (consumed >= blockSize) {
      if (output) yield output;
      output = "";
      consumed = 0;
    }
  }
  if (output || pending) yield output + pending;
  const match = summary.exec(trailer);
  if (!match || match[1] !== (tap ? "#" : "ℹ") || !removed) return;
  const [pass, skipped, todo] = match.slice(2).map(Number);
  if (!Number.isSafeInteger(pass + skipped + todo)) return;
  if (tests !== undefined && tests !== pass + skipped + todo) return;
  state.valid = tap ? removed <= pass : removed === pass;
}

// Validate the entire run before suppressing anything. Most summaries fit
// in memory. Replay the log, never the command, for large retained output.
function compact(log) {
  const state = {};
  const saved = Buffer.allocUnsafe(blockSize);
  let size = 0;
  try {
    for (const chunk of filtered(log, state)) {
      if (size < 0) continue;
      if (size + Buffer.byteLength(chunk) > blockSize) size = -1;
      else size += saved.write(chunk, size);
    }
  } catch (error) {
    if (error.code === "ERR_ENCODING_INVALID_ENCODED_DATA") return;
    throw error;
  }
  if (state.valid) return size < 0 ? filtered(log, {}) : [saved.subarray(0, size)];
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
  else {
    for (const chunk of output) {
      // Detach any slice before queuing it on a slow output stream.
      const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      if (!process.stdout.write(bytes)) await once(process.stdout, "drain");
    }
  }
}
