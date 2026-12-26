export async function importRows(rows, existing, store) {
  const key = r => JSON.stringify([r.zone, r.serial]);
  const seen = new Map(existing.map(row => [key(row), row.label]));
  const added = [];
  for (const [i, row] of rows.entries()) {
    const id = key(row);
    if (!seen.has(id)) {
      added.push(row);
      seen.set(id, row.label);
    } else if (seen.get(id) !== row.label) {
      throw new Error("conflict at " + (i + 1));
    }
  }
  if (added.length) await store(added);
  return added.length;
}
