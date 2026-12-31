import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

const utf8 = new TextDecoder("utf-8", { fatal: true });

// Compare bigint stats only within a single synchronous pass. Ignore atime,
// which our own reads can change.
export function sameFileVersion(before, after) {
  return before.dev === after.dev && before.ino === after.ino && before.mode === after.mode &&
    before.size === after.size && before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs;
}

// Callers validate the project-relative path. Charge the original byte count,
// including a UTF-8 BOM and CRLFs, even when the caller selects just one line.
export function readSource(file, remaining, root = ".", observe) {
  let path = root, stat;
  const parts = file.split("/");
  for (let i = 0; i < parts.length; i++) {
    path = join(path, parts[i]);
    stat = lstatSync(path, observe && i === parts.length - 1 ? { bigint: true } : undefined);
    if (stat.isSymbolicLink()) throw Error("Refusing symlink: " + path);
  }
  if (!stat.isFile() || stat.size > remaining) throw Error("Not a regular file or input limit exceeded: " + file);
  const bytes = readFileSync(path);
  if (bytes.length > remaining) throw Error("Input limit exceeded: " + file);
  if (bytes.includes(0)) throw Error("Binary input: " + file);
  // A snapshot needs the original bytes before in-place CRLF compaction
  // and BOM removal. Do not reuse a read whose size already changed.
  if (observe && stat.size === BigInt(bytes.length)) observe(file, stat, bytes);

  // Compact CRLF in place. A split/join can allocate millions of strings
  // even in a small file. Other carriage returns belong to the source text.
  const first = bytes.indexOf("\r\n");
  let size = bytes.length;
  if (first !== -1) {
    size = first;
    for (let i = first; i < bytes.length; i++) {
      if (bytes[i] !== 13 || bytes[i + 1] !== 10) bytes[size++] = bytes[i];
    }
  }
  const text = utf8.decode(bytes.subarray(0, size));
  return { text, size: bytes.length };
}

// A final newline terminates the last line without adding another one.
export function* sourceLines(text) {
  let start = 0, end;
  while ((end = text.indexOf("\n", start)) !== -1) {
    yield text.slice(start, end);
    start = end + 1;
  }
  if (start < text.length) yield text.slice(start);
}
