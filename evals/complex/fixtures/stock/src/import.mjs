import { readFileSync } from "node:fs";
import { apply } from "./stock.mjs";

const { initial, rows } = JSON.parse(readFileSync(0, "utf8"));
try {
  console.log(JSON.stringify(apply(initial, rows)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
