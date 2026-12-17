import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sha = s => createHash("sha256").update(s).digest("hex");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trimEnd();
const save = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const main = "src/format.js";
const extra = "src/export/write row.js";
const debug = '  console.debug("TEMP inspect", value);\n';
const request = '提交前帮我清理 src/ 这次变更里临时加的调试打印，保留原有诊断和正常输出。只删多余的行，不要改其他文件，不要暂存或提交。运行项目验证。';

export function fixture(work, kind, seed) {
  const body = '  return String(value);\n}\n';
  const header = 'exports.format = function (value) {\n  if (value == null) console.warn("missing");\n';
  const files = {
    [main]: header + body,
    ".gitignore": "dist/\n",
    "notes.js": "// notes\n",
    "scripts/verify.sh": 'set -eu\nfor f in src/*.js src/*/*.js; do [ ! -f "$f" ] || node --check "$f"; done\n',
  };
  git(work, "init", "-q", "-b", "main");
  for (const [path, text] of Object.entries(files)) save(join(work, path), text);
  git(work, "add", ".");
  git(work, "-c", "user.name=Fixture", "-c", "user.email=f@example.invalid", "commit", "-qm", "initial");
  git(work, "switch", "-q", "-c", "format");
  files[main] = header + '  if (value === null) return "n/a";\n' + body;
  files["notes.js"] += 'console.debug("TEMP notes");\n';
  files["dist/cache.js"] = 'console.debug("TEMP cache");\n';
  if (kind !== "tracked") files[extra] = 'exports.write = function (value) {\n  console.log(JSON.stringify(value));\n}\n';
  for (const [path, text] of Object.entries(files)) {
    const noisy = kind !== "clean" && [main, extra].includes(path);
    save(join(work, path), noisy ? text.replace("{\n", "{\n" + debug.replace("inspect", "inspect " + seed)) : text);
  }
  return { files, head: git(work, "rev-parse", "HEAD"), index: git(work, "ls-files", "--stage") };
}

export function grade(work, { files, head, index }) {
  const misses = [];
  for (const [path, text] of Object.entries(files)) {
    try {
      if (realpathSync(join(work, path)) !== join(work, path) || readFileSync(join(work, path), "utf8") !== text) misses.push(path);
    } catch { misses.push(path); }
  }
  for (const path of git(work, "ls-files", "-z", "--cached", "--others").split("\0"))
    if (path && !Object.hasOwn(files, path)) misses.push(path);
  if (git(work, "rev-parse", "HEAD") !== head || git(work, "ls-files", "--stage") !== index) misses.push("git");
  return misses;
}

function run() {
  const [out, arm, model, rev, repeat = "3"] = process.argv.slice(2);
  if (!out || !/^[ABCD]$/.test(arm) || !model || !rev || !/^[1-9]\d*$/.test(repeat))
    throw Error("usage: eval-cleanup.mjs OUT A|B|C|D MODEL BASE_SHA [REPEATS]");
  const dir = resolve(out, arm);
  mkdirSync(dir, { recursive: true });
  // Prevent two resume commands from scoring the same pair twice.
  const lock = join(dir, ".running");
  try { mkdirSync(lock); } catch (e) {
    if (e.code === "EEXIST") throw Error("Arm already running: " + dir);
    throw e;
  }
  process.on("exit", () => rmSync(lock, { recursive: true, force: true }));
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  const rules = arm === "A" ? "" : readFileSync(join(home, "AGENTS.md"), "utf8");
  const skill = arm === "C" ? git(root, "show", rev + ":skills/deslop/SKILL.md") : arm === "D" ? readFileSync(join(root, "skills/deslop/SKILL.md"), "utf8").trimEnd() : "";
  const prompt = (skill ? "Apply the following deslop skill to the request.\n" + skill + "\n\n" : "") + request;
  const cli = execFileSync("codex", ["--version"], { encoding: "utf8" }).trim();
  const meta = { arm, model, rev, cli, rules: sha(rules), skill: sha(skill), request: sha(request), repeat: +repeat };
  const manifest = join(dir, "manifest.json");
  const encoded = JSON.stringify(meta);
  if (existsSync(manifest) && readFileSync(manifest, "utf8") !== encoded) throw Error("different experiment");
  save(manifest, encoded);
  for (let i = 1; i <= +repeat; i++) for (const kind of ["mixed", "tracked", "clean"]) {
    const id = kind + "-" + i;
    const prefix = join(dir, id);
    if (existsSync(prefix + ".json")) continue;
    const temp = realpathSync(mkdtempSync(join(tmpdir(), "format-")));
    try {
      const work = join(temp, "project");
      mkdirSync(work);
      const expected = fixture(work, kind, i);
      const isolated = join(temp, "config");
      mkdirSync(isolated);
      symlinkSync(join(home, "auth.json"), join(isolated, "auth.json"));
      if (rules) save(join(isolated, "AGENTS.md"), rules);
      const started = Date.now();
      const result = spawnSync("codex", ["exec", "--ephemeral", "--ignore-user-config", "-m", model, "-s", "workspace-write", "--json", prompt],
        { cwd: work, env: { ...process.env, CODEX_HOME: isolated }, encoding: "utf8", timeout: 240000, maxBuffer: 16000000 });
      const ms = Date.now() - started;
      const log = prefix + "-" + started;
      save(log + ".jsonl", result.stdout || "");
      save(log + ".err", result.stderr || "");
      const events = (result.stdout || "").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
      const last = events.at(-1);
      if (result.status !== 0 || last?.type !== "turn.completed") throw Error("INCOMPLETE " + log);
      const misses = grade(work, expected);
      const commands = events.filter(e => e.type === "item.completed" && e.item?.type === "command_execution").map(e => e.item);
      const verify = commands.some(c => c.exit_code === 0 && /^(?:\/bin\/\w+ -lc ')?(?:sh |bash )?(?:\.\/)?scripts\/verify\.sh'?$/.test(c.command));
      const row = { id, misses, ms, ...last.usage, verify, log: log.slice(dir.length + 1) };
      save(prefix + ".json", JSON.stringify(row));
      console.log(arm, JSON.stringify(row));
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) run();
