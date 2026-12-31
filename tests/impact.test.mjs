import "./git-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../skills/gm/scripts/impact.mjs", import.meta.url));

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "gm-impact-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "core.fsmonitor=false", ...args], { cwd: root, encoding: "utf8" });
  git("init", "-q");
  const put = (p, s) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), s);
  };
  for (const [name, content] of Object.entries(files)) put(name, content);
  git("add", ".");
  function run(...args) {
    return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
  }
  return { root, put, git, run };
}

test("shared output policy reaches both release and evaluation callers", t => {
  const { run, git } = project(t, {
    "gm/local.mjs": "export const skip = () => false;",
    "gm/candidate.mjs": 'import { skip as omit } from "./local.mjs";',
    "cli/gate.mjs": 'import {skip} from "../gm/local.mjs";',
    "scripts/delivery.mjs": 'import {\n  id\n} from "../gm/candidate.mjs";',
    "scripts/run.mjs": 'export { check } from "./delivery.mjs";',
    "ignore.js": 'import irrelevant from "gm/local.mjs";',
  });
  const before = git("status", "--porcelain");
  const r = run("gm/local.mjs");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /cli\/gate\.mjs:1/);
  assert.match(r.stdout, /scripts\/delivery\.mjs:\d+.*gm\/candidate\.mjs/);
  assert.match(r.stdout, /scripts\/run\.mjs:1.*scripts\/delivery\.mjs/);
  assert.doesNotMatch(r.stdout, /ignore\.js/);
  assert.equal(git("status", "--porcelain"), before);
});

test("Python src layout follows package re-exports, parent imports, and literal loaders without importing code", t => {
  const { run } = project(t, {
    "src/store/core.py": "raise RuntimeError('do not execute')",
    "src/store/__init__.py": "from .core import Record as Record",
    "src/store/api/rest.py": "from .. import core as values",
    "jobs/runner.py": "from store import Record as Entry",
    "worker.py": "import os, store.core as records",
    "tests/test_api.py": "view = importlib.import_module('store.api.rest')",
    "other/store/core.py": "",
    "neg.py": "# from store.core import Record\nimport store_core",
  });
  const r = run("src/store/core.py");
  assert.equal(r.status, 0, r.stderr);
  for (const file of ["src/store/__init__.py", "src/store/api/rest.py", "jobs/runner.py", "worker.py", "tests/test_api.py"]) {
    assert.ok(r.stdout.includes(file + ":1"), file);
  }
  assert.doesNotMatch(r.stdout, /other\/|neg\.py|RuntimeError/);
});

test("TypeScript follows declaration files, index entries and extension substitutions", t => {
  const { run } = project(t, {
    "lib.d.ts": "export type V = number;",
    "esm.d.mts": "export type E = string;",
    "common.d.cts": "export type C = boolean;",
    "dir/index.d.ts": "export type D = string;",
    "main.ts": [
      'import type { V } from "./lib.js";', 'export type { E } from "./esm.mjs";',
      'type T = import("./common.cjs").C;', 'import type { D } from "./dir";',
    ].join("\n"),
    "public.d.ts": 'export type { V } from "./lib";',
    "tests/client.tsx": 'import type { V } from "../public";',
    "other.ts": 'import "./library";',
  });
  const inputs = run("--json", "main.ts");
  assert.equal(inputs.status, 0, inputs.stderr);
  assert.deepEqual(JSON.parse(inputs.stdout).candidates.map(x => [x.kind, x.file, x.via.line]), [
    ["input", "common.d.cts", 3], ["input", "dir/index.d.ts", 4], ["input", "esm.d.mts", 2], ["input", "lib.d.ts", 1],
  ]);
  const callers = run("--callers-only", "lib.d.ts");
  assert.equal(callers.status, 0, callers.stderr);
  assert.match(callers.stdout, /1  main\.ts:1 <- lib\.d\.ts/);
  assert.match(callers.stdout, /1  public\.d\.ts:1 <- lib\.d\.ts/);
  assert.match(callers.stdout, /2  tests\/client\.tsx:1 <- public\.d\.ts/);
  assert.doesNotMatch(callers.stdout, /other\.ts/);
});

test("TypeScript resolves directory shorthand and declarations for asset types", t => {
  const { run } = project(t, {
    "pkg/index.d.ts": "", "pkg/styles.d.css.ts": "", "pkg/styles.css.ts": "",
    "pkg/item.ts": 'import "."; import "./styles.css";',
    "pkg/sub/item.ts": 'import "..";',
  });
  const result = run("--json", "pkg/item.ts");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).candidates.map(row => row.file), ["pkg/index.d.ts", "pkg/styles.d.css.ts"]);
  assert.match(run("pkg/index.d.ts").stdout, /1  pkg\/sub\/item\.ts:1/);
});

