export function apply(initial, rows) {
  const out = new Map(Object.entries(initial));
  const seen = new Map();
  for (const [i, row] of rows.entries()) {
    const fail = () => { throw new Error("row " + (i + 1)); };
    if (!row || typeof row !== "object" || Array.isArray(row)) fail();
    const { sku, delta, v, op } = row;
    if (typeof sku !== "string" || !sku || !Number.isSafeInteger(delta)) fail();
    if (v === 2) {
      if (typeof op !== "string" || !op) fail();
      const prior = seen.get(op);
      if (prior) {
        if (prior.sku !== sku || prior.delta !== delta) fail();
        continue;
      }
      seen.set(op, row);
    } else if ("v" in row || "op" in row) fail();
    const next = (out.get(sku) ?? 0) + delta;
    if (!Number.isSafeInteger(next) || next < 0) fail();
    out.set(sku, next);
  }
  return Object.fromEntries(out);
}
