import { split } from "./split.mjs";

export function exportLines(records) {
  return records.flatMap(({ ref, cents, weights }, index) => {
    try {
      return split(cents, weights).map((n, i) => ({ ref, part: i + 1, cents: n }));
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new RangeError("record " + (index + 1));
    }
  });
}
