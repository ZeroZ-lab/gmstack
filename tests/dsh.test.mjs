import "./git-env.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  apply,
  createSkillProvider,
  dshText,
  inject,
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

// This file runs in its own test process. Use the default routing policy
// independently of the developer's local switches and user playbooks.
const configHome = mkdtempSync(join(tmpdir(), "gmstack-dsh-config-"));
test.after(() => rmSync(configHome, { recursive: true, force: true }));
delete process.env.GMSTACK_ROUTING;
process.env.XDG_CONFIG_HOME = configHome;

function project(t) {
  const directory = mkdtempSync(join(tmpdir(), "gmstack-dsh-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, "package.json"), "{}\n");
  return directory;
}

function effectScope() {
  const live = new Set();
  return {
    effect(execute) {
      const cleanup = execute();
      let active = true;
      const release = () => {
        if (!active) return;
        active = false;
        live.delete(release);
        return cleanup?.();
      };
      live.add(release);
      return release;
    },
    dispose() {
      for (const release of [...live]) release();
    },
  };
}

function routedAgent(directory) {
  const effects = effectScope();
  let section;
  let disposed = 0;
  const agent = {
    session: { header: { cwd: directory } },
    ctx: {
      effect: effects.effect,
      systemPrompt: {
        section: (value) => {
          section = value;
          return effects.effect(() => () => {
            disposed += 1;
          });
        },
      },
    },
  };
  return {
    agent,
    effects,
    section: () => section,
    disposed: () => disposed,
  };
}

function hostWithEffects() {
  const pluginEffects = effectScope();
  let provider;
  let created;
  const ctx = {
    skills: { registerProvider: (factory) => { provider = factory(); } },
    on: (event, handler) => { if (event === "agent/created") created = handler; },
    get: () => undefined,
    logger: { warn: () => {} },
    effect: pluginEffects.effect,
  };
  apply(ctx);
  assert.ok(provider);
  return { ctx, pluginEffects, created };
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
  assert.match(text, /review .*`gm` first even if `review` was named/);
  assert.match(text, /implementation.*`gm` first.*`plan` was named/);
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

test("routingContext honours the user switch in an isolated config directory", async t => {
  const directory = project(t);
  const config = join(directory, "config");
  const env = { ...process.env, XDG_CONFIG_HOME: config };
  mkdirSync(join(config, "gmstack"), { recursive: true });
  writeFileSync(join(config, "gmstack", "routing"), "  OfF\n");
  assert.equal(await routingContext(directory, { env }), "");
  assert.match(await routingContext(directory), /^<gmstack-routing>/);
});

test("routingContext leaves project descriptions and checklist labels intact", async t => {
  const directory = project(t);
  writeFileSync(join(directory, "CHECKLIST.md"), "# Tasks\n");
  mkdirSync(join(directory, ".gmstack/playbooks"), { recursive: true });
  const description = "edit gmstack:flags and the example `gmstack:gm`";
  writeFileSync(join(directory, ".gmstack/playbooks/notes.md"),
    "---\nextends:\nwhen: " + description + "\n---\n1. Read notes.\n");
  const text = await routingContext(directory);
  assert.match(text, /invoke `gm`/);
  assert.match(text, /managed by gmstack: CHECKLIST/);
  assert.ok(text.includes(description));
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

test("the Host plugin registers routing as a scoped system prompt section at agent/created", async (t) => {
  const directory = project(t);
  assert.ok(inject.includes("systemPrompt"));
  const host = hostWithEffects();
  const routed = routedAgent(directory);
  await host.created({ agent: routed.agent, source: "startup" });

  const section = routed.section();
  assert.equal(section.name, "gmstack:routing");
  assert.equal(section.order, 3200);
  assert.equal(section.interpolate, false);
  assert.match(section.text, /^<gmstack-routing>/);
  assert.match(section.text, /invoke `gm`/);
  assert.ok(!section.text.includes("gmstack:"));

  host.pluginEffects.dispose();
  assert.equal(routed.disposed(), 1, "plugin unload disposes a live agent's section");
  routed.effects.dispose();
  assert.equal(routed.disposed(), 1, "agent teardown does not dispose the section twice");
});

test("agent teardown disposes its routing section without plugin teardown", async (t) => {
  const host = hostWithEffects();
  const routed = routedAgent(project(t));
  await host.created({ agent: routed.agent, source: "startup" });
  assert.ok(routed.section());

  routed.effects.dispose();
  assert.equal(routed.disposed(), 1);
  host.pluginEffects.dispose();
  assert.equal(routed.disposed(), 1);
});

test("plugin unload while the routing hook is pending does not register a section", async (t) => {
  const host = hostWithEffects();
  const routed = routedAgent(project(t));
  const pending = host.created({ agent: routed.agent, source: "startup" });

  host.pluginEffects.dispose();
  await pending;

  assert.equal(routed.section(), undefined);
  assert.equal(routed.disposed(), 0);
});

test("routing lists only the effective standalone while retaining both extensions", async t => {
  const dir = project(t);
  const config = join(dir, "config");
  for (const [folder, label] of [["config/gmstack", "user"], [".gm", "legacy"], [".gmstack", "project"]]) {
    const dest = join(dir, folder, "playbooks");
    mkdirSync(dest, { recursive: true });
    for (const [name, base] of [["notes", ""], ["flags", "feature"]]) {
      writeFileSync(join(dest, name + ".md"),
        "---\nextends: " + base + "\nwhen: " + label + " " + name + "\n---\n1. Do work.\n");
    }
  }
  const text = await routingContext(dir, { env: { ...process.env, XDG_CONFIG_HOME: config } });
  assert.doesNotMatch(text, /user notes|legacy notes|legacy flags/);
  assert.match(text, /project notes/);
  assert.match(text, /user flags[\s\S]*project flags/);
});
