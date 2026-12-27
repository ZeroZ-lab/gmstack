#!/usr/bin/env node
// Full-pipeline controls on two upstream checkouts with all required tools prepared.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cases as packages } from "../blueprint/cases.mjs";
import { cases } from "./cases.mjs";
import { read } from "./study.mjs";

const [, , name, inputs, dest] = process.argv;
if (!["chalk", "click"].includes(name) || !inputs || !dest) {
  throw new Error("usage: node pipeline.mjs chalk|click INPUTS FRESH-OUTPUT");
}
const out = resolve(dest);
const cwd = join(out, "project");
mkdirSync(out, { mode: 0o700 });
const skills = process.env.GMSTACK_SKILLS || fileURLToPath(new URL("../../skills", import.meta.url));
const cli = [process.execPath, join(skills, "init/scripts/blueprint.mjs")];
const checker = [process.execPath, join(skills, "verify/scripts/check-report.mjs")];
const git = ["git", "-c", "core.hooksPath=/dev/null"];
const env = { ...process.env, NO_UPDATE_NOTIFIER: "1", HOME: out, XDG_CONFIG_HOME: out, npm_config_offline: "true" };
function run(label, args, input, expected = 0, directory = cwd) {
  const r = spawnSync(args[0], args.slice(1), {
    cwd: directory, env, encoding: "utf8", input: JSON.stringify(input), timeout: 480000, maxBuffer: 8 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  writeFileSync(join(out, label + ".log"), r.stdout + "\n" + r.stderr, { flag: "wx" });
  assert.equal(r.status, expected, name + " " + label);
  return r.stdout;
}

const { revision, stack, source, layout, modules, checks, fixtures } = cases[name];
const request = { tier: "S", architecture: [{ name, modules, checks }] };
const draft = JSON.parse(run("suggest", [...cli, "--suggest"],
  { ...request, stack, source, layout, ...packages[name].planned }, 0, out));
assert.deepEqual(draft.unresolved, []);
const plan = JSON.parse(run("preview", cli, draft.brief, 0, out));
run("clone", [...git, "clone", "--no-hardlinks", "--no-checkout", resolve(inputs, name), cwd], undefined, 0, out);
run("checkout", [...git, "checkout", "--detach", revision]);
assert.equal(run("pin", [...git, "rev-parse", "HEAD"]).trim(), revision);
const inspected = JSON.parse(run("inspect", [...cli, "--suggest", "--root", cwd], request));
const actual = JSON.parse(run("compile", [...cli, "--root", cwd], inspected.brief));
assert.deepEqual(actual.conflicts, []);
assert.deepEqual(actual.files, plan.files);
if (name === "chalk") cpSync(realpathSync(join(inputs, "chalk-modules")), join(cwd, "node_modules"),
  { recursive: true, verbatimSymlinks: true });
for (const [path, data] of Object.entries(plan.files)) {
  mkdirSync(dirname(join(cwd, path)), { recursive: true });
  writeFileSync(join(cwd, path), data, { flag: "wx" });
}
for (const [path, file] of Object.entries(fixtures ?? {})) {
  writeFileSync(join(cwd, path), read(file), { flag: "wx" });
}

function verify(label, failure) {
  const status = failure ? 1 : 0;
  const output = run(label, ["sh", "scripts/verify.sh"], undefined, status);
  const log = output.match(/^Log: (\.gmstack\/reports\/verify-[\w-]+\.log)$/m)?.[1];
  assert.ok(log);
  run(label + "-report", [...checker, log], undefined, status);
  const failures = [...output.matchAll(/^\| (\S+) \| FAIL \|/gm)].map(m => m[1]);
  assert.deepEqual(failures, failure ? ["arch"] : []);
  const content = readFileSync(join(cwd, log), "utf8");
  if (failure) assert.ok(content.split("\n").some(line => line.startsWith(name + "-facade ") &&
    (line.includes(" -> ") || line.endsWith(" BROKEN"))));
  console.log(name, label, failure ? "only arch rejected the facade bypass" : "pipeline and report passed");
}

verify("clean", false);
const [file, data] = name === "chalk" ? ["source/gm-user.js", "export {stringReplaceAll} from './utilities.js';\n"] :
  ["src/click/gm_user.py", "from ._textwrap import TextWrapper as TextWrapper\n"];
writeFileSync(join(cwd, file), data, { flag: "wx" });
try {
  verify("bypass", true);
} finally {
  unlinkSync(join(cwd, file));
}
verify("restored", false);
run("drift", [...cli, "--check", cwd], draft.brief);
run("unchanged", [...git, "diff", "--exit-code", "HEAD"]);
