import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { cases } from "./cases.mjs";
import { controls, preview, read, signals, studyDigest } from "./study.mjs";

const [, , input, destination, only] = process.argv;
if (!input || !destination || (only && !Object.hasOwn(cases, only))) {
  throw new Error("usage: node replay.mjs INPUTS FRESH-OUTPUT [case]");
}
const out = resolve(destination);
mkdirSync(out, { mode: 0o700 });
const home = join(out, "home");
mkdirSync(home);
const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTEST_DISABLE_PLUGIN_AUTOLOAD: "1",
  HOME: home, XDG_CONFIG_HOME: home, NO_UPDATE_NOTIFIER: "1",
  GOPROXY: "off", GOWORK: "off", GOFLAGS: "-mod=readonly", GOTOOLCHAIN: "local", NO_COLOR: "1" };

function write(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data, { flag: "wx" });
}

function archive(name, spec, dir) {
  const tree = join(dir, "tree");
  mkdirSync(tree, { recursive: true });
  const data = execFileSync("git", ["-C", resolve(input, name), "archive", "--format=tar", spec.revision],
    { maxBuffer: 128 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", tree], { input: data });
  return join(tree, spec.subdir ?? ".");
}

// Apply one intervention to a fresh archive, restoring exact bytes between checks.
function withProbe(root, { append, replace }, run) {
  const before = new Map();
  try {
    for (const [path, addition] of Object.entries(append ?? {})) {
      const file = join(root, path);
      const original = existsSync(file) ? readFileSync(file) : null;
      before.set(file, original);
      if (original) writeFileSync(file, "\n" + addition, { flag: "a" });
      else write(file, addition);
      assert.equal(readFileSync(file, "utf8"), (original ? original.toString() + "\n" : "") + addition, path);
    }
    if (replace) {
      const [path, from, to] = replace;
      const file = join(root, path);
      const source = readFileSync(file, "utf8");
      assert.equal(source.split(from).length, 2, "expected a unique mutation site in " + path);
      assert.notEqual(from, to);
      before.set(file, source);
      writeFileSync(file, source.replace(from, to));
      assert.equal(readFileSync(file, "utf8"), source.split(from).join(to), path);
    }
    const changed = [...before.keys()].map(file => relative(root, file)).sort();
    return { changed, exit: run(changed) };
  } finally {
    for (const [file, original] of before) {
      if (original === null) unlinkSync(file);
      else writeFileSync(file, original);
    }
  }
}

// Keep the two streams in issue order. Later checks cannot vouch for an earlier one.
function invoke(cwd, file, label, changed) {
  const fd = openSync(file, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify({ label, changed }) + "\n");
    const run = spawnSync("sh", ["scripts/architecture.sh"], { cwd, env, stdio: ["ignore", fd, fd], timeout: 180_000 });
    if (run.error) throw run.error;
    assert.equal(run.signal, null);
    return run.status;
  } finally {
    closeSync(fd);
  }
}

function replay(name, spec) {
  const dir = join(out, name);
  const cwd = archive(name, spec, dir);
  const { summary, files } = preview(name, spec, cwd);
  assert.deepEqual(files, preview(name, spec).files, name + " changed since planning");
  if (["javascript", "typescript"].includes(spec.stack)) {
    cpSync(realpathSync(join(input, name + "-modules")), join(cwd, "node_modules"),
      { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false });
  }
  for (const [path, contents] of Object.entries(files)) write(join(cwd, path), contents);
  for (const [path, fixture] of Object.entries(spec.fixtures ?? {})) write(join(cwd, path), read(fixture));
  const results = {};
  for (const [key, probe] of Object.entries(controls(spec))) {
    const file = join(dir, key + ".log");
    const { changed, exit } = withProbe(cwd, probe, paths => invoke(cwd, file, name + "/" + key, paths));
    console.log(name, key, "exit", exit);
    results[key] = { changed, exit, lines: signals(name, spec, readFileSync(file, "utf8")) };
  }
  return { ...summary, results };
}

const results = {};
for (const [name, spec] of Object.entries(cases)) {
  if (!only || name === only) results[name] = replay(name, spec);
}
write(join(out, "results.json"), JSON.stringify({ study: studyDigest(), results }, null, 2) + "\n");