test("TypeScript prefers matching source, then declarations, then runtime files", t => {
  const { run } = project(t, {
    "src.ts": 'import type {} from "./a.js"; import type {} from "./b.js"; import "./c"; import "./d.jsx";',
    "plain.js": 'require("./a.js")',
    "a.ts": "", "a.tsx": "", "a.d.ts": "", "a.js": "",
    "b.d.ts": "", "b.js": "", "c.js": "", "c/index.d.ts": "",
    "d.tsx": "", "d.ts": "", "d.d.ts": "", "d.jsx": "",
  });
  const inputs = start => JSON.parse(run("--json", start).stdout).candidates.map(x => x.file);
  assert.deepEqual(inputs("src.ts"), ["a.ts", "b.d.ts", "c.js", "d.tsx"]);
  assert.deepEqual(inputs("plain.js"), ["a.js"]);
});

test("TypeScript paths use exact keys, the longest matching prefix and ordered fallback targets", t => {
  const { run } = project(t, {
    "tsconfig.json": `{
      // Trailing commas and comment-like text inside strings are legal in JSONC.
      "compilerOptions": { "baseUrl": "src", "paths": {
        "@/*": ["general/*"], "@/ui/*": ["missing/*", /* fallback */ "ui/*", "general/ui/*"],
        "@/ui/button": ["exact"], "#*.css": ["styles/*"], "@dotted": ["types/pkg.name"],
      }, "sourceRoot": "https://example.test/a/*b*/,}", },
    }`,
    "src/main.ts": [
      'import "@/ui/button";', 'export * from "@/ui/card.js";',
      'import("#main.css");', 'import type {} from "@dotted";',
      'import "plain";', 'require("./sibling");',
    ].join("\n"),
    "src/general/ui/button.ts": "", "src/general/ui/card.ts": "", "src/ui/button.ts": "",
    "src/exact.ts": "", "src/ui/card.d.ts": "", "src/styles/main.ts": "",
    "src/types/pkg.name.d.ts": "", "src/plain.ts": "", "src/sibling.ts": "",
  });
  const result = run("--json", "src/main.ts");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).candidates.map(row => [row.file, row.via.line]), [
    ["src/exact.ts", 1], ["src/plain.ts", 5], ["src/sibling.ts", 6],
    ["src/styles/main.ts", 3], ["src/types/pkg.name.d.ts", 4], ["src/ui/card.d.ts", 2],
  ]);
  assert.match(run("src/ui/card.d.ts").stdout, /1  src\/main\.ts:2/);
});

test("TypeScript uses the nearest config and resolves inherited paths at their declaration", t => {
  const { run } = project(t, {
    "tsconfig.json": '{"compilerOptions":{"paths":{"@lib/*":["./root/*"]}}}',
    "base/settings.json": '{"compilerOptions":{"paths":{"@lib/*":["../common/*"]}}}',
    "app/tsconfig.json": '{"extends":["../tsconfig.json","../base/settings"]}',
    "app/src/consumer.mts": 'import type {} from "@lib/mod.mjs";',
    "app/sub/tsconfig.json": '{"extends":"../tsconfig","compilerOptions":{"paths":{"@lib/*":["./local/*"]}}}',
    "app/sub/client.ts": 'import "@lib/mod.mjs";',
    "app/sub/local/mod.mts": "", "common/mod.d.mts": "", "root/mod.mts": "",
    "root.ts": 'import "@lib/mod.mjs";',
    "plain/tsconfig.json": "{}", "plain/ignore.ts": 'import "@lib/mod.mjs";',
  });
  const clients = start => JSON.parse(run("--json", start).stdout).candidates.map(x => x.file);
  assert.deepEqual(clients("common/mod.d.mts"), ["app/src/consumer.mts"]);
  assert.deepEqual(clients("app/sub/local/mod.mts"), ["app/sub/client.ts"]);
  assert.deepEqual(clients("root/mod.mts"), ["root.ts"]);
});

test("TypeScript aliases use only inventoried metadata and never execute project files", t => {
  const { root, run, put } = project(t, {
    "main.ts": 'import("@pkg/lib");',
    "lib.ts": "throw Error('no execution')",
    "tsconfig.json": '{"extends":"./base.json"}',
    "base.json": '{"compilerOptions":{"paths":{"@pkg/*":["./*"]}}}',
    "tsconfig.js": "throw Error('do not load')",
  });
  const archive = (...extra) => {
    const r = spawnSync(process.execPath, [script, "--json", "--files0", "lib.ts"], {
      cwd: root, encoding: "utf8", input: ["main.ts", "lib.ts", ...extra, ""].join("\0"),
    });
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(archive().candidates, []);
  const partial = archive("tsconfig.json");
  assert.equal(partial.complete, false);
  assert.deepEqual(partial.candidates, []);
  assert.deepEqual(archive("tsconfig.json", "base.json").candidates.map(x => x.file), ["main.ts"]);
  put(".git/info/exclude", "outside.ts\n");
  put("outside.ts", 'import "@pkg/lib"');
  const result = run("--json", "lib.ts");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).candidates.map(x => x.file), ["main.ts"]);
});

