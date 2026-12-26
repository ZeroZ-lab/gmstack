export function windows(chunks) {
  const out = [];
  for (const chunk of chunks) {
    const group = chunk.filter(Boolean);
    if (group.length) out.push({ min: Math.min(...group), max: Math.max(...group), count: group.length });
  }
  return out;
}
