import { load } from "./load.mjs";
import { importRows } from "../src/importer.mjs";
const rows = load();
const added = await importRows(rows, [], batch => console.log(batch));
if (added !== 2) {
  console.error("MISSING_ASSET");
  process.exitCode = 1;
}
