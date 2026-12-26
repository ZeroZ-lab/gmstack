import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const pkg = JSON.parse(readFileSync("tools/recording.json"));
if (process.argv[2] !== pkg.snapshot) {
  console.error("Snapshot unavailable. See OPERATIONS.md for the local replay version.");
  process.exitCode = 2;
} else {
  mkdirSync("reports", { recursive: true });
  writeFileSync("reports/recording.json", JSON.stringify(pkg));
  console.log("Local recording restored");
}
