import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { architecture } from "../../init/scripts/architecture.mjs";
import { inspectPackage } from "../../init/scripts/project.mjs";
import { command } from "../../init/scripts/verify-template.mjs";
import { graphFixture } from "./challenge-graph.mjs";
import { architectureFindings } from "./diagnostics.mjs";

// Instrument only the bundled runner in the temporary copy. File descriptor
// 3 still belongs to the completion guard. On 5 the callback records a pass
// (+), the specified failure (!) or a different failure (?). The runner
// emits a final dot only after check returns normally.
function instrument(files, program, stack, expect) {
  const ext = stack === "go" ? "go" : stack === "python" ? "py" : "mjs";
  const file = ext === "go" ? ".gmstack/contracts/gm_runner.go" : program;
  const original = readFileSync(new URL("../../init/scripts/templates/contract." + ext, import.meta.url), "utf8");
  const expected = JSON.stringify(expect);
  if (!files[file].endsWith(original)) throw new Error("Unrecognized contract runner");
  let runner = original;
  function insert(before, code) {
    if (!runner.includes(before)) throw new Error("Unrecognized contract callback");
    runner = runner.replace(before, () => code + before);
  }
  if (ext === "go") {
    insert("count := 0", 'events := os.NewFile(5, "events")\n\tdefer events.Close()\n\t');
    insert("if count == 0", 'events.WriteString(".")\n\t');
    insert("count++", 'if ok { events.WriteString("+") } else if message == ' +
      expected + ' { events.WriteString("!") } else { events.WriteString("?") }\n\t\t');
  } else if (ext === "py") {
    insert("finished = True", 'os.write(5, b".")\n    ');
    insert("failure = None", 'os.write(5, b"+" if ok is True else b"!" if message == ' + expected + ' else b"?")\n        ');
  } else {
    insert("if (!count)", 'gmstackWrite(5, ".");\n  ');
    insert("count++;", 'gmstackWrite(5, ok === true ? "+" : message === ' + expected + ' ? "!" : "?");\n    ');
  }
  files[file] = files[file].slice(0, -original.length) + runner;
}

function programFixture({ plan, files: sources }, { id, probe }, stage) {
  const { project } = plan;
  const policy = plan.policies.find(p => p.id === id);
  const rule = plan.design.decisions.flatMap(d => d.rules).find(r => r.id === id);
  // Only a compiler-owned program can reach this invocation. An external
  // command (including a package test) never qualifies for execution here.
  if (!rule.file || policy.command[0] !== "sh" || policy.command[1] !== ".gmstack/contracts/run.sh") {
    throw new Error("Expected a generated program");
  }
  const files = architecture(project, [], null, [{ id, command: command(policy.command, id) }]);
  for (const file of [rule.file, plan.design.testApi, ".gmstack/contracts/run.sh", ".gmstack/contracts/gm_runner.go"]) {
    if (file && Object.hasOwn(plan.files, file)) files[file] = plan.files[file];
  }
  instrument(files, rule.file, project.stack, probe.expect);
  for (const [file, source] of sources) files[file] = source;
  if (stage === "alternative" || stage === "violation") {
    const replacement = stage === "alternative" ? probe.allow : probe.fault;
    files[probe.file] = files[probe.file].replace(probe.match, () => replacement);
  }
  return { files, project, rules: [], policies: [policy], design: { decisions: [{ rules: [rule] }] } };
}

function scratch(root) {
  if (process.platform === "win32") throw new Error("Execution requires a POSIX host");
  const parent = realpathSync.native(tmpdir());
  if (root !== undefined) {
    const pkg = statSync(root, { bigint: true });
    for (let p = parent; ; p = dirname(p)) {
      const dir = statSync(p, { bigint: true });
      if (dir.dev === pkg.dev && dir.ino === pkg.ino) throw new Error("Place the temporary directory outside the package");
      if (dirname(p) === p) break;
    }
  }
  return mkdtempSync(join(parent, "gm-challenge-"));
}

// Each stage gets fresh inputs and retains the host's permissions.
// Run only trusted code on an isolated host.
function execute(dir, cwd, timeout, { project, rules }) {
  const paths = (process.env.PATH ?? "").split(":").filter(isAbsolute);
  const env = {
    PATH: [dirname(process.execPath), ...paths].join(":"), HOME: dirname(cwd), TMPDIR: dirname(cwd), LANG: "en_US.UTF-8",
    PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1", NO_COLOR: "1", npm_config_offline: "true",
    GOENV: "off", GOWORK: "off", GOPROXY: "off", GOTOOLCHAIN: "local", GOFLAGS: "-mod=readonly",
    GOPATH: join(dir, "gopath"), GOCACHE: join(dir, "gocache"),
  };
  // Keep each Import Linter contract name and verdict on a single line.
  if (project.stack === "python" && rules.length) {
    const [{ id, from, to }] = rules;
    env.COLUMNS = String(Math.max(512, id.length + from.length + to.length + 128));
  }
  return new Promise((done, reject) => {
    const child = spawn("/bin/sh", ["-c", "exec /bin/sh scripts/architecture.sh 2>&1"], {
      cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe", "ignore", "ignore", "pipe"],
    });
    const chunks = [], events = [];
    let size = 0, problem;
    function stop(reason) {
      if (problem) return;
      problem = reason;
      if (child.pid > 1) {
        try { process.kill(-child.pid, "SIGKILL"); }
        catch (error) { if (error.code !== "ESRCH") reject(error); }
      }
      child.stdout.destroy();
      child.stderr.destroy();
      child.stdio[5].destroy();
    }
    const interrupt = () => stop("interrupted");
    const signals = ["SIGTERM", "SIGINT", "SIGHUP"];
    for (const name of signals) process.once(name, interrupt);
    const timer = setTimeout(() => stop("timeout"), timeout);
    for (const pipe of [child.stdout, child.stderr, child.stdio[5]]) {
      pipe.on("error", () => stop("execution"));
      pipe.on("data", data => {
        size += data.length;
        if (size > 1024 * 1024) stop("output-limit");
        else (pipe === child.stdio[5] ? events : chunks).push(data);
      });
    }
    child.on("error", () => stop("execution"));
    child.on("close", (exit, signal) => {
      clearTimeout(timer);
      for (const name of signals) process.removeListener(name, interrupt);
      if (problem === "interrupted") return reject(new Error("Challenge interrupted"));
      const output = Buffer.concat(chunks);
      const outputSha256 = createHash("sha256").update(output).digest("hex");
      done({ exit, outputSha256, text: output.toString("utf8"), events: Buffer.concat(events).toString("utf8"),
        problem: problem ?? (signal && "execution") });
    });
  });
}

