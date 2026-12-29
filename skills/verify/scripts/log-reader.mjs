import { createHash } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { scanLog } from "../../gm/scripts/journal.mjs";
import { findReport, steps } from "./report.mjs";

const limit = 64 * 1024;
const prefix = "gmstack-verify/";
const utf8 = line => Buffer.from(line, "latin1").toString("utf8");
export const workspaceReportLimit = 16 * 1024 * 1024;

// Latin-1 maps bytes one to one, including malformed UTF-8. Normalize CRLF
// for comparison only. The raw file digest and --expect see the original bytes.
function lines(consume, batch, extend) {
  let tail = "", partial = false;
  return {
    write(chunk) {
      if (partial && !tail && chunk.at(-1) !== 13 && !chunk.includes(10) && extend(chunk)) return;
      const data = tail + chunk.toString("latin1");
      let start = 0, end;
      const complete = partial ? 0 : data.lastIndexOf("\n") + 1;
      if (complete && batch(data.slice(0, complete))) start = complete;
      while ((end = data.indexOf("\n", start)) !== -1) {
        const cr = end > start && data[end - 1] === "\r";
        consume(data.slice(start, cr ? end - 1 : end), !partial, cr ? "\r\n" : "\n");
        partial = false;
        start = end + 1;
      }
      tail = data.slice(start);
      // Stream even a single unbounded test diagnostic. Keep a possible CR
      // until we know whether the next chunk begins with LF.
      if (tail.length >= limit) {
        const n = tail.endsWith("\r") ? tail.length - 1 : tail.length;
        consume(tail.slice(0, n), !partial);
        tail = tail.slice(n);
        partial = true;
      }
    },
    end() {
      if (tail || partial) consume(tail, !partial, "");
    },
  };
}

// Only a policy immediately followed by a table starts a managed report.
// Keep everything after that pair so a second report or trailing error can
// never be ignored. Detailed comparison also retains per-stage fingerprints.
export function readReport(path, { expected, detailed = false, observe, digest } = {}) {
  const stages = [];
  let policy, overlap = "", output = "", problem;
  function diagnostic(text, first, last) {
    // Pass the number of headers seen, the byte-preserving text with
    // normalized LF and whether this piece starts a new output line.
    observe?.(stages.length, text, first);
    const stage = stages.at(-1);
    if (!stage) return;
    if (first) stage.hash.update("\n");
    stage.hash.update(text, "latin1");
    if (!stage.nonempty) {
      const bytes = Buffer.from(text, "latin1");
      stage.nonempty = /\S/.test(last ? stage.decoder.end(bytes) : stage.decoder.write(bytes));
    }
  }
  // Ordinary output can contain millions of short lines. Process complete
  // lines together when there cannot be a stage or report boundary inside.
  function batch(text) {
    if (problem) return true;
    if (output || policy || text.includes(prefix) || (detailed && text.includes("===== "))) return false;
    if (detailed) diagnostic(text.replaceAll("\r\n", "\n").slice(0, -1), true, true);
    return true;
  }
  // Avoid converting the middle of a long diagnostic to a string. A report
  // after a CR or Unicode separator can start anywhere, even across chunks.
  function extend(bytes) {
    if (problem) return true;
    if (output || policy) return false;
    if (detailed) {
      const stage = stages.at(-1);
      if (observe || !stage?.nonempty) return false;
      stage.hash.update(bytes);
    } else {
      if (/[\r\xe2]/.test(overlap) || bytes.includes(13) || bytes.includes(0xe2)) return false;
      overlap = "";
    }
    return true;
  }
  const reader = lines((line, first, ending) => {
    if (problem) return;
    const last = ending !== undefined;
    if (output) {
      if (!last || output.length + line.length + ending.length > limit) problem = "Verification report exceeds 64 KiB";
      else output += line + ending;
      return;
    }
    if (!detailed) {
      if (policy && first && last) {
        const pair = policy + line + ending;
        if (findReport(utf8(pair))) {
          if (pair.length > limit) problem = "Verification report exceeds 64 KiB";
          else output = pair;
          return;
        }
      }
      policy = undefined;
      // The report regexp also recognizes CR and Unicode line separators.
      // On a long progress line either the separator or the policy itself
      // can span chunks. Keep the possible prefix, never the whole diagnostic.
      const window = first ? line : overlap + line;
      const start = first && line.startsWith(prefix) ? 0 :
        window.search(/(?:\r|\xe2\x80[\xa8\xa9])gmstack-verify\//);
      if (start < 0) {
        if (!last) overlap = window.slice(-prefix.length - 3);
      } else {
        const candidate = window.slice(start);
        if (candidate.length >= limit || (!last && first && start === 0)) problem = "Verification policy exceeds 64 KiB";
        else if (last) policy = candidate + ending;
        else overlap = candidate;
      }
      return;
    }
    if (first && line.startsWith(prefix)) {
      if (!last || line.length >= limit) problem = "Verification policy exceeds 64 KiB";
      else output = line + ending;
      return;
    }
    if (first && /^===== [\w-]+: /.test(line)) {
      if (!last || line.length >= limit || stages.length >= steps.length) problem = "Invalid stage headers";
      else stages.push({ header: line, hash: createHash("sha256"), decoder: new StringDecoder(), nonempty: false });
      return;
    }
    diagnostic(line, first, last);
  }, batch, extend);
  const scan = scanLog(path, expected, { digest, visit: reader.write });
  reader.end();
  return { ...scan, problem, output: utf8(output),
    stages: stages.map(({ header, hash, nonempty }) => ({ header, output: nonempty && hash.digest("hex") })) };
}

// Workspace JSON contains one result per package, not command output. Give
// these records their own bound, independent of the 1 MiB manifest limit.
export function readWorkspaceReport(path, { expected, digest } = {}) {
  const parts = [];
  let size = 0;
  function visit(chunk) {
    size += chunk.length;
    if (size <= workspaceReportLimit) parts.push(Buffer.from(chunk));
  }
  const scan = scanLog(path, expected, { digest, visit });
  if (size > workspaceReportLimit) return { ...scan, problem: "Workspace report exceeds 16 MiB" };
  return { ...scan, output: Buffer.concat(parts).toString("utf8") };
}
