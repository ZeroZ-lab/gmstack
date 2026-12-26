import { load } from "./load.mjs";
import { windows } from "../src/windows.mjs";
const result = windows(load());
console.log(result);
if (result.length !== 1 || result[0].count !== 4) {
  console.error("EXTRA_WINDOW");
  process.exitCode = 1;
}