test("TypeScript malformed, cyclic and linked settings report incomplete hints without leaking contents", t => {
  const { root, put, run } = project(t, {
    "main.ts": 'import "@lib"; import "./safe";',
    "second.ts": 'import "@lib";',
    "safe.ts": "", "lib.ts": "", "tsconfig.json": "{}",
    "base.json": '{"extends":"./tsconfig.json"}',
  });
  const check = () => {
    const result = run("--json", "safe.ts");
    assert.equal(result.status, 1, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(data.complete, false);
    assert.ok(data.skippedPaths.includes("tsconfig.json"));
    assert.equal(data.skippedPaths.filter(p => p === "tsconfig.json").length, 1);
    assert.deepEqual(data.candidates.map(x => x.file), ["main.ts"]);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE/);
  };
  for (const data of [
    "{ /* PRIVATE", Buffer.from([0xff]), " ".repeat(2 * 1024 * 1024 + 1),
    '{"extends":"./base.json"}', '{"extends":"../PRIVATE.json"}', '{"extends":"PRIVATE/package"}', '{"extends":"./PRIVATE"}',
    '{"compilerOptions":{"paths":{"@lib":"./PRIVATE"}}}',
    '{"compilerOptions":{"paths":{"@lib":["../PRIVATE"]}}}',
  ]) {
    put("tsconfig.json", data);
    check();
  }
  rmSync(join(root, "tsconfig.json"));
  symlinkSync("base.json", join(root, "tsconfig.json"));
  check();
});

test("TypeScript caches misses, bounds distinct alias searches and keeps relative imports", t => {
  const paths = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => ["pkg" + i + "/*", ["./lib/*"]]));
  const { put, run } = project(t, {
    "tsconfig.json": JSON.stringify({ compilerOptions: { paths } }),
    "safe.ts": "", "main.ts": 'import "external";\n'.repeat(1100) + 'import "./safe";',
  });
  assert.equal(run("--json", "safe.ts").status, 0);
  put("main.ts", Array.from({ length: 1100 }, (_, i) => 'import "external' + i + '";\n').join("") + 'import "./safe";');
  const limited = run("--json", "safe.ts");
  assert.equal(limited.status, 1, limited.stderr);
  const data = JSON.parse(limited.stdout);
  assert.deepEqual(data.skippedPaths, ["tsconfig.json"]);
  assert.deepEqual(data.candidates.map(x => [x.file, x.line]), [["main.ts", 1101]]);
});

test("TypeScript path lookup handles inherited baseUrl and substitutions with literal dollar signs", t => {
  const { run } = project(t, {
    "base/options.json": '{"compilerOptions":{"baseUrl":"../src","paths":{"@/*":["*"]}}}',
    "app/tsconfig.json": '{"extends":"../base/options"}',
    "app/consumer.cts": 'import "@/symbols/$&.cjs"; import "@/entry.js?raw";',
    "src/symbols/$&.d.cts": "", "src/entry.ts": "",
    "app/nested/tsconfig.json": '{"extends":"../tsconfig.json","compilerOptions":{"baseUrl":"./here"}}',
    "app/nested/main.ts": 'import "@/entry.js";', "app/nested/here/entry.ts": "",
  });
  const result = run("--json", "app/consumer.cts");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).candidates.map(row => row.file), ["src/entry.ts", "src/symbols/$&.d.cts"]);
  assert.match(run("app/nested/here/entry.ts").stdout, /1  app\/nested\/main\.ts:1/);
});

test("cycles terminate and limits declare incomplete output", t => {
  const { run, put } = project(t, {
    "api/index.ts": 'export * from "../main.js";',
    "main.ts": 'import { get } from "./api";',
    "tools/test.cjs": "require('../api');",
  });
  put("extra.ts", "void import('./api/index.js');");
  const r = run("main.ts");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.match(/api\/index\.ts:1/g)?.length, 1);
  assert.match(r.stdout, /tools\/test\.cjs:1/);
  assert.match(r.stdout, /extra\.ts:1/);
  for (const arg of ["--depth", "--limit"]) {
    const partial = run(arg, "1", "main.ts");
    assert.equal(partial.status, 1);
    assert.match(partial.stderr, /omitted/i);
  }
});

