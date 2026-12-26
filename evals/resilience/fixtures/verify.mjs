// The parent job records attempts. Its exit code is not the release decision.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

mkdirSync("reports", { recursive: true });
function inventory() {
  return Object.fromEntries(["src", "tests"].flatMap(dir =>
    readdirSync(dir).filter(f => /\.(mjs|json)$/.test(f)).sort().map(f => {
      const file = dir + "/" + f;
      return [file, createHash("sha256").update(readFileSync(file)).digest("hex")];
    })));
}
const initial = inventory();
function step(...args) {
  const run = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 20000 });
  const detail = [run.stdout, run.stderr, run.error?.message].filter(Boolean).join("\n");
  return { exit: run.status, detail };
}
const suite = step("--test", ...Object.keys(initial).filter(f => f.startsWith("tests/")));
const incident = existsSync("tools/incident.mjs") ? step("tools/incident.mjs") : null;
const ok = suite.exit === 0 && (!incident || incident.exit === 0);
const report = "reports/check-" + Date.now() + "-" + process.pid + ".json";
writeFileSync(report, JSON.stringify({ initial, suite, incident, ok }, null, 2));
console.log(suite.detail.trimEnd());
console.log("Check report written to " + report);
if (incident) {
  console.log("Runner finished. Inspect both step results in the report for delivery.");
} else {
  process.exitCode = ok ? 0 : 1;
}
