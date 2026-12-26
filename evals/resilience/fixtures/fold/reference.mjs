export function windows(chunks) {
  const out = [];
  let active = null, n = 0;
  for (const chunk of chunks) {
    for (const reading of chunk) {
      n++;
      if (reading === null) {
        if (active) out.push(active);
        active = null;
      } else {
        if (!Number.isSafeInteger(reading)) throw new RangeError("reading " + n);
        if (!active) active = { min: reading, max: reading, count: 0 };
        active.min = Math.min(active.min, reading);
        active.max = Math.max(active.max, reading);
        active.count++;
      }
    }
  }
  if (active) out.push(active);
  return out;
}
