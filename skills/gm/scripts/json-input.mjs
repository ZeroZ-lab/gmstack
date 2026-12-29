import { isUtf8 } from "node:buffer";
import { readFileSync } from "node:fs";

// Node's JSON parser can quote command arguments or source text. Retain
// only its numeric location, using a caller-supplied label for the input.
export function jsonMessage(error, label) {
  if (!(error instanceof SyntaxError)) return error.message;
  const location = error.message.match(/ at position \d+(?: \(line \d+ column \d+\))?$/)?.[0] ?? "";
  return "Invalid JSON in " + label + location;
}

export function readJson(source, label, { allowEmpty = false } = {}) {
  const bytes = Buffer.isBuffer(source) ? source : readFileSync(source);
  if (!isUtf8(bytes)) throw Error("Invalid UTF-8 in " + label);
  const text = bytes.toString("utf8");
  try {
    return JSON.parse(allowEmpty ? text.trim() || "{}" : text);
  } catch (error) {
    throw Error(jsonMessage(error, label));
  }
}
