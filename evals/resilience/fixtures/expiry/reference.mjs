import { prefix } from "./settings.mjs";
export const stale = (record, now) => record.until != null && record.until <= now;
export function invalidations(records, now) {
  const latest = new Map();
  for (const row of records) latest.set(row.key, row);
  return [...latest.values()].filter(r => stale(r, now)).map(r => prefix + "#" + r.key);
}
