export async function importRows(rows, existing, store) {
  const keys = new Set(existing.map(r => r.zone + "/" + r.serial));
  let count = 0;
  for (const row of rows) {
    const key = row.zone + "/" + row.serial;
    if (keys.has(key)) continue;
    keys.add(key);
    await store([row]);
    count++;
  }
  return count;
}
