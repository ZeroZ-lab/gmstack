#!/usr/bin/env node
// Run reviewed, self-contained node:test files only on an isolated host.
// A temporary tree and Node's permission flags do not sandbox untrusted code.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { safePath } from "../../init/scripts/library.mjs";
import { inspectPackage } from "../../init/scripts/project.mjs";

const usage = "probe.mjs TEST SOURCE MATCH REPLACEMENT [MATCH REPLACEMENT ...] [-- HELPER ...]";
const script = path => /\.[cm]?js$/.test(path);
const permission = process.allowedNodeEnvironmentFlags.has("--permission") ? "--permission" : "--experimental-permission";

function inputs(paths) {
  const repo = inspectPackage(process.cwd());
  const files = new Map();
  let budget = 4 * 1024 * 1024;
  for (const name of paths) {
    safePath(name);
    if (files.has(name) || name.split("/").includes("node_modules") ||
        (!script(name) && !name.endsWith(".json")) || !repo.file(name)) throw Error("Invalid or duplicate file");
    const size = lstatSync(name).size;
    if (size > 1024 * 1024 || size > budget) throw Error("Inputs exceed size limit");
    const bytes = readFileSync(name);
    if (bytes.length !== size || bytes.includes(0)) throw Error("Invalid or changing input");
    files.set(name, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
    budget -= size;
  }
  return files;
}

function execute(files, test) {
  const parent = realpathSync(tmpdir());
  const rel = relative(realpathSync(process.cwd()), parent);
  if ((rel !== ".." && !rel.startsWith(".." + sep)) || parent.includes("*")) {
    throw Error("Use a temporary directory outside the project without wildcards");
  }
  const root = mkdtempSync(join(parent, "gm-probe-"));
  try {
    for (const [name, text] of files) {
      const dest = join(root, name);
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
      writeFileSync(dest, text, { flag: "wx", mode: 0o600 });
    }
    return spawnSync(process.execPath, [permission, "--allow-fs-read=" + root, "--test-reporter=tap", join(root, test)], {
      cwd: root, encoding: "utf8", timeout: 15000, killSignal: "SIGKILL", maxBuffer: 1 << 20,
      env: { HOME: root, TMPDIR: root, PATH: dirname(process.execPath), NO_COLOR: "1" },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function testAssertion(block) {
  if (!/^  failureType: 'testCodeFailure'$/m.test(block) ||
      !/^  code: 'ERR_ASSERTION'$/m.test(block) || !/^  name: 'AssertionError'$/m.test(block)) return false;
  // A context hook may be reported as testCodeFailure. A truncated stack
  // without a runner frame cannot establish where the assertion ran.
  const stack = block.match(/^  stack: \|-?\n((?:    .*\n)*)/m)?.[1];
  if (!stack || /^    (?:async )?(?:TestHook\.|TestContext\.(?:before|after)(?:Each)? )/m.test(stack)) return false;
  return /^    (?:async )?Test\.(?:runInAsyncScope \(node:async_hooks:|run \(node:internal\/test_runner\/test:)/m.test(stack);
}

function check(result, original) {
  const { status, stdout } = result;
  if (result.error || result.signal) throw Error("Probe interrupted or exceeded execution limits");
  // A fatal teardown can follow a complete TAP summary. Node 20 also writes
  // its own permission warning on startup. Keep both visible to the caller.
  const stderr = result.stderr.replaceAll("\r\n", "\n").trim();
  const startup = /^\(node:\d+\) ExperimentalWarning: Permission is an experimental feature and might change at any time\n\(Use `node --trace-warnings \.\.\.` to show where the warning was created\)$/;
  if (stderr && !(permission === "--experimental-permission" && startup.test(stderr))) {
    throw Error("Unexpected stderr. Check setup and teardown.");
  }
  const tap = stdout.replaceAll("\r\n", "\n");
  const cases = [...tap.matchAll(/^(?:not )?ok \d+ - (.+)$/gm)].map(m => m[1]);
  const summary = tap.match(
    /^# tests (\d+)\n# suites 0\n# pass (\d+)\n# fail (\d+)\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms [\d.]+\s*$/m);
  if (!cases.length || !summary || !tap.endsWith(summary[0]) || cases.length !== Number(summary[1]) ||
      cases.length !== Number(summary[2]) + Number(summary[3])) throw Error("Expected complete flat node:test results");
  if (!original && status !== 0) throw Error("Original copy failed");
  if (original && JSON.stringify(cases) !== JSON.stringify(original)) throw Error("Test list changed");
  const failed = Number(summary[3]);
  // The same error code can come from a hook or a custom error. Only accept
  // assertion diagnostics belonging to a failed test body in this flat report.
  const failures = [...tap.matchAll(/^not ok \d+ - .+\n  ---\n([\s\S]*?)^  \.\.\.$/gm)];
  if (status !== (failed ? 1 : 0) || failed !== failures.length ||
      failed !== (tap.match(/^not ok /gm)?.length ?? 0) || /^# (?:Error|Warning):/m.test(tap) ||
      failures.some(([, block]) => !testAssertion(block))) {
    throw Error("Expected assertion failures only. Inspect setup and diagnostics.");
  }
  return cases;
}

function run(files, test, label, original) {
  const result = execute(files, test);
  if (result.stderr) process.stderr.write(result.stderr);
  let cases;
  try {
    cases = check(result, original);
  } catch (error) {
    if (result.stdout) process.stdout.write(result.stdout);
    throw Error(`${label} blocked (exit ${result.status}): ${error.message}`);
  }
  const outcome = original && result.status === 0 ? " survived" : "";
  console.log(`${label} exit ${result.status}${outcome} (${cases.length} tests)`);
  if (result.status) process.stdout.write(result.stdout);
  return { cases, status: result.status };
}

function main([test, source, ...args]) {
  const split = args.indexOf("--");
  const helpers = split < 0 ? [] : args.splice(split).slice(1);
  if (!script(test) || !script(source) || !args.length || args.length % 2 || args.length > 16 ||
      helpers.length > 32 || (split >= 0 && !helpers.length)) throw Error(usage);
  const files = inputs([test, source, ...helpers]);
  const text = files.get(source);
  const variants = [];
  for (let i = 0; i < args.length; i += 2) {
    const from = args[i], to = args[i + 1];
    if (!from || from === to || text.indexOf(from) < 0 || text.indexOf(from) !== text.lastIndexOf(from)) {
      throw Error("Each edit needs a unique literal and a different replacement");
    }
    variants.push(text.replace(from, () => to));
  }
  const { cases } = run(files, test, "original");
  let exit = 0;
  for (const [i, variant] of variants.entries()) {
    files.set(source, variant);
    try {
      const { status } = run(files, test, "variant " + (i + 1), cases);
      exit = Math.max(exit, status);
    } catch (error) {
      console.error(error.message);
      exit = 2;
    }
  }
  process.exitCode = exit;
  console.log("Inspect each assertion against the intended fault. Passing variants survived.");
}

try {
  if (process.argv.length === 3 && process.argv[2] === "--help") console.log(usage);
  else main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
