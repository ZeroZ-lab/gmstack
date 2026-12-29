#!/usr/bin/env node
// Measure the preparation overhead only. This is never secret-scan evidence.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { isolateFixtureGit } from "./fixture-git.mjs";

const count = Number(process.argv[2] ?? 3000);
const trials = Number(process.argv[3] ?? 3);
if (!Number.isSafeInteger(count) || count < 1 || count > 100000 ||
    !Number.isSafeInteger(trials) || trials < 1 || trials > 20) {
  throw new Error("usage: bench-scan.mjs [files 1..100000] [trials 1..20] [verify.sh]");
}
const source = readFileSync(process.argv[4] ?? new URL("../skills/verify/references/verify.sh", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "gm-bench-"));
try {
  const cwd = join(temp, "project");
  const receipt = join(temp, "fixture-scans");
  mkdirSync(join(cwd, "scripts"), { recursive: true });
  writeFileSync(join(cwd, "scripts/verify.sh"), source);
  writeFileSync(join(temp, "npm"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
  writeFileSync(join(temp, "gitleaks"), `#!/bin/sh
if [ "$1" = dir ]; then
  for tree do :; done
  [ "$(find "$tree" -type f -name '*.sample' | wc -l)" -eq ${count} ] || exit 1
  echo complete >>"$GMSTACK_BENCH_RECEIPT" || exit 1
fi
`, { mode: 0o700 });
  const env = isolateFixtureGit({ PATH: temp + ":" + process.env.PATH, TMPDIR: temp, HOME: temp, GMSTACK_BENCH_RECEIPT: receipt });
  execFileSync("git", ["init", "-q"], { cwd, env });
  for (let i = 0; i < count; i++) writeFileSync(join(cwd, i + ".sample"), "small test file\n");
  const samples = [];
  for (let i = 0; i < trials; i++) {
    writeFileSync(receipt, "");
    const start = performance.now();
    execFileSync("sh", ["scripts/verify.sh"], { cwd, env });
    const elapsed = performance.now() - start;
    if (readFileSync(receipt, "utf8") !== "complete\n") throw Error("Expected one complete fixture scan per trial");
    samples.push(Math.round(elapsed));
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(trials / 2);
  const medianMs = (sorted[mid] + sorted[trials - 1 - mid]) / 2;
  console.log(JSON.stringify({ count, trials, samples, medianMs, scanner: "fixture" }));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