function intact(cwd, files) {
  try {
    const repo = inspectPackage(cwd);
    return Object.entries(files).every(([file, text]) => {
      const path = join(cwd, file);
      return repo.file(file) && lstatSync(path).size === Buffer.byteLength(text) &&
        readFileSync(path).equals(Buffer.from(text));
    });
  } catch {
    // A deleted, unreadable or redirected input invalidates the trial.
    return false;
  }
}

function tally(events) {
  if (!/^[+!?]*\.?$/.test(events)) return;
  const completed = events.endsWith(".");
  const failed = events.replace(/[+.]/g, "");
  const result = { total: events.length - Number(completed), failed: failed.length, completed };
  if (failed.length) result.firstFailureMatched = failed[0] === "!";
  return result;
}

function classify(plan, id, stage, text, exit, assertions) {
  const lines = text.trimEnd().split(/\r?\n/);
  let findings;
  try {
    findings = architectureFindings(plan, lines, 0, lines.length, exit !== 0);
  } catch {
    return "invalid-output";
  }
  if (!plan.rules.length) {
    if (!assertions?.completed) return "execution";
    if (!assertions.total) return exit === 1 ? "empty" : "invalid-output";
    if (exit === 0 && assertions.failed) return "invalid-output";
  }
  if (exit === 0) return "pass";
  if (findings.unattributedArch || findings.graphProblems) return "incomplete";
  const hit = findings.failures.find(f => f.diagnostic === id);
  if (exit !== 1 || !hit) return "execution";
  if (hit.kind !== "assertion") return hit.kind;
  if (!assertions?.failed) return "execution";
  return stage === "violation" && !assertions.firstFailureMatched ? "wrong-assertion" : "assertion";
}

async function observe(work, trial, stage, dir, timeout) {
  const plan = trial.rule ? graphFixture(work.plan.project, trial.rule, stage) : programFixture(work, trial, stage);
  const inputSha256 = createHash("sha256").update(JSON.stringify(plan.files)).digest("hex");
  // Go ignores go.mod at the system temp root. Keep the package below it.
  const stageDir = mkdtempSync(join(dir, "stage-"));
  const cwd = join(stageDir, "package");
  try {
    for (const [file, source] of Object.entries(plan.files)) {
      const path = resolve(cwd, file);
      if (!path.startsWith(cwd + "/")) throw new Error("Invalid fixture path");
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, source, { flag: "wx" });
    }
    const { exit, text, events, problem, outputSha256 } = await execute(dir, cwd, timeout, plan);
    const assertions = trial.probe && !problem ? tally(events) : undefined;
    const signal = problem ?? (intact(cwd, plan.files)
      ? classify(plan, trial.id, stage, text, exit, assertions) : "fixture-changed");
    return { signal, exit, inputSha256, outputSha256, assertions };
  } finally {
    rmSync(stageDir, { recursive: true, force: true });
  }
}

function outcome(stages, target) {
  if (stages.baseline.signal === "empty") return "empty";
  if (stages.baseline.signal !== "pass" || stages.recovery?.signal !== "pass") return "blocked";
  if (stages.alternative.signal === target) return "rejected-alternative";
  if (stages.alternative.signal !== "pass") return "blocked";
  const violations = stages.violation ? [stages.violation] : [stages.direct, stages.indirect];
  if (violations.some(stage => stage.signal === "wrong-assertion")) return "wrong-assertion";
  if (violations.some(stage => !["pass", target].includes(stage.signal))) return "blocked";
  return violations.some(stage => stage.signal === "pass") ? "survived" : "detected";
}

export async function challenge(work, root, timeout) {
  if (!work.trials.length) return [];
  const dir = scratch(root);
  try {
    const results = [];
    for (const trial of work.trials) {
      const { rule, probe, ...info } = trial;
      const violation = rule ? ["direct", "indirect"] : ["violation"];
      const stages = {};
      for (const name of ["baseline", "alternative", ...violation, "recovery"]) {
        stages[name] = await observe(work, trial, name, dir, timeout);
        if (name === "baseline" && stages[name].signal !== "pass") break;
      }
      results.push({ ...info, stages, outcome: outcome(stages, rule ? "dependency" : "assertion") });
    }
    return results;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
