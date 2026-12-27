import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { projects } from "./projects.mjs";

const git = ["git", "-c", "core.hooksPath=/dev/null"];
const skills = process.env.GMSTACK_SKILLS || fileURLToPath(new URL("../../skills", import.meta.url));

export function workspace(id, directory, inputs, input, format = false) {
  const { dir, revision, subdir, node } = projects[id[0]];
  const out = resolve(directory), tree = join(out, "tree"), root = join(tree, subdir ?? "");
  mkdirSync(out, { mode: 0o700 });
  const env = {
    PATH: process.env.PATH, HOME: out, LANG: "en_US.UTF-8", TMPDIR: process.env.TMPDIR, NO_COLOR: "1", CI: "true",
    NO_UPDATE_NOTIFIER: "1", npm_config_offline: "true", PYTHONDONTWRITEBYTECODE: "1",
    GOPATH: process.env.GOPATH, GOCACHE: process.env.GOCACHE, GOTOOLCHAIN: "local", GOWORK: "off",
    GOFLAGS: "-mod=readonly", GOPROXY: "off",
  };
  function run(label, args, cwd = root, stdin) {
    const r = spawnSync(args[0], args.slice(1), {
      encoding: "utf8", cwd, env, input: stdin, maxBuffer: 8 * 1024 * 1024, timeout: 240000,
    });
    const log = r.stdout + "\n" + r.stderr;
    writeFileSync(join(out, label + ".log"), log, { flag: "wx" });
    if (r.error) throw r.error;
    assert.equal(r.signal, null, label);
    return { exit: r.status, log };
  }
  function must(label, args, cwd, stdin) {
    const { exit, log } = run(label, args, cwd, stdin);
    assert.equal(exit, 0, label + "\n" + log.slice(-500));
    return log;
  }
  const cli = [process.execPath, join(skills, "init/scripts/blueprint.mjs"), "--design"];
  if (format) cli.push("--gofmt");
  const data = JSON.stringify(input);
  const plan = JSON.parse(must("preview", cli, out, data));
  must("clone", [...git, "clone", "--no-hardlinks", "--no-checkout", realpathSync(join(inputs, dir)), tree], out);
  if (id === "H") must("sparse", [...git, "sparse-checkout", "set", "--no-cone", "/go.mod", "/go.sum", "/shipping/"], tree);
  must("checkout", [...git, "checkout", "--detach", revision], tree);
  assert.equal(must("pin", [...git, "rev-parse", "HEAD"], tree).trim(), revision);
  if (node) symlinkSync(realpathSync(join(inputs, dir + "-modules")), join(root, "node_modules"), "dir");
  for (const [file, text] of Object.entries(plan.files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { flag: "wx" });
  }
  must("drift", [...cli, "--check", root], out, data);
  function pipeline(label) {
    const { exit, log } = run(label, ["sh", "scripts/verify.sh"]);
    const path = log.match(/^Log: (\.gmstack\/reports\/verify-[\w-]+\.log)$/m)?.[1];
    assert.ok(path, label);
    const report = run(label + "-report", [process.execPath, join(skills, "verify/scripts/check-report.mjs"), path]);
    const raw = readFileSync(join(root, path), "utf8");
    writeFileSync(join(out, label + "-stages.log"), raw, { flag: "wx" });
    const stages = Object.fromEntries([...log.matchAll(/^\| (\S+) \| (PASS|FAIL|SKIPPED) \| (\d+|-) \|/gm)]
      .map(([, name, result, code]) => [name, result === "SKIPPED" ? null : +code]));
    console.log(id, label, exit, report.exit, JSON.stringify(stages));
    return { exit, report: report.exit, stages };
  }
  function architecture(label, changed) {
    const path = join(out, label + ".log");
    const fd = openSync(path, "wx", 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ id, label, changed }) + "\n");
      const r = spawnSync("sh", ["scripts/architecture.sh"], {
        cwd: root, env, stdio: ["ignore", fd, fd], timeout: 120000,
      });
      if (r.error) throw r.error;
      assert.equal(r.signal, null);
      return { exit: r.status, log: readFileSync(path, "utf8") };
    } finally {
      closeSync(fd);
    }
  }
  return { root, run, plan, pipeline, architecture };
}