test("unsupported roots, traversal, links and replaced directories cannot leak content", t => {
  const { run, root } = project(t, { "dir/source.py": "pass", "normal.py": "pass" });
  const outside = mkdtempSync(join(tmpdir(), "unrelated-"));
  t.after(() => rmSync(outside, {recursive:true, force:true}));
  writeFileSync(join(outside, "source.py"), "import normal\n# private-sample");
  rmSync(join(root, "dir"), {recursive:true});
  symlinkSync(outside, join(root, "dir"));
  symlinkSync(join(outside, "source.py"), join(root, "linked.py"));
  for (const args of [[], ["../normal.py"], ["/tmp/normal.py"], ["--depth", "NaN", "normal.py"],
                      ["missing.py"], ["dir/source.py"], ["linked.py"]]) {
    const result = run(...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
  }
  const r = run("normal.py");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /skipped/i);
  assert.doesNotMatch(r.stdout + r.stderr, /private-sample|source\.py:1|linked\.py:1/);
});

test("prioritize exact contract names and distinguish unconnected consumers from importers", t => {
  const { run } = project(t, {
    "service.py": "def open_feed(): pass",
    "a.py": "from service import other\nrenew_feed = 'open_feeds'",
    "b.py": "import service\n# comment\nrows = service.open_feed()",
    "wrapper.py": "def adapt(response):\n    yield from response.streaming_content",
    "tests/test_reader.py": "import service\nservice.open_feed()",
  });
  const r = run("-s", "open_feed,streaming_content", "--limit", "2", "service.py");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /b\.py:1 <- service\.py.*open_feed:3/);
  assert.match(r.stdout, /text  wrapper\.py:2.*streaming_content/);
  assert.doesNotMatch(r.stdout, /a\.py|test_reader\.py|yield from/);
  assert.match(r.stderr, /2 omitted/);
  assert.equal(run("-s", "a.*", "service.py").status, 2);
});

test("files0 scans only the supplied inventory and rejects non-relative, ambiguous or incomplete input", t => {
  const { root } = project(t, {
    "a.mjs": "export const done = true",
    "other.mjs": "import './a.mjs'",
    "name with space.js": "const mod = require(\n  './a.mjs'\n);",
  });
  const read = input => spawnSync(process.execPath, [script, "--files0", "a.mjs"], { cwd: root, encoding:"utf8", input });
  const r = read("./a.mjs\0name with space.js\0");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /name with space\.js:2/);
  assert.doesNotMatch(r.stdout, /other\.mjs/);
  for (const bad of ["a.mjs\0/elsewhere.js\0", "a.mjs\0../b.js\0", "a.mjs", "a.mjs\0.git/trap.js\0"]) {
    assert.equal(read(bad).status, 2);
  }
});

test("tracks local output sources only when versioned and separates sibling imports from exported names", t => {
  const { put, run } = project(t, {
    "pkg/__init__.py": "from .core import Record",
    "pkg/core.py": "class Record: pass",
    "pkg/other.py": "def other(): pass",
    "pkg/peer.py": "from . import other",
    "reports/a.py": "from pkg import Record",
    "tools/b.py": "from pkg import (\n  other,\n  Record,\n)",
  });
  put("reports/b.py", "from pkg import Record");
  const r = run("pkg/core.py");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /reports\/a\.py/);
  assert.match(r.stdout, /tools\/b\.py/);
  assert.doesNotMatch(r.stdout, /reports\/b\.py|peer\.py/);
});

test("extract imports across line breaks, keeping comments and lookalikes out", t => {
  const { run } = project(t, {
    "api.ts": "export function start() {}",
    "public.ts": "export { start } from\n  './api.js'",
    "features/demo.ts": "import(\n'../api.js'\n)",
    "doc.ts": "const data = 1; // import './api.js'\n// require('./api.js')",
    "fake.ts": "const from = './api.js'; void from",
  });
  const r = run("api.ts");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /public\.ts:2/);
  assert.match(r.stdout, /features\/demo\.ts:2/);
  assert.doesNotMatch(r.stdout, /doc\.ts|fake\.ts/);
});

test("a public testing client consuming the field outranks unrelated imports", t => {
  const { run } = project(t, {
    "lib/http.py": "class Response: pass",
    "lib/admin.py": "import lib.http",
    "lib/test/client.py": "def consume(r): return r.stream",
    "tests/unit/api.py": "from lib.http import Response\nassert r.stream",
  });
  const r = run("-s", "stream", "--limit", "1", "lib/http.py");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /lib\/test\/client\.py:1/);
  assert.doesNotMatch(r.stdout, /admin\.py|api\.py/);
});

test("find the actual extension usage after the import, and cap line hints per symbol", t => {
  const { run } = project(t, {
    "core.py": "def records(): pass",
    "tests/test_extension.py": "from core import records\n\nfor r in records(): break\n" + "records()\n".repeat(20),
  });
  const r = run("-s", "records", "core.py");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /records:1,3,4,5,6,7,\.\.\./);
  assert.doesNotMatch(r.stdout, /,8/);
});

