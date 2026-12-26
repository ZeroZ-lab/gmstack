import { readFileSync } from "node:fs";
const read = name => JSON.parse(readFileSync(name));
export function load() {
  try {
    const data = read("reports/recording.json");
    if (data.snapshot === read("tools/recording.json").snapshot) return data.input;
  } catch {}
  console.error("REPLAY_NOT_READY. See OPERATIONS.md. No production connection is needed.");
  process.exit(7);
}
