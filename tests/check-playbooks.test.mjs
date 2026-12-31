import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, cpSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { check, resolvePlaybook, loadBundled } from "../skills/gm/scripts/check-playbooks.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const BUNDLED = resolve(here, "../skills/gm/playbooks");
const SCRIPT = resolve(here, "../skills/gm/scripts/check-playbooks.mjs");
const fixtures = mkdtempSync(join(tmpdir(), "gm-playbooks-"));
after(() => rmSync(fixtures, { recursive: true, force: true }));

// A temp repo root plus an isolated XDG config dir, so the real ~/.config is never read.
function setup(project = {}, user = {}) {
  const root = mkdtempSync(join(fixtures, "gm-pb-"));
  const config = join(root, ".cfg");
  mkdirSync(join(root, ".gm/playbooks"), { recursive: true });
  mkdirSync(join(config, "gmstack/playbooks"), { recursive: true });
  for (const [f, t] of Object.entries(project)) writeFileSync(join(root, ".gm/playbooks", f), t);
  for (const [f, t] of Object.entries(user)) writeFileSync(join(config, "gmstack/playbooks", f), t);
  return { root, env: { XDG_CONFIG_HOME: config, HOME: root } };
}
const pb = (front, body) => `---\n${front}\n---\n\n${body}\n`;
const run = (project, user, opts = {}) => {
  const { root, env } = setup(project, user);
  return check(root, { env, ...opts });
};
const has = (list, re) => assert.ok(list.some((l) => re.test(l)), `expected a line matching ${re}, got:\n${list.join("\n")}`);

test("the default loop records and cleans delivery edits before final verification and review", () => {
  const skill = readFileSync(resolve(BUNDLED, "../SKILL.md"), "utf8");
  const loop = skill.split("## Default loop\n")[1].split("\n## ")[0];
  assert.match(loop, /\*\*Record\*\*[\s\S]*\*\*Clean\*\*[\s\S]*\*\*Verify\*\*[\s\S]*\*\*Independent review\*\*/);
  assert.match(loop, /reusing-the-cleanup-run/);
  assert.match(loop, /verify and review the updated snapshot/);
});

test("standard gate reviews the verified final checklist and keeps existing step anchors", () => {
  const extension = pb("extends: gate\nwhen: always",
    '- **After** "Update CHECKLIST.md: GATE rows": Record the final count.\n' +
    '- **After** "`verify` skill": Save the initial verification log.\n' +
    '- **After** "Report: - Verdict:": Archive the verdict.');
  const result = run({ "gate-count.md": extension });
  assert.deepEqual(result.problems, []);
  const standard = resolvePlaybook(result, "gate").split("\n## Gate pilot")[0];
  assert.match(standard, /Run the `verify` skill\.[^\n]*initial run[\s\S]*Update CHECKLIST\.md[\s\S]*Record the final count[\s\S]*Pin the completed checklist[\s\S]*Independent review:/);
  assert.match(standard, /^3a\. \[gate-count\] Save the initial verification log\.$/m);
  assert.match(standard, /any later edit[\s\S]*verify and review the updated snapshot/);
  assert.match(standard, /^9a\. \[gate-count\] Archive the verdict\.$/m);
  assert.match(standard, /If final verify failed, update GATE-03[\s\S]*run Count on its checklist/);
});

test("every bundled playbook has numbered steps", () => {
  for (const [name, p] of loadBundled()) assert.ok(p.steps.length > 0, `${name} has no numbered steps`);
});

test("with no project changes, --show reproduces each bundled playbook", () => {
  const r = run();
  for (const f of readdirSync(BUNDLED)) {
    const name = f.slice(0, -3);
    const original = readFileSync(join(BUNDLED, f), "utf8").trim();
    const shown = resolvePlaybook(r, name).replace(/\n> No project playbook changes this playbook.\n/, "");
    assert.equal(shown.trim(), original, `round trip changed ${name}`);
  }
});

