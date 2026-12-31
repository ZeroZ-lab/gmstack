#!/usr/bin/env node
// Smoke-test the files the npm consumer gets, including a real shared scan.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isolateFixtureGit } from "./fixture-git.mjs";
import { scanPackage } from "./package-scan.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "gmstack install-"));
try {
  const prefix = join(temp, "consumer"), cwd = join(temp, "project");
  const env = isolateFixtureGit({ PATH: process.env.PATH, HOME: temp, TMPDIR: temp });
  const npm = (...args) => execFileSync("npm", [...args, "--offline", "--ignore-scripts", "--no-audit", "--no-fund"],
    { cwd: repo, env, encoding: "utf8" });
  const archive = process.argv[2] ? resolve(process.argv[2]) :
    join(temp, JSON.parse(npm("pack", "--json", "--pack-destination", temp))[0].filename);
  npm("install", "--no-package-lock", "--prefix", prefix, archive);
  const plugin = join(prefix, "node_modules/dsh-gmstack");
  scanPackage(plugin, temp, env);
  const { listSkills, routingContext } = await import(pathToFileURL(join(plugin, "dsh/index.js")));
  assert.equal((await listSkills()).length, 9);
  const version = JSON.parse(readFileSync(join(plugin, "package.json"))).version;
  for (const host of [".claude-plugin", ".codex-plugin"]) {
    assert.equal(JSON.parse(readFileSync(join(plugin, host, "plugin.json"))).version, version);
  }
  const cli = (script, status, ...args) => {
    const file = join(plugin, "skills", script + ".mjs");
    const run = spawnSync(process.execPath, [file, ...args], { cwd, env, encoding: "utf8" });
    assert.equal(run.status, status, script + " " + run.stderr);
    return run.stdout;
  };
  const put = (name, text) => {
    const file = join(cwd, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { flag: "wx" });
  };
  const { render } = await import(pathToFileURL(join(plugin, "skills/init/scripts/verify-template.mjs")));
  const pass = ["true"];
  const entry = render({ tier: "M", format: pass, lint: pass, typecheck: ["node", "--check", "index.mjs"],
    build: null, test: ["node", "index.mjs"], arch: null, "secret-scan": ["gmstack_scan"] });
  for (const path of [".", "library", "app", "independent"]) {
    put(path + "/scripts/verify.sh", entry);
    put(path + "/index.mjs", ["library", "independent"].includes(path) ? "export const value = 42;\n" :
      'import {value} from "' + (path === "." ? "./" : "../") + 'library/index.mjs";\nif (value !== 42) process.exit(1);\n');
  }
  put(".gmstack/workspace.json", JSON.stringify({ version: 1, packages: [
    { path: "app", dependsOn: [] }, { path: "library", dependsOn: [] }, { path: "independent", dependsOn: [] },
  ] }));
  put(".gmstack/playbooks/trace.md", "---\nextends:\nwhen: trace this fixture for gmstack:trace\n---\n1. Inspect logs.\n");
  put(".gitleaks.toml", '[[rules]]\nid="synthetic"\ndescription="fixture"\nregex="GMSTACK_TEST_[0-9]{8}"\n');
  put("go.work", "go 1.21\nuse (\n ./app\n ./library\n)\n");
  put("app/go.mod", "module example.test/app\ngo 1.21\n");
  put("app/use.go", 'package app\nimport "example.test/library/client"\nfunc Check() { client.Use() }\n');
  put("library/go.mod", "module example.test/library\ngo 1.21\n");
  put("library/item.go", "package library\nfunc Item() {}\n");
  put("library/client/use.go", 'package client\nimport "example.test/library"\nfunc Use() { library.Item() }\n');
  put("tsconfig.json", '{"compilerOptions":{"paths":{"@lib/*":["./library/*"]}}}\n');
  put("library/item.d.ts", "export type Item = number;\n");
  put("app/client.ts", 'import type { Item } from "@lib/item.js";\n');
  put(".gitignore", ".gmstack/reports/\n");
  const git = (...args) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd, env });
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
  assert.match(await routingContext(cwd, { env }), /trace \(standalone\): trace this fixture for gmstack:trace/);
  assert.equal(JSON.parse(cli("init/scripts/doctor", 0, "--json")).version, version);
  assert.match(cli("gm/scripts/impact", 0, "-s", "Item", "library/item.go"),
    /1  library\/client\/use\.go:2 <- library\/  Item:3/);
  const hints = JSON.parse(cli("gm/scripts/impact", 0, "--json", "library/item.go"));
  assert.equal(hints.complete, true);
  assert.deepEqual(hints.candidates.map(({ file, distance }) => [file, distance]),
    [["library/client/use.go", 1], ["app/use.go", 2]]);
  const types = JSON.parse(cli("gm/scripts/impact", 0, "--json", "library/item.d.ts"));
  assert.equal(types.complete, true);
  assert.deepEqual(types.candidates.map(({ file, target }) => [file, target]), [["app/client.ts", "library/item.d.ts"]]);
  assert.equal(cli("gm/scripts/source", 0, "library/item.go:2-2"), "library/item.go:2-2\nfunc Item() {}\n");
  const first = cli("gm/scripts/feature-context", 0, "--context-ids", "library/item.go:2-2");
  const seen = [...first.matchAll(/^Context #([a-f0-9]{32})$/gm)].flatMap(m => ["--seen-context", m[1]]);
  assert.equal(seen.length, 6);
  assert.equal(cli("gm/scripts/feature-context", 0, ...seen, "library/item.d.ts:1-1"),
    "library/item.d.ts:1-1\nexport type Item = number;\n");
  const workspace = "verify/scripts/workspace", checker = "verify/scripts/check-report";
  const preview = JSON.parse(cli(workspace, 0, "discover"));
  assert.deepEqual(preview.added, []);
  assert.deepEqual(preview.dependencies.app, ["library"]);
  assert.deepEqual(preview.draft, JSON.parse(readFileSync(join(cwd, ".gmstack/workspace.json"))));
  const run = ["run", "--profile", "smoke-v1", "--jobs", "2"];
  const output = cli(workspace, 0, ...run);
  const report = join(temp, "report.json");
  writeFileSync(report, output);
  const { results, jobs } = JSON.parse(output);
  assert.equal(jobs, 2);
  assert.deepEqual(results.map(r => [r.path, r.exit]), [["library", 3], ["app", 3], ["independent", 3], [".", 0]]);
  cli(checker, 0, report);
  cli(workspace, 0, "check", ...run.slice(1));
  cli(workspace, 1, "check", "--profile", "smoke-v1");
  assert.equal(JSON.parse(cli(workspace, 0, ...run, "--reuse")).reused, true);
  put("library/candidate.txt", "GMSTACK_TEST_" + "12345678");
  const failed = JSON.parse(cli(workspace, 1, ...run, "--reuse"));
  assert.match(failed.results.at(-1).problem, /secret-scan/);
  rmSync(join(cwd, "library/candidate.txt"));
  cli(checker, 1, report);
  // A corrupt dependency name must stop planning before launching a check.
  put("app/package.json", Buffer.concat([
    Buffer.from('{"dependencies":{"lib'), Buffer.from([0xff]), Buffer.from('":"*"}}'),
  ]));
  assert.equal(cli(workspace, 2, "plan", "--since", "HEAD"), "");
  rmSync(join(cwd, "app/package.json"));
  assert.equal(git("status", "--porcelain").length, 0);
  console.log("Installed plugin passed discovery, routing, source tracing, verification, reuse and failure controls.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
