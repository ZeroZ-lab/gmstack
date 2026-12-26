import { group } from "./key.mjs";

export async function flush(batch, send, width = 2) {
  if (!Number.isSafeInteger(width) || width < 1) throw new RangeError("width");
  const groups = new Map();
  batch.forEach((job, index) => {
    const key = group(job);
    if (!groups.has(key)) groups.set(key, { job, positions: [] });
    groups.get(key).positions.push(index);
  });
  const jobs = [...groups.values()];
  const out = new Array(batch.length);
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const { job, positions } = jobs[cursor++];
      let outcome;
      try {
        outcome = { ok: true, value: await send(job) };
      } catch (error) {
        outcome = { ok: false, error };
      }
      for (const index of positions) out[index] = { ...outcome };
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, worker));
  return out;
}