const deliveryStages = {
  feature: ["Update docs", "update CHECKLIST.md", "Run the `deslop` skill", "Run the `verify` skill.",
    "Run the program on the real surface", "Independent review with", "Fix blocking findings"],
  "bug-fix": ["Record:", "Invoke the `deslop` skill", "Rerun the regression test and the original", "Independent review with"],
  refactor: ["as the **baseline**", "Record:", "Run the `deslop` skill", "Every step that passed in the baseline", "Independent review with"],
};
for (const [name, stages] of Object.entries(deliveryStages)) {
  test(`${name} reviews the final delivery after its behavioral checks`, () => {
    const steps = resolvePlaybook(run(), name).split("\n").filter(line => /^\d+\. /.test(line));
    let previous = -1;
    for (const stage of stages) {
      const index = steps.findIndex(line => line.includes(stage));
      assert.ok(index > previous, `${stage} missing or out of order`);
      previous = index;
    }
  });
}

for (const [name, step] of Object.entries({ feature: 9, "bug-fix": 11, refactor: 9 })) {
  test(`${name} decides whether to reuse the cleanup run at final verification`, () => {
    const line = resolvePlaybook(run(), name).split("\n").find(line => line.startsWith(`${step}. `));
    assert.match(line, /delivery\.md#reusing-the-cleanup-run/);
    assert.match(line, /reuse/i);
    assert.match(line, /otherwise.*run/i);
  });
}

test("a valid extension applies Before, After, In, and Replace at the anchored steps", () => {
  const r = run({
    "docs.md": pb("extends: feature\nwhen: CLI output changes", [
      '- **Before** "Investigate: read the code": Read docs/cli.md.',
      '- **After** "Run the `verify` skill.": Regenerate docs.',
      '- **In** "Update docs the feature changes": also examples/.',
      '- **Replace** "Commit only if the user": Commit with a signed-off trailer.',
    ].join("\n")),
  });
  assert.deepEqual(r.problems, []);
  const out = resolvePlaybook(r, "feature");
  assert.match(out, /^2a\. \[docs\] Read docs\/cli\.md\.$/m);
  assert.match(out, /^3\. Investigate:/m);
  assert.match(out, /^9\. .*Run the `verify` skill\..*\n9a\. \[docs\] Regenerate docs\.$/m);
  assert.match(out, /^6\. Update docs .*\n   - \[docs\] also examples\/\.$/m);
  assert.match(out, /^13\. \[replaced by docs\] Commit with a signed-off trailer\.$/m);
  assert.match(out, /^14\. Report:/m, "bundled numbers are kept");
  assert.match(out, /applies when: CLI output changes/);
});

test("a conditional Replace keeps the full original step as its fallback", () => {
  const r = run({ "cli.md": pb("extends: gate\nwhen: CLI changes",
    '- **Replace** "Check that no protected verification file": Audit the CLI.') });
  assert.deepEqual(r.problems, []);
  const out = resolvePlaybook(r, "gate");
  assert.match(out, /^5\. \[replaced by cli\] Audit the CLI\.\n   - Otherwise: Check that no protected verification file.*\n + - \*\*No baseline\*\*/m);
  assert.match(out, /^6\. /m);
});

test("an extension must match each base, even if the first base matched", () => {
  const r = run({ "docs.md": pb("extends: feature, bug-fix\nwhen: CLI changes",
    '- **After** "Update docs the feature changes": Update CLI docs.') });
  has(r.problems, /matches no step of bug-fix/);
});

test("a refactor extension can still quote the baseline comparison across sentences", () => {
  const r = run({ "comparison.md": pb("extends: refactor\nwhen: always",
    '- **After** "Run the `verify` skill. Every step that passed in the baseline": Compare CLI snapshots.') });
  assert.deepEqual(r.problems, []);
  assert.match(resolvePlaybook(r, "refactor"), /^9a\. \[comparison\] Compare CLI snapshots\.$/m);
});

test("user-folder changes come before project changes", () => {
  const r = run(
    { "p.md": pb("extends: bug-fix\nwhen: always", '- **After** "Rerun the regression test": project step') },
    { "u.md": pb("extends: bug-fix\nwhen: always", '- **After** "Rerun the regression test": user step') },
  );
  assert.deepEqual(r.problems, []);
  const out = resolvePlaybook(r, "bug-fix");
  assert.ok(out.indexOf("[u] user step") < out.indexOf("[p] project step"));
});

test("an anchor the bundled playbook no longer has is a problem, not a guess", () => {
  const r = run({ "x.md": pb("extends: feature\nwhen: x", '- **After** "Run the test suite": do it') });
  has(r.problems, /matches no step of feature.*do not guess/);
});

test("an upgrade that rewords a step breaks the anchor", () => {
  const bundledDir = mkdtempSync(join(fixtures, "gm-bundled-"));
  cpSync(BUNDLED, bundledDir, { recursive: true });
  const f = join(bundledDir, "feature.md");
  writeFileSync(f, readFileSync(f, "utf8").replace("Run the `verify` skill.", "Run verification."));
  const project = { "x.md": pb("extends: feature\nwhen: x", '- **After** "Run the `verify` skill.": regenerate docs') };
  assert.deepEqual(run(project).problems, []);
  has(run(project, {}, { bundledDir }).problems, /matches no step of feature/);
});

test("an anchor that matches two steps is ambiguous", () => {
  const r = run({ "x.md": pb("extends: feature\nwhen: x", '- **After** "verify": y') });
  has(r.problems, /matches steps .* of feature; quote more words/);
});

test("frontmatter and shape problems are reported", () => {
  const r = run({
    "a.md": "no frontmatter\n",
    "b.md": pb("extends: feature", '- **After** "Run the `verify` skill.": y'),
    "c.md": pb("extends: nope\nwhen: x", '- **After** "a": b'),
    "d.md": pb("extends: feature\nwhen: x", "- **After** no quote here"),
    "e.md": pb("extends: feature\nwhen: x", "Just prose, no changes."),
    "f.md": pb("extends: feature\nwhen: x", '1. a numbered step\n- **After** "Run the `verify` skill.": y'),
    "g.md": pb("when: x", "1. step"),
    "feature.md": pb("extends:\nwhen: x", "1. my own feature flow"),
    "h.md": pb("extends:\nwhen: x", "No steps."),
    "i.md": pb("extends: feature\nwhen: x", '- **After** "Run the `verify` skill.":'),
  });
  has(r.problems, /a\.md: no frontmatter/);
  has(r.problems, /b\.md: frontmatter needs a "when:" line/);
  has(r.problems, /c\.md: extends "nope"/);
  has(r.problems, /d\.md: "\*\*After\*\*" needs a quoted anchor/);
  has(r.problems, /e\.md: extends feature but has no/);
  has(r.problems, /f\.md: numbered steps in an extending playbook/);
  has(r.problems, /g\.md: frontmatter needs an "extends:" line/);
  has(r.problems, /feature\.md: standalone playbook "feature" has the same name/);
  has(r.problems, /h\.md: a standalone playbook needs numbered steps/);
  has(r.problems, /i\.md: .* has no text after the anchor/);
});

test("two playbooks replacing one step conflict", () => {
  const change = '- **Replace** "Commit only if the user": mine';
  const r = run({ "a.md": pb("extends: feature\nwhen: x", change), "b.md": pb("extends: feature\nwhen: x", change) });
  has(r.problems, /b\.md: replaces feature step 13, which .*a\.md also replaces/);
});

test("replacing a step that carries a non-negotiable prints a note", () => {
  const r = run({ "a.md": pb("extends: feature\nwhen: x", '- **Replace** "Run the `verify` skill.": run make check') });
  assert.deepEqual(r.problems, []);
  has(r.notes, /replaces feature step 9, which carries a gmstack non-negotiable/);
});

test("a standalone playbook resolves to its own steps; project shadows user", () => {
  const body = (who) => `# Playbook: notes\n\n1. ${who} step`;
  const r = run({ "notes.md": pb("extends:\nwhen: release notes", body("project")) }, { "notes.md": pb("extends:\nwhen: release notes", body("user")) });
  assert.deepEqual(r.problems, []);
  has(r.notes, /shadowed by the project playbook/);
  assert.match(resolvePlaybook(r, "notes"), /^1\. project step$/m);
});

test("CLI: exit 1 and no resolved playbook when there are problems; exit 0 otherwise", () => {
  const bad = setup({ "x.md": pb("extends: feature\nwhen: x", '- **After** "gone": y') });
  const r1 = spawnSync("node", [SCRIPT, "--root", bad.root, "--show", "feature"], { env: { ...process.env, ...bad.env }, encoding: "utf8" });
  assert.equal(r1.status, 1);
  assert.match(r1.stdout, /problem: .*matches no step/);
  assert.doesNotMatch(r1.stdout, /# Playbook: feature/);

  const good = setup({ "x.md": pb("extends: feature\nwhen: x", '- **After** "Run the `verify` skill.": y') });
  const r2 = spawnSync("node", [SCRIPT, "--root", good.root], { env: { ...process.env, ...good.env }, encoding: "utf8" });
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /- x · extends feature · when: x/);

  const r3 = spawnSync("node", [SCRIPT, "--root", good.root, "--show", "nope"], { env: { ...process.env, ...good.env }, encoding: "utf8" });
  assert.equal(r3.status, 2);

  // Showing an extension by its own name points at the playbook it extends.
  const r4 = spawnSync("node", [SCRIPT, "--root", good.root, "--show", "x"], { env: { ...process.env, ...good.env }, encoding: "utf8" });
  assert.equal(r4.status, 2);
  assert.match(r4.stderr, /"x" extends feature .*run --show feature/);
});

test("every project playbook example works as copied, including every declared target", () => {
  const doc = readFileSync(resolve(here, "../skills/gm/references/project-playbooks.md"), "utf8");
  const blocks = [...doc.matchAll(/```markdown\n([\s\S]*?)```/g)].map((m) => m[1]);
  const r = run(Object.fromEntries(blocks.map((text, i) => ["example-" + i + ".md", text])));
  assert.deepEqual(r.problems, []);
  assert.equal(r.playbooks.length, blocks.length);
  assert.ok(r.playbooks.some(p => !p.bases.length && resolvePlaybook(r, p.name).includes("1. ")));
  assert.ok(r.playbooks.some(p => p.bases.length > 1));
  const verbs = new Set();
  for (const p of r.playbooks) for (const change of p.changes) {
    verbs.add(change.verb);
    for (const name of p.bases) assert.ok(resolvePlaybook(r, name).includes(change.text), name);
  }
  assert.deepEqual(verbs, new Set(["Before", "After", "In", "Replace"]));
});

test("new playbooks override only same-name legacy files", () => {
  const body = pb("extends:\nwhen: example", "1. Run tests");
  const { root, env } = setup({ "old.md": body, "example.md": "obsolete" });
  mkdirSync(join(root, ".gmstack/playbooks"), { recursive: true });
  writeFileSync(join(root, ".gmstack/playbooks/example.md"), body);
  const result = check(root, { env });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.playbooks.map(p => p.path).sort(), [".gm/playbooks/old.md", ".gmstack/playbooks/example.md"]);
});

