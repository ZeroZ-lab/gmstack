import { load } from "./load.mjs";
import { drain } from "../src/feed.mjs";
const data = load(), seen = [], saved = [];
await drain(async i => data[i], item => seen.push(item), x => saved.push(x), "begin");
console.log({ seen, saved });
if (seen.join() !== "alpha,beta") {
  console.error("LOST_PAGE");
  process.exitCode = 1;
}
