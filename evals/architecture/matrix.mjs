#!/usr/bin/env node
// Controlled imports complement the real repositories. No project-specific dependency is installed here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { catalog } from "../../skills/init/scripts/library.mjs";
import { blueprint } from "../../skills/init/scripts/project.mjs";

// Independent expectations. A swapped template role must fail even when all tools agree.
const forbid = {
  "domain-isolation": ["domain", "adapters"],
  "domain-events": ["events", "handlers"],
  repository: ["repositoryPort", "repositoryImpl"],
  layers: ["domain", "application"],
  "delivery-boundary": ["application", "delivery"],
  "ports-adapters": ["outboundPorts", "adapters"],
  cqrs: ["queries", "commands"],
  "plugin-boundary": ["pluginHost", "plugins"],
  "public-entry": ["core", "publicEntry"],
};
const facade = {
  "bounded-context": ["contextApi", "contextInternal"],
  "aggregate-root": ["aggregateRoot", "aggregateParts"],
  "anti-corruption": ["translator", "externalModel"],
  facade: ["facade", "subsystem"],
  adapter: ["adapter", "adaptee"],
};
const graph = { ...forbid, ...facade };
const templates = catalog().rules.filter(r => r.type !== "check").map(r => r.id);
assert.deepEqual(Object.keys(graph).sort(), templates.sort());

function write(root, name, content) {
  const path = join(root, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function exercise(stack, root) {
  const js = ["javascript", "typescript"].includes(stack);
  const source = js ? "src" : stack === "python" ? "pkg" : ".";
  const ext = stack === "typescript" ? ".ts" : ".js";
  const path = name => js ? name + ext : name;
  const groups = Object.values(graph).map(([from, to], i) => ({
    name: "m" + i, modules: { [from]: path("a" + i), [to]: path("b" + i) },
  }));
  const plan = blueprint({ tier: "S", kind: "custom", stack, source, architecture: groups });
  const expected = Object.keys(graph).map((id, i) => "m" + i + "-" + id).sort();
  assert.deepEqual(plan.rules.map(rule => rule.id).sort(), expected);
  for (const [file, data] of Object.entries(plan.files)) write(root, file, data);
  if (stack === "typescript") write(root, "tsconfig.json", '{"compilerOptions":{"module":"NodeNext"}}');
  if (stack === "go") write(root, "go.mod", "module example.org/probe\n\ngo 1.20\n");
  if (stack === "python") write(root, "pkg/__init__.py", "");
  function unit(name, target) {
    if (js) write(root, "src/" + path(name), target ? "import './" + target + ".js';\n" : "export {};\n");
    if (stack === "python") write(root, "pkg/" + name + ".py", target ? "import pkg." + target + "\n" : "");
    if (stack === "go") write(root, name + "/file.go", "package " + name + "\n" +
      (target ? '\nimport _ "example.org/probe/' + target + '"\n' : ""));
  }
  for (const stage of ["legal", "direct", "indirect", "restored"]) {
    const clean = stage === "legal" || stage === "restored";
    Object.keys(graph).forEach((id, i) => {
      const a = "a" + i, b = "b" + i, via = "via" + i;
      const blocked = stage === "direct" ? b : via;
      unit(via, stage === "indirect" ? b : undefined);
      if (Object.hasOwn(facade, id)) {
        // Outside caller may import the facade, and the facade may import the subsystem.
        unit(a, b);
        unit(b);
        unit("caller" + i, clean ? a : blocked);
      } else {
        unit(a, clean ? undefined : blocked);
        unit(b, clean ? a : undefined);
      }
    });
    const r = spawnSync("sh", ["scripts/architecture.sh"], { cwd: root, encoding: "utf8", timeout: 90000 });
    if (r.error) throw r.error;
    const log = r.stdout + r.stderr;
    assert.equal(r.status, clean ? 0 : 1, log);
    assert.doesNotMatch(log, /Incomplete Go graph|resolve-imports|Missing module/);
    const hits = log.split("\n").filter(line => /^m\d+-/.test(line) && / -> | BROKEN$/.test(line)).map(line => line.split(" ")[0]);
    assert.deepEqual(hits.sort(), clean ? [] : expected, log);
    if (stack === "python") assert.equal(log.match(/ KEPT$/gm)?.length ?? 0, clean ? expected.length : 0);
    else if (clean) assert.match(log, /Architecture: [1-9]\d* (modules|packages),/);
    console.log(stack, stage, hits.length, "rejections");
  }
}

for (const stack of ["javascript", "typescript", "python", "go"]) {
  const root = mkdtempSync(join(tmpdir(), "gmstack-matrix-"));
  try {
    exercise(stack, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
