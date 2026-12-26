export function page(rows, after, limit = 2) {
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("limit");
  const sorted = rows.filter(r => !r.hidden).sort((a, b) => b.ts - a.ts || (a.id < b.id ? -1 : 1));
  const pos = after == null ? 0 : sorted.findIndex(x => x.id === after) + 1;
  if (after != null && !pos) return [];
  return sorted.slice(pos, pos + limit);
}