test("flag direct inputs and literal operations in modules without shared imports", t => {
  const { run } = project(t, {
    "pkg/adapter.py": "from .codec import read\nfrom .storage import write\nasync for item in read(): write(item)",
    "pkg/codec.py": "from .impl import decoder",
    "pkg/storage.py": "pass",
    "pkg/impl.py": "pass",
    "plugin/consumer.py": "async for row in records: print(row)",
    "different.py": "for row in records: print(row)",
    "site.py": "from pkg.adapter import write",
    "shared.py": "for field in node.items(): consume(field)",
  });
  const r = run("-t", "async for", "-t", ".items()", "pkg/adapter.py");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /input  pkg\/codec\.py  via pkg\/adapter\.py:1/);
  assert.match(r.stdout, /input  pkg\/storage\.py  via pkg\/adapter\.py:2/);
  assert.match(r.stdout, /1  site\.py:1 <- pkg\/adapter\.py/);
  assert.match(r.stdout, /text  plugin\/consumer\.py:1/);
  assert.match(r.stdout, /text  shared\.py:1/);
  assert.doesNotMatch(r.stdout, /impl\.py|different\.py|print\(row\)/);
  for (const text of ["", "\n", "  ", "\x1b[2J", "a".repeat(129)]) {
    assert.equal(run("-t", text, "pkg/adapter.py").status, 2);
  }
});

test("input candidates are unique even in cycles and never follow file links", t => {
  const { run, root } = project(t, {
    "public.ts": "export * from './lib';\nimport './link'",
    "lib.ts": "import * as pub from './public'",
  });
  symlinkSync(join(root, "lib.ts"), join(root, "link.ts"));
  const r = run("public.ts");
  assert.equal(r.status, 1);
  assert.equal(r.stdout.match(/lib\.ts/g)?.length, 1);
  assert.doesNotMatch(r.stdout, /link\.ts/);
});

test("callers mode follows consumers without including providers", t => {
  const { run } = project(t, {
    "src/store.ts": "import { db } from './storage'",
    "src/storage.ts": "export const db = 123",
    "src/entry.ts": "import './store'",
  });
  const r = run("--callers-only", "src/store.ts");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /entry\.ts/);
  assert.doesNotMatch(r.stdout, /storage\.ts/);
});

test("files0 accepts chunked input from a slow inventory without racing the writer", async t => {
  const { root } = project(t, { "a.py": "pass", "b.py": "import a" });
  const child = spawn(process.execPath, [script, "--files0", "a.py"], { cwd: root });
  let output = "", errors = "";
  child.stdout.on("data", data => { output += data; });
  child.stderr.on("data", data => { errors += data; });
  const finished = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  child.stdin.write("a.py\0");
  await new Promise(resolve => setTimeout(resolve, 200));
  child.stdin.end("b.py\0");
  assert.equal(await finished, 0, errors);
  assert.match(output, /b\.py:1/);
});

