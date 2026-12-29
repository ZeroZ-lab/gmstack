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
  for (const flag of ["-s", "-t", "--files0", "--callers-only", "--depth", "--limit"]) {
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
