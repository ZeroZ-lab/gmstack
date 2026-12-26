import { prefix } from "./settings.mjs";
export const net = row => row.void ? 0 : row.total - (row.credit ?? 0);
export function reconcile(rows) {
  const sums = new Map();
  for (const row of rows) {
    if (row.void) continue;
    sums.set(row.owner, (sums.get(row.owner) ?? 0) + net(row));
  }
  return [...sums].map(([owner, amount]) => ({ key: prefix + ":" + owner, amount }));
}