test("delivery extensions retain their order and the shared handoff rules", () => {
  for (const name of Object.keys(deliveryStages)) {
    const result = run({ "audit.md": pb(`extends: ${name}\nwhen: always`,
      '- **After** "Independent review with": Audit the verdict.\n- **Before** "Report:": Inspect the final delta.') });
    assert.deepEqual(result.problems, []);
    const flow = resolvePlaybook(result, name);
    assert.match(flow, /delivery\.md#shared-delivery[\s\S]*Independent review with[\s\S]*Audit the verdict\.[\s\S]*Inspect the final delta\.[\s\S]*\d+\. Report:/);
  }
});

test("--start returns the complete workflow only after clean discovery", () => {
  const start = (fixture, ...args) => spawnSync("node", [SCRIPT, "--root", fixture.root, "--start", ...args],
    { env: { ...process.env, ...fixture.env, GMSTACK_ADAPTIVE: "0" }, encoding: "utf8" });
  const clean = setup();
  for (const name of loadBundled().keys()) {
    const selected = start(clean, name);
    assert.equal(selected.status, 0, name);
    const workflow = readFileSync(join(BUNDLED, `${name}.md`), "utf8").trim();
    const sections = [workflow];
    if (Object.hasOwn(deliveryStages, name)) {
      sections.push(readFileSync(resolve(BUNDLED, "../references/delivery.md"), "utf8").trim());
    }
    assert.equal(selected.stdout.trim(), sections.join("\n\n"));
  }

  const custom = setup({ "docs.md": pb("extends: feature\nwhen: CLI", '- **After** "Report:": Save notes.') },
    { "notes.md": pb("extends:\nwhen: taking notes", "1. Write notes.") });
  const list = start(custom, "feature");
  assert.equal(list.status, 0);
  assert.match(list.stdout, /notes · standalone/);
  assert.match(list.stdout, /docs · extends feature/);
  assert.doesNotMatch(list.stdout, /# Playbook:|# Delivery checks/);

  const invalid = start(setup({ "bad.md": pb("extends: feature\nwhen: CLI", '- **After** "missing anchor": Stop.') }), "feature");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stdout, /problem: .*missing anchor/);
  assert.doesNotMatch(invalid.stdout, /# Playbook:/);
  for (const args of [[], ["../feature"], ["feature", "--show", "feature"], ["feature", "--start", "bug-fix"]]) {
    assert.equal(start(clean, ...args).status, 2);
  }
});

test("feature planning and test guidance load together from the plugin", () => {
  const { root, env } = setup();
  const skills = resolve(BUNDLED, "../..");
  const flow = resolvePlaybook(run(), "feature");
  assert.match(flow, /feature-context\.mjs[\s\S]*4\. Plan with[\s\S]*5\. Implement with/);
  const script = join(skills, "gm/scripts/feature-context.mjs");
  const result = spawnSync("node", [script], { cwd: root, env: { ...process.env, ...env }, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const read = file => readFileSync(join(skills, file), "utf8");
  const plan = read("plan/SKILL.md");
  const guide = read("tdd/references/good-tests.md");
  assert.ok(result.stdout.includes(plan.slice(0, plan.indexOf("## Chat-only proposals")).trim()));
  assert.ok(result.stdout.includes(plan.slice(plan.indexOf("## Plan document")).trim()));
  // The shell host drops chat formatting. Migration and verification rules must survive.
  const planning = result.stdout.split("# Plan\n")[1].split("\n---\n")[0];
  for (const rule of [/rollout/i, /rollback/i, /irreversible/i, /compatibility/i,
    /probe/i, /fallback/i, /vertical slice/i, /replan/i, /missing dependencies/i,
    /each task (?:names|cites) .*command/i,
    /refactor[^\n]*baseline/i, /docs[^\n]*config/i, /dependsOn/, /task\.mjs start/]) {
    assert.match(planning, rule);
  }
  assert.ok(result.stdout.includes(read("tdd/SKILL.md").trim()));
  assert.doesNotMatch(result.stdout, /Chat-only proposals|Aim for one screen|jest\.fn\(/);
  const blocks = guide.split("```");
  for (let i = 0; i < blocks.length; i += 2) {
    assert.ok(result.stdout.includes(blocks[i].trim()), blocks[i]);
  }
  assert.equal(result.stdout.match(/^# Good tests$/gm)?.length, 1);
});

test("an incomplete plugin cannot return partial feature instructions", () => {
  const { root } = setup();
  const dir = join(root, "gm/scripts");
  mkdirSync(dir, { recursive: true });
  const script = join(dir, "feature-context.mjs");
  cpSync(resolve(BUNDLED, "../scripts/feature-context.mjs"), script);
  cpSync(resolve(BUNDLED, "../../plan"), join(root, "plan"), { recursive: true });
  const help = spawnSync("node", [script, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /source\.mjs/);
  const result = spawnSync("node", [script], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /tdd/);
});

test("changed feature guides return in full while unchanged guides stay out of source output", () => {
  const { root } = setup();
  const dir = join(root, "skills");
  for (const skill of ["gm", "plan", "tdd"]) cpSync(resolve(BUNDLED, "../../" + skill), join(dir, skill), { recursive: true });
  const file = join(dir, "tdd/SKILL.md");
  writeFileSync(join(root, "code.js"), "original();\n");
  const run = (...flags) => spawnSync(process.execPath, [join(dir, "gm/scripts/feature-context.mjs"),
    ...flags, "code.js:1-1"], { cwd: root, encoding: "utf8" });
  const first = run("--context-ids");
  const seen = [...first.stdout.matchAll(/^Context #([a-f0-9]{32})$/gm)].flatMap(m => ["--seen-context", m[1]]);
  assert.equal(seen.length, 6);
  writeFileSync(file, readFileSync(file, "utf8") + "\nNew test rule.\n");
  const next = run(...seen);
  assert.equal(next.status, 0, next.stderr);
  assert.match(next.stdout, /# TDD\n[\s\S]*New test rule\.\n\nContext #[0-9a-f]{32}/);
  assert.doesNotMatch(next.stdout, /^# Plan$|^# Good tests$| = seen #/m);
  assert.ok(!seen.includes(next.stdout.match(/^Context #(.+)$/m)[1]));
  assert.ok(next.stdout.endsWith("code.js:1-1\noriginal();\n"));
  rmSync(file);
  const missing = run(...seen);
  assert.notEqual(missing.status, 0);
  assert.equal(missing.stdout, "");
});

test("init defines project boundaries before scaffolding and checks enforcement before handoff", () => {
  const flow = resolvePlaybook(run(), "init");
  assert.match(flow, /2\. .*allowed and forbidden dependencies[\s\S]*3\. .*skeleton/i);
  assert.match(flow, /4\. .*CHECKLIST[\s\S]*5\. .*forbidden.*arch[\s\S]*6\. Update CHECKLIST/);
});

test("feature investigation preserves project steps and fresh verification", () => {
  const project = run({ "audit.md": pb("extends: feature\nwhen: always",
    '- **Before** "Investigate: read the code": Read the project contract.') });
  assert.deepEqual(project.problems, []);
  const flow = resolvePlaybook(project, "feature");
  assert.match(flow, /git grep -l/);
  assert.match(flow, /Run final verification alone/);
  assert.match(flow, /2a\. \[audit\] Read the project contract\.\n3\. Investigate:/);
  assert.match(flow, /9\. Run the `verify` skill\.[\s\S]*10\. Run the program on the real surface[\s\S]*11\. Independent review/);
});

test("feature uses bounded symbol and range source reads with a safe fallback", () => {
  const flow = resolvePlaybook(run(), "feature");
  assert.match(flow, /optional[\s\S]*source\.mjs/i);
  assert.doesNotMatch(flow, /before direct reads/i);
  assert.match(flow, /source\.mjs/);
  assert.match(flow, /missing|truncated/);
  assert.match(flow, /Run final verification alone/);
});

test("the bundled source CLI reports both incomplete selections and refused paths", () => {
  const { root } = setup();
  const source = resolve(BUNDLED, "../scripts/source.mjs");
  const select = path => spawnSync(process.execPath, [source, "--max-bytes", "1", "-s", "item,absent", path],
    { cwd: root, encoding: "utf8" });
  writeFileSync(join(root, "sample.js"), "const item = 0;\n");
  const partial = select("sample.js");
  assert.equal(partial.status, 1, partial.stderr);
  assert.equal(partial.stdout, "");
  assert.match(partial.stderr, /No match: absent/);
  assert.match(partial.stderr, /--max-bytes/);
  symlinkSync("sample.js", join(root, "link"));
  const refused = select("link");
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /Refusing symlink/);
});

test("feature context packet makes the source command explicit", () => {
  const source = readFileSync(resolve(BUNDLED, "../scripts/feature-context.mjs"), "utf8");
  assert.match(source, /Feature source read command/);
  assert.match(source, /new URL\("source\.mjs"/);
  assert.match(source, /nonzero exit/);
});

test("clean --start reads only the requested playbook and still checks unrelated extensions", () => {
  const { root, env } = setup();
  const scripts = join(root, "scripts");
  const books = join(root, "playbooks");
  mkdirSync(scripts);
  mkdirSync(books);
  const cli = join(realpathSync(scripts), "check-playbooks.mjs");
  cpSync(SCRIPT, cli);
  writeFileSync(join(books, "chosen.md"), "# Chosen\n\n1. Start.\n");
  // A directory with a Markdown name fails if opened as a file.
  const unrelated = join(books, "other.md");
  mkdirSync(unrelated);
  const start = () => spawnSync(process.execPath, [cli, "--root", root, "--start", "chosen"],
    { env: { ...process.env, ...env }, encoding: "utf8" });
  const selected = start();
  assert.equal(selected.status, 0, selected.stderr);
  assert.equal(selected.stdout.trim(), "# Chosen\n\n1. Start.");
  rmdirSync(unrelated);
  writeFileSync(unrelated, "# Other\n\n1. Inspect.\n");
  writeFileSync(join(env.XDG_CONFIG_HOME, "gmstack/playbooks/audit.md"),
    pb("extends: other\nwhen: always", '- **After** "Missing": Stop.'));
  const invalid = start();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stdout, /problem: .*Missing/);
  assert.doesNotMatch(invalid.stdout, /# Chosen/);
});

test("adaptive guidance is opt-in and limited to clean, ungated delivery starts", () => {
  const start = (fixture, name, overrides = {}) => {
    const env = { ...process.env, ...fixture.env, GMSTACK_ADAPTIVE: "1", GMSTACK_PILOT: "0", ...overrides };
    const r = spawnSync("node", [SCRIPT, "--root", fixture.root, "--start", name], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const clean = setup();
  for (const name of ["feature", "bug-fix", "refactor"]) {
    const normal = start(clean, name, { GMSTACK_ADAPTIVE: "0" });
    const compact = start(clean, name);
    assert.ok(compact.startsWith(normal));
    assert.match(compact.slice(normal.length), /## Adaptive execution/);
    assert.equal(start(clean, name, { GMSTACK_PILOT: "1" }), normal);
  }
  assert.doesNotMatch(start(clean, "investigation"), /## Adaptive execution/);
  const custom = setup({ "notes.md": pb("extends:\nwhen: taking notes", "1. Write notes.") });
  assert.doesNotMatch(start(custom, "feature"), /## Adaptive execution/);
  writeFileSync(join(clean.root, "CHECKLIST.md"), "");
  assert.doesNotMatch(start(clean, "feature"), /## Adaptive execution/);
});

test("targeted resolution keeps a valid gate and reports unrelated errors", () => {
  const { root, env } = setup({
    "audit.md": pb("extends: gate\nwhen: release", '- **Before** "Evaluate each GATE row": Check signoff.'),
    "broken.md": pb("extends: feature\nwhen: API", '- **After** "obsolete": Update API.'),
  });
  const cli = (...args) => spawnSync(process.execPath, [SCRIPT, "--root", root, ...args],
    { env: { ...process.env, ...env }, encoding: "utf8" });
  assert.equal(cli().status, 1);
  const result = cli("--show", "gate");
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /Check signoff/);
  assert.match(result.stdout + result.stderr, /broken.md.*obsolete/);
  assert.equal(cli("--show", "feature").status, 1);
  for (const bases of ["", "gate, feature", "unknown", "feature\nextends: gate"]) {
    writeFileSync(join(root, ".gm/playbooks/broken.md"), pb("extends: " + bases + "\nwhen: API", '- **After** "obsolete": stop'));
    assert.equal(cli("--show", "gate").status, 1, bases);
  }
});

test("context IDs keep new workflows and suppress only visible shared rules", () => {
  const { root, env } = setup();
  const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root, env: { ...process.env, ...env }, encoding: "utf8",
  });
  const first = cli("--context-ids", "--start", "feature");
  assert.equal(first.status, 0, first.stderr);
  const ids = [...first.stdout.matchAll(/^Context #([0-9a-f]{32})$/gm)].map(m => m[1]);
  assert.equal(ids.length, 2);
  const repeat = cli(...ids.flatMap(id => ["--seen-context", id]), "--start", "bug-fix");
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.match(repeat.stdout, /^# Playbook: bug-fix/);
  assert.match(repeat.stdout, /Delivery checks = seen/);
  assert.doesNotMatch(repeat.stdout, /^# Delivery checks/m);
  const invalid = cli("--seen-context", "short", "--start", "feature");
  assert.equal(invalid.status, 2);
});

test("the resolver rejects linked and non-regular project playbooks before reading them", () => {
  const { root, env } = setup();
  writeFileSync(join(root, "outside.md"), pb("extends:\nwhen: private", "1. External."));
  symlinkSync("../../outside.md", join(root, ".gm/playbooks/alias.md"));
  mkdirSync(join(root, ".gm/playbooks/not-a-file.md"));
  const result = check(root, { env });
  assert.equal(result.problems.filter(message => /regular playbook/.test(message)).length, 2);
  assert.equal(result.playbooks.length, 0);
  mkdirSync(join(root, ".gmstack"));
  symlinkSync("../.gm/playbooks", join(root, ".gmstack/playbooks"));
  has(check(root, { env }).problems, /linked project playbook directory/);
});
