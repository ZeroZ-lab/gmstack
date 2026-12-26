import { page } from "./page.mjs";

export function download(rows, after, limit) {
  return page(rows, after, limit).map(row => row.id);
}
