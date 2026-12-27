import { lstatSync, readFileSync } from "node:fs";

const builtin = new URL("../references/library.json", import.meta.url);
const identifier = value => typeof value === "string" && /^[a-z][a-z0-9-]{0,62}$/.test(value);
const slot = value => typeof value === "string" && /^[a-z][a-z0-9A-Z]{0,62}$/.test(value) &&
  !Object.hasOwn(Object.prototype, value);
const nonempty = value => typeof value === "string" && value.trim().length > 0;

export function safePath(value) {
  if (typeof value !== "string" || !value.split("/").every(part => /^[A-Za-z0-9_][\w.-]*$/.test(part))) {
    throw new Error("Expected a relative module path, got " + JSON.stringify(value));
  }
  return value;
}

export function record(object, label) {
  if (!object || Array.isArray(object) || typeof object !== "object") throw new Error("Expected " + label);
  return object;
}

export function keys(object, allowed, label) {
  record(object, label);
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) throw new Error("Unknown " + label + " field: " + key);
  }
}

function load(path, ids) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error("Expected a regular catalog file up to 1 MiB");
  const data = JSON.parse(readFileSync(path, "utf8"));
  keys(data, ["version", "rules", "aliases"], "library");
  const { rules: templates = [], aliases } = data;
  if (data.version !== 1 || !Array.isArray(templates) || (!templates.length && !Object.keys(aliases ?? {}).length)) {
    throw new Error("Expected version 1 and rules or aliases");
  }
  for (const rule of templates) {
    keys(rule, ["id", "family", "type", "requires", "why", "allow", "reject"], "template");
    const { id, family, type, requires } = rule;
    if (!identifier(id) || ids.has(id)) throw new Error("Invalid or duplicate template: " + id);
    ids.add(id);
    if (!identifier(family) || !["forbid", "facade", "check"].includes(type) ||
        !Array.isArray(requires) || requires.length !== (type === "check" ? 1 : 2) ||
        !requires.every(slot) || new Set(requires).size !== requires.length ||
        ![rule.why, rule.allow, rule.reject].every(nonempty) || rule.allow === rule.reject) {
      throw new Error("Invalid rule template: " + id);
    }
  }
  const rules = templates.map(({ id, family, type, requires, why, allow, reject }) =>
    ({ id, family, type, requires, why, allow, reject }));
  return { rules, aliases };
}

export function catalog(extra) {
  const ids = new Set();
  const base = load(builtin, ids);
  const team = extra === undefined ? { rules: [] } : load(extra, ids);
  const rules = [...base.rules, ...team.rules.sort((a, b) => a.id < b.id ? -1 : 1)];
  const roles = rules.filter(rule => rule.type !== "check").flatMap(rule => rule.requires);
  const aliases = {};
  for (const { aliases: hints = {} } of [base, team]) {
    keys(hints, roles, "module alias");
    for (const [role, paths] of Object.entries(hints)) {
      if (!Array.isArray(paths) || !paths.length) throw new Error("Expected paths for " + role);
      aliases[role] = [...new Set([...(aliases[role] ?? []), ...paths.map(safePath)])];
    }
  }
  return { version: 1, aliases, rules };
}

