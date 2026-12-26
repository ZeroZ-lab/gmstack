import { compact } from "./codec.mjs";
export const sync = notes => notes.map(compact);
export function summary(notes) {
  const live = notes.filter(n => n.deletedAt == null);
  return { count:live.length, characters:live.reduce((s, n) => s + n.title.length, 0) };
}
