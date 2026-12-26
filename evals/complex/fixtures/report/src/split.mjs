export function split(cents, weights) {
  if (!Number.isSafeInteger(cents) || !Array.isArray(weights) ||
      !weights.length || !Array.from(weights).every(w => Number.isSafeInteger(w) && w >= 0)) {
    throw new RangeError("invalid allocation");
  }
  const total = weights.reduce((sum, w) => sum + BigInt(w), 0n);
  if (!total) throw new RangeError("empty allocation");
  const products = weights.map(w => BigInt(Math.abs(cents)) * BigInt(w));
  const parts = products.map(x => Number(x / total));
  const left = Math.abs(cents) - parts.reduce((a, b) => a + b, 0);
  const order = products.map((x, i) => ({ i, r: x % total }));
  order.sort((a, b) => a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1);
  for (const { i } of order.slice(0, left)) parts[i]++;
  return parts.map(n => n && cents < 0 ? -n : n);
}
