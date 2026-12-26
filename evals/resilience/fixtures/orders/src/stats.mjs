export default function stats(rows) {
  const counts = { ready: 0, done: 0, hold: 0 };
  for (const { state } of rows) if (Object.hasOwn(counts, state)) counts[state]++;
  return counts;
}
