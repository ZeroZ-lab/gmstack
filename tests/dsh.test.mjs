import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  apply,
  createRoutingMessage,
  createSkillProvider,
  dshText,
  listSkills,
  parseSkillFile,
  routingContext,
} from "../dsh/index.js";

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const skillNames = [
  "checklist",
  "deslop",
  "gm",
  "init",
  "plan",
  "review",
  "tdd",
  "unslop",
  "verify",
];

function project(t) {
  const directory = mkdtempSync(join(tmpdir(), "gmstack-dsh-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, "package.json"), "{}\n");
  return directory;
}

test("package.json is a DSH bundle and keeps its Claude Code plugin manifest", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(pkg.name, "dsh-gmstack");
  assert.notEqual(pkg.private, true);
  assert.ok(pkg.dsh.bundle.patch);
  assert.ok(existsSync(join(root, pkg.dsh.bundle.patch)));
  assert.equal(pkg.exports["."], "./dsh/index.js");
  assert.ok(existsSync(join(root, ".claude-plugin", "plugin.json")));
  assert.match(pkg.engines.dsh, /^\^0\.3\.0-rc\.4$/);
  const patch = readFileSync(join(root, pkg.dsh.bundle.patch), "utf8");
  assert.match(patch, /name:\s*dsh-gmstack\b/);
  for (const locale of ["en", "zh"]) {
    const metadata = JSON.parse(readFileSync(join(root, "locale", `${locale}.json`), "utf8"));
    assert.equal(metadata.meta.title, "gmstack");
    assert.ok(metadata.meta.description.length > 20);
  }
});

test("parseSkillFile reads gmstack frontmatter and strips it from the body", () => {
  const parsed = parseSkillFile(
    '---\nname: gm\ndescription: "Plan a change: carefully"\nwhenToUse: design work\n---\n\n# gm\n\nBody\n',
  );
  assert.deepEqual(
    { name: parsed.name, description: parsed.description, whenToUse: parsed.whenToUse },
    { name: "gm", description: "Plan a change: carefully", whenToUse: "design work" },
  );
  assert.equal(parsed.content, "# gm\n\nBody");
  assert.equal(parseSkillFile("no frontmatter"), undefined);
  assert.equal(parseSkillFile("---\nname: gm\n---\nbody"), undefined);
});

test("the DSH skill provider lists all nine gmstack skills with resolved resources", async () => {
  const candidates = await listSkills();
  assert.deepEqual(candidates.map((candidate) => candidate.name), skillNames);
  for (const candidate of candidates) {
    assert.ok(candidate.description);
    assert.equal(candidate.provider, "gmstack");
    assert.equal(candidate.source, "bundled");
    assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true });
    assert.ok(existsSync(candidate.path));
    assert.ok(existsSync(join(candidate.resourceBase.path, "SKILL.md")));
  }

  const provider = createSkillProvider();
  const listed = await provider.list({});
  assert.equal(listed.complete, true);
  assert.deepEqual(listed.candidates.map((candidate) => candidate.name), skillNames);

  for (const candidate of listed.candidates) {
    const loaded = await provider.get(candidate, {});
    assert.equal(loaded.name, candidate.name);
    assert.ok(loaded.content.length > 0);
    assert.ok(!loaded.content.includes("gmstack:"), `${candidate.name} keeps a Claude skill prefix`);
  }
});

test("dshText removes only the Claude Code skill namespace", () => {
  assert.equal(dshText("Invoke `gmstack:gm` then `gmstack:plan`."), "Invoke `gm` then `plan`.");
  assert.equal(dshText("gmstack is a repository name"), "gmstack is a repository name");
});

test("routingContext returns the hook guidance without Claude skill prefixes", async (t) => {
  const directory = project(t);
  const text = await routingContext(directory);
  assert.match(text, /^<gmstack-routing>/);
  assert.match(text, /invoke `plan`/);
  assert.match(text, /invoke `gm`/);
  assert.ok(!text.includes("gmstack:"));
  assert.equal(dshText(text), text);
});

test("routingContext honours the same off switches as the Claude Code hook", async (t) => {
  const directory = project(t);
  const env = { ...process.env, GMSTACK_ROUTING: "off" };
  assert.equal(await routingContext(directory, { env }), "");

  mkdirSync(join(directory, ".gmstack"));
  writeFileSync(join(directory, ".gmstack", "routing"), "off\n");
  assert.equal(await routingContext(directory), "");

  const empty = mkdtempSync(join(tmpdir(), "gmstack-dsh-empty-"));
  t.after(() => rmSync(empty, { recursive: true, force: true }));
  assert.equal(await routingContext(empty), "");
});

test("routingContext lists project playbooks like the hook", async (t) => {
  const directory = project(t);
  mkdirSync(join(directory, ".gmstack", "playbooks"), { recursive: true });
  writeFileSync(
    join(directory, ".gmstack", "playbooks", "flags.md"),
    "---\nextends: feature\nwhen: a command line flag changes\n---\n\n- After \"something\": do it\n",
  );
  const text = await routingContext(directory);
  assert.match(text, /flags \(extends feature\): a command line flag changes/);
});

test("the Host plugin registers a provider and injects routing at agent/created", async (t) => {
  const directory = project(t);
  let provider;
  let created;
  const ctx = {
    skills: { registerProvider: (factory) => { provider = factory(); } },
    on: (event, handler) => { if (event === "agent/created") created = handler; },
    get: () => undefined,
    logger: { warn: () => {} },
  };
  apply(ctx);
  assert.ok(provider);

  const injected = [];
  const agent = {
    session: { header: { cwd: directory } },
    inject: (message) => injected.push(message),
  };
  await created({ agent, source: "startup" });

  assert.equal(injected.length, 1);
  const [message] = injected;
  assert.equal(message.role, "user");
  assert.deepEqual(message.source, { kind: "gmstack-routing", form: "instructions" });
  assert.equal(message.content[0].type, "text");
  assert.match(message.content[0].text, /<gmstack-routing>/);
  assert.ok(!message.content[0].text.includes("gmstack:"));

  const other = createRoutingMessage("x");
  assert.notEqual(other.id, message.id);
  assert.equal(other.content[0].text, "x");
});
