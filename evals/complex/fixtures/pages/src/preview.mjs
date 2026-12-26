import { page } from "./page.mjs";

export function preview(rows, after, limit) {
  return page(rows, after, limit);
}