// A template may refer to role names only. Commands come exclusively from the brief.
function select(groups, { version, rules }) {
  if (!Array.isArray(groups) || !groups.length) throw new Error("Expected non-empty architecture groups");
  const names = new Set();
  const matches = [], unresolved = [], architecture = [];
  const slots = check => [...new Set(rules.filter(r => (r.type === "check") === check).flatMap(r => r.requires))];
  const modules = slots(false), checks = slots(true);
  for (const group of groups) {
    keys(group, ["name", "owner", "modules", "checks", "use", "roots"], "architecture group");
    const { name, owner, use } = group;
    if (!identifier(name) || names.has(name)) throw new Error("Invalid or duplicate scope: " + name);
    names.add(name);
    if (owner !== undefined && !nonempty(owner)) throw new Error("Invalid owner for " + name);
    if (group.modules !== undefined) keys(group.modules, modules, "module role");
    if (group.checks !== undefined) keys(group.checks, checks, "check role");
    if (use !== undefined && (!Array.isArray(use) || !use.length || new Set(use).size !== use.length ||
        use.some(id => !rules.some(rule => rule.id === id)))) throw new Error("Invalid or unknown template list for " + name);
  }
  for (const group of [...groups].sort((a, b) => a.name < b.name ? -1 : 1)) {
    const { name: scope, owner, use } = group;
    const selected = [];
    const bound = new Set();
    let missingModule = false;
    for (const { id: template, ...rule } of rules) {
      if (use && !use.includes(template)) continue;
      const check = rule.type === "check";
      const roles = (check ? group.checks : group.modules) ?? {};
      if (check && roles[rule.requires[0]] === null) {
        selected.push(template);
        unresolved.push({ scope, template, missing: rule.requires, why: rule.why, allow: rule.allow, reject: rule.reject });
        continue;
      }
      const missing = rule.requires.filter(role => !Object.hasOwn(roles, role));
      if (missing.length) {
        if (use) unresolved.push({ scope, template, missing });
        if (use && !check) missingModule = true;
        continue;
      }
      const id = scope + "-" + template;
      if (!identifier(id)) throw new Error("Combined policy id exceeds 63 characters: " + id);
      selected.push(template);
      if (!check) for (const role of rule.requires) bound.add(role);
      matches.push({ scope, template, id, ...rule, ...(owner === undefined ? {} : { owner }),
        ...(check ? {} : { bindings: Object.fromEntries(rule.requires.map(role => [role, roles[role]])) }) });
    }
    // A behavior match cannot settle a competing module choice. Keep implicit
    // selection open until the missing bindings or an explicit subset settle it.
    const ambiguous = group.roots?.length > 1 && (use ? missingModule :
      !bound.size || Object.keys(group.modules ?? {}).some(role => !bound.has(role)));
    if (ambiguous) {
      unresolved.push({ scope, reason: "Ambiguous context. Bind modules explicitly.", candidates: group.roots });
      architecture.push(group);
    } else if (!use && !selected.length) {
      unresolved.push({ scope, reason: "No complete template. Supply roles or a project check." });
      architecture.push(group);
    } else architecture.push({ ...group, use: use ?? selected });
  }
  return { version, matches, unresolved, architecture };
}

export function proposal(explicit, found, library) {
  const { architecture: groups, ...selection } = select(found.architecture, library);
  const architecture = explicit === undefined ? groups.filter(group => group.use || group.roots?.length > 1) : groups;
  const active = new Set(architecture.map(group => group.name));
  if (active.size) selection.unresolved = selection.unresolved.filter(gap => gap.candidates || active.has(gap.scope));

  // Keep the known part of an incomplete request. A pinned subset needs only its own bindings.
  const supplied = new Map(explicit?.map(group => [group.name, group]));
  const templates = new Map(library.rules.map(rule => [rule.id, rule]));
  const pinned = new Map();
  for (const group of architecture) {
    const input = supplied.get(group.name);
    const rules = (group.use ?? []).map(id => templates.get(id));
    const roles = new Set(rules.filter(r => r.type !== "check").flatMap(r => r.requires));
    if (input?.use) pinned.set(group.name, roles);
    group.modules = Object.fromEntries(Object.entries(group.modules).filter(([role]) =>
      roles.has(role) || (!input?.use && Object.hasOwn(input?.modules ?? {}, role))));
    if (group.checks && group.use) {
      const checks = new Set(rules.filter(r => r.type === "check").flatMap(r => r.requires));
      group.checks = Object.fromEntries(Object.entries(group.checks).filter(([role]) => checks.has(role)));
    }
  }
  for (const gap of found.unresolved) {
    const required = pinned.get(gap.scope);
    if (gap.role && required && !required.has(gap.role)) continue;
    selection.unresolved.push(gap);
  }
  return { architecture, ...selection };
}

export function compileSelection(groups, extra) {
  const { version, matches, unresolved } = select(groups, catalog(extra));
  if (unresolved.length) {
    const gaps = unresolved.map(r => r.scope + ": " + (r.reason ?? r.template + " needs " + r.missing.join(", ")));
    throw new Error(gaps.join("\n"));
  }
  const byName = new Map(groups.map(group => [group.name, group]));
  const policies = matches.map(({ id, scope, type, owner, why, bindings, requires: [a, b] }) => {
    const policy = { id, type, why, ...(owner === undefined ? {} : { owner }) };
    if (type === "check") return { ...policy, command: byName.get(scope).checks[a] };
    if (type === "facade") return { ...policy, via: bindings[a], internal: bindings[b] };
    return { ...policy, from: bindings[a], to: bindings[b] };
  });
  return { selection: { version, matches }, policies };
}
