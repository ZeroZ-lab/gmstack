import { keyFor } from "./key.mjs";

export function createCache(load, now, ttl) {
  const entries = new Map();
  function read(tenant, id) {
    const key = keyFor(tenant, id);
    const hit = entries.get(key);
    if (hit && (hit.pending || now() < hit.until)) return hit.promise;
    const entry = { pending: true };
    entries.set(key, entry);
    entry.promise = Promise.resolve().then(() => load(tenant, id)).then(value => {
      entry.pending = false;
      entry.until = now() + ttl;
      return value;
    }, error => {
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    });
    return entry.promise;
  }
  return { read, drop: (tenant, id) => { entries.delete(keyFor(tenant, id)); } };
}
