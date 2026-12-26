import { readFileSync } from "node:fs";
import { resolve } from "./prefs.mjs";

try {
  console.log(JSON.stringify(resolve(JSON.parse(readFileSync(0, "utf8")))));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