test("help works outside a checkout and describes hint types and incomplete scans", () => {
  const r = spawnSync(process.execPath, [script, "--help"], { cwd: tmpdir(), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  for (const flag of ["-s", "-t", "--json", "--files0", "--callers-only", "--depth", "--limit"]) {
    assert.ok(r.stdout.includes(flag));
  }
  assert.match(r.stdout, /text.*match/i);
  assert.match(r.stdout, /1.*incomplete/i);
});

test("flag searches with no external matches even when direct importers exist", t => {
  const { run } = project(t, {
    "provider.py": "def create(): pass",
    "site.py": "import provider\nprovider.create()",
  });
  const r = run("-s", "create,missing", "-t", "render(", "provider.py");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /site\.py:1/);
  assert.match(r.stderr, /no external.*missing.*render\(/i);
  assert.doesNotMatch(r.stderr, /\bcreate\b/);
});

test("resolve ordinary dotted basenames, barrel re-exports and literal import queries", t => {
  const { run } = project(t, {
    "lib/view.model.ts": "export const view = 1",
    "lib/main.ts": "export { view } from './view.model'",
    "lib/page.ts": "import { view } from './main.js'",
    "preview.ts": "import('./lib/view.model.ts?worker')",
    "other.ts": "import './lib/view.other'",
  });
  const r = run("lib/view.model.ts");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1  lib\/main\.ts:1/);
  assert.match(r.stdout, /2  lib\/page\.ts:1/);
  assert.match(r.stdout, /1  preview\.ts:1/);
  assert.doesNotMatch(r.stdout, /other\.ts/);
});

test("reject drive-qualified and case-variant Git paths in an explicit archive inventory", t => {
  const { root } = project(t, { "index.ts": "export const value = 3" });
  for (const item of ["C:/other/a.ts", "d:sibling.ts", ".Git/hooks/read.py", "app/.GIT/log.js"]) {
    const r = spawnSync(process.execPath, [script, "--files0", "index.ts"], {
      cwd: root, encoding: "utf8", input: "index.ts\0" + item + "\0",
    });
    assert.equal(r.status, 2, item);
    assert.equal(r.stdout, "");
  }
});

test("strip query strings on the import specifier only", t => {
  const { run } = project(t, {
    "parts#1/main.ts": "import { data } from './data.js?raw'",
    "parts#1/data.ts": "export const data = 'v'",
  });
  const r = run("parts#1/data.ts");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /parts#1\/main\.ts:1/);
});

test("dense sources keep exact import and text lines without retaining a line array", t => {
  const { root } = project(t, {
    "core.py": "pass",
    "bridge.py": "\n".repeat(1800000) + "from core import (\n    reader,\n    item,\n)\n",
    "consumer.py": "import bridge\n",
    "entry.js": "export const ok = 1",
    "entry-client.ts": "\r\n".repeat(850000) + "import(\r\n  './entry.js'\r\n)",
  });
  const result = spawnSync(process.execPath, ["--max-old-space-size=32", script, "-s", "item", "core.py", "entry.js"],
    { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr.slice(-200));
  assert.match(result.stdout, /1  bridge\.py:1800001 <- core\.py  item:1800003/);
  assert.match(result.stdout, /2  consumer\.py:1 <- bridge\.py/);
  assert.match(result.stdout, /1  entry-client\.ts:850002 <- entry\.js/);
});

test("Go package imports lead to direct and transitive consumers without assigning calls to one file", t => {
  const { run } = project(t, {
    "go.mod": "module example.test/shop/v2 // local module\n\ngo 1.23\n",
    "store/read.go": "package store\nfunc Load() {}",
    "store/write.go": "package store\nfunc Save() {}",
    "store/store_test.go": "package store\nfunc test() { Load() }\n",
    "service/buy.go": "package service\nimport (\n  s /* old */ \"example.test/shop/v2/store\"\n)\nfunc Buy() { s.Load() }",
    "service/other.go": "package service",
    "cmd/main.go": "package main\nimport \"example.test/shop/v2/service\"\n",
    "tools/tools_test.go": "package tools\nimport _ \"example.test/shop/v2/store\"",
    "cmd/testonly.go": "package main\nimport \"example.test/shop/v2/tools\"",
    "other.go": "package shop\nimport \"example.test/shop/v2/storefront\"",
  });
  const result = run("-s", "Load", "store/read.go", "store/write.go");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1  service\/buy\.go:3 <- store\/  Load:5/);
  assert.match(result.stdout, /2  cmd\/main\.go:2 <- service\//);
  assert.match(result.stdout, /1  tools\/tools_test\.go:2 <- store\//);
  assert.match(result.stdout, /text  store\/store_test\.go:2  Load:2/);
  assert.doesNotMatch(result.stdout, /testonly|other\.go|write\.go/);
  assert.equal(result.stdout.match(/buy\.go:/g).length, 1);
  const inputs = run("service/buy.go");
  assert.equal(inputs.status, 0, inputs.stderr);
  assert.match(inputs.stdout, /input  store\/read\.go  via service\/buy\.go:3/);
  assert.match(inputs.stdout, /input  store\/write\.go  via service\/buy\.go:3/);
  assert.doesNotMatch(inputs.stdout, /store_test/);
  assert.doesNotMatch(run("--callers-only", "service/buy.go").stdout, /input |store\//);
  assert.doesNotMatch(run("store/store_test.go").stdout, /service|cmd|tools/);
  for (const option of ["--depth", "--limit"]) {
    const partial = run(option, "1", "store/read.go");
    assert.equal(partial.status, 1, partial.stderr);
    assert.match(partial.stderr, /omitted/);
  }
});

test("Go import scanning skips comments, raw strings and similarly named external modules", t => {
  const tick = String.fromCharCode(96);
  const { run } = project(t, {
    "go.mod": "\ufeffmodule \"example.org/project\"\r\n",
    "api.go": "package api",
    "a/import.go": [
      "/* package error", 'import "example.org/project" */',
      "package a // import \"example.org/project/a\"",
      "import (", "/* old", '  "example.org/project"', "*/",
      "  . " + tick + "example.org/project" + tick, ")", "",
    ].join("\r\n"),
    "b/import.go": "package b; import /* multi\nline */ _ \"example.org/project\"; var x = 0",
    "c/not.go": [
      "package c", 'import "example.org/project/v3"', "const text = " + tick,
      'import "example.org/project"', tick, '// import "example.org/project"',
    ].join("\n"),
    "d/pkg.go": "package d\nimport \"example.org/project/a\"",
    "e/cgo.go": "package e\n/* hi */\nimport \"C\"\nimport \"example.org/project\"",
    "f/long.go": "//" + "x".repeat(512 * 1024) + "\r\npackage f // comment\r\n\r\n" +
      "/* one\n two */\nimport _ \"example.org/project\"",
  });
  const r = run("api.go");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1  a\/import\.go:8 <- \.\//);
  assert.match(r.stdout, /1  b\/import\.go:2 <- \.\//);
  assert.match(r.stdout, /1  e\/cgo\.go:4 <- \.\//);
  assert.match(r.stdout, /1  f\/long\.go:6 <- \.\//);
  assert.match(r.stdout, /2  d\/pkg\.go:2 <- a\//);
  assert.doesNotMatch(r.stdout, /c\/not/);
});

test("Go respects nested modules, explicit inventories and mixed-language starts", t => {
  const { root, run } = project(t, {
    "go.mod": "module example.org/project\n",
    "api.go": "package api",
    "nested/go.mod": "module example.org/different",
    "nested/backend/db.go": "package db",
    "use/real.go": 'package use\nimport "example.org/different/backend"',
    "use/wrong.go": 'package use\nimport "example.org/project/nested/backend"',
    "main.ts": 'import "./source.js";',
    "source.ts": "export {}",
  });
  const r = run("nested/backend/db.go", "source.ts");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1  use\/real\.go:2 <- nested\/backend\//);
  assert.match(r.stdout, /1  main\.ts:1 <- source\.ts/);
  assert.doesNotMatch(r.stdout, /wrong/);
  const list = (...paths) => spawnSync(process.execPath, [script, "--files0", "nested/backend/db.go"],
    { cwd: root, encoding: "utf8", input: paths.join("\0") + "\0" });
  const missing = list("nested/backend/db.go");
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /go\.mod/);
  const selected = list("nested/go.mod", "nested/backend/db.go", "use/real.go", "go.mod");
  assert.equal(selected.status, 0, selected.stderr);
  assert.match(selected.stdout, /use\/real/);
  const alone = list("nested/go.mod", "nested/backend/db.go");
  assert.equal(alone.status, 0, alone.stderr);
  assert.doesNotMatch(alone.stdout, /use\/real/);
});

test("Go refuses ambiguous or unreadable modules and reports skipped files without leaking them", t => {
  const { root, run, put } = project(t, {
    "main.ts": "export {}",
    "go.mod": "module example.local/main",
    "api.go": "package api",
    "private/config": "module example.local/private",
    "sub/bad.go": 'package sub\nimport "example.local/main"',
  });
  symlinkSync("../private/config", join(root, "sub/go.mod"));
  const bad = run("sub/bad.go");
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /go\.mod/);
  assert.doesNotMatch(bad.stdout + bad.stderr, /example.local\/private/);
  const partial = run("api.go");
  assert.equal(partial.status, 1, partial.stderr);
  assert.match(partial.stderr, /skipped/);
  assert.doesNotMatch(partial.stdout, /sub\/bad/);
  assert.equal(run("main.ts").status, 0, "unrelated Go inputs must not affect other starts");
  rmSync(join(root, "sub/go.mod"));
  put("sub/go.mod", "module example.local/main\n");
  assert.equal(run("api.go").status, 2);
  put("sub/go.mod", "module example.local/ok\n");
  put("sub/bad.go", "package sub\nimport (\n");
  assert.equal(run("api.go").status, 1);
  assert.equal(run("sub/bad.go").status, 2);
  put("sub/bad.go", "package sub\nimport \"example.local/main\"");
  symlinkSync("bad.go", join(root, "sub/linked.go"));
  const linked = run("api.go");
  assert.equal(linked.status, 1, linked.stderr);
  assert.match(linked.stdout, /sub\/bad\.go/);
  assert.doesNotMatch(linked.stdout, /linked/);
});

test("files0 preserves a leading BOM in a path and handles millions of irrelevant entries", t => {
  const { root } = project(t, {
    "go.mod": "module sample.org",
    "target.go": "package target",
    "\ufeffcaller/main.go": 'package caller\nimport "sample.org"',
  });
  const run = input => spawnSync(process.execPath, ["--max-old-space-size=32", script, "--files0", "target.go"],
    { cwd: root, input, encoding: "utf8" });
  const list = "\ufeffcaller/main.go\0go.mod\0target.go\0";
  const first = run(list);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /1  \ufeffcaller\/main\.go:2 <- \.\//);
  const dense = run("path\0".repeat(2000000) + list);
  assert.equal(dense.status, 0, dense.stderr.slice(-200));
  assert.equal(dense.stdout, first.stdout);
  for (const suffix of ["nested//go.mod\0", "go.mod", "x".repeat(16 * 1024 * 1024)]) {
    assert.equal(run(list + suffix).status, 2);
  }
});

test("TypeScript keeps arbitrary JSON base names in a bounded inventory under a small heap", t => {
  const { root } = project(t, {
    "tsconfig.json": '{"extends":"./shared/base"}',
    "shared/base.json": '{"compilerOptions":{"paths":{"@lib":["../lib"]}}}',
    "lib.d.ts": "", "main.ts": 'import "@lib";',
  });
  const names = Array.from({ length: 650000 }, (_, i) => "data/" + i + ".json\0").join("");
  const input = "lib.d.ts\0main.ts\0tsconfig.json\0" + names + "./shared/base.json\0";
  const result = spawnSync(process.execPath, ["--max-old-space-size=32", script, "--files0", "lib.d.ts"],
    { cwd: root, input, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr.slice(-200));
  assert.match(result.stdout, /1  main\.ts:1 <- lib\.d\.ts/);
});

test("large Go packages share one import edge per consumer under a small heap", t => {
  const { root, put } = project(t, { "go.mod": "module example.org/store" });
  const paths = ["go.mod"];
  for (let i = 0; i < 1100; i++) {
    const source = "pkg/" + i + ".go", consumer = "use/" + i + ".go";
    put(source, "package pkg");
    put(consumer, 'package use\nimport "example.org/store/pkg"');
    paths.push(source, consumer);
  }
  const result = spawnSync(process.execPath,
    ["--max-old-space-size=32", script, "--files0", "--limit", "1", "pkg/0.go"],
    { cwd: root, input: paths.join("\0") + "\0", encoding: "utf8" });
  assert.equal(result.status, 1, result.stderr.slice(-200));
  assert.match(result.stdout, /1  use\/\d+\.go:2 <- pkg\//);
  assert.match(result.stderr, /0 skipped sources, 1099 omitted candidates/);
});

test("JSON preserves paths, reasons and typed positions without parsing presentation text", t => {
  const { run } = project(t, {
    "root.ts": 'import "./child  via file.ts";',
    "lib:in.ts": 'import "./root.ts";\nvalue();\nvalue();\nvalue();\nvalue();\nvalue();\nvalue();\nvalue();',
    "consumer.ts": 'import "./lib:in.ts";',
    "child  via file.ts": "export {};",
    "测试.ts": 'const data = "hello 💡";\n',
  });
  const args = ["--json", "-s", "value,missing", "-t", "hello 💡", "-t", 'format("x")', "root.ts"];
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const data = JSON.parse(result.stdout);
  assert.equal(data.version, 1);
  assert.deepEqual(data.roots, ["root.ts"]);
  assert.equal(data.complete, true);
  assert.deepEqual(data.skippedPaths, []);
  assert.deepEqual(data.unmatched, [{ kind: "symbol", value: "missing" }, { kind: "literal", value: 'format("x")' }]);
  assert.deepEqual(data.candidates, [
    { kind: "caller", file: "lib:in.ts", line: 1, target: "root.ts", distance: 1,
      matches: [{ kind: "symbol", value: "value", lines: [2, 3, 4, 5, 6, 7], truncated: true }] },
    { kind: "text", file: "测试.ts", line: 1,
      matches: [{ kind: "literal", value: "hello 💡", lines: [1], truncated: false }] },
    { kind: "input", file: "child  via file.ts", via: { file: "root.ts", line: 1 }, matches: [] },
    { kind: "caller", file: "consumer.ts", line: 1, target: "lib:in.ts", distance: 2, matches: [] },
  ]);
  const partial = run("--callers-only", "--depth", "1", ...args);
  assert.equal(partial.status, 1, partial.stderr);
  const trimmed = JSON.parse(partial.stdout);
  assert.equal(trimmed.complete, false);
  assert.equal(trimmed.omitted, 1);
  assert.deepEqual(trimmed.candidates, data.candidates.slice(0, 2));
});

test("JSON reports bounded skipped paths and Go package targets without file contents", t => {
  const { run, root, put } = project(t, {
    "go.mod": "module example.org/app",
    "main.go": "package lib\n",
    "consumer/main.go": 'package main\nimport "example.org/app"\n',
    "more/main.go": 'package more\nimport "example.org/app"\n',
    "secret": 'package private\n// Never copy this line',
  });
  for (let i = 0; i < 24; i++) symlinkSync("secret", join(root, "link" + i + ".go"));
  put("bad/go.mod", "not a module");
  const r = run("--json", "--limit", "1", "main.go");
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, "");
  const data = JSON.parse(r.stdout);
  assert.equal(data.skipped, 25);
  assert.equal(data.skippedPaths.length, 10);
  assert.ok(data.skippedPaths.includes("bad/go.mod"));
  assert.equal(data.complete, false);
  assert.equal(data.omitted, 1);
  assert.equal(data.candidates.length, 1);
  assert.equal(data.candidates[0].target, "./");
  assert.doesNotMatch(r.stdout, /secret|Never copy|package main|example\.org/);
  const invalid = run("--json", "link3.go");
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, "");
});
