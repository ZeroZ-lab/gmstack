function candidates(layout, stack, paths) {
  const js = ["js", "mjs", "cjs", "jsx"];
  const extensions = stack === "typescript" ? ["ts", "mts", "cts", "tsx", ...js] : stack === "javascript" ? js : [];
  const variants = paths.flatMap(path => [path, ...extensions.map(ext => path + "." + ext)]);
  return [...new Set(variants)].filter(layout.has);
}

// A layout supplies leads for review. It can never supply executable behavior.
function infer(scope, base, modules, layout, evidence, unresolved) {
  const { origin, stack, aliases } = layout;
  const remaining = new Set(Object.keys(aliases));
  const under = (...names) => names.map(name => base + name);
  function propose(role, extra = []) {
    remaining.delete(role);
    if (Object.hasOwn(modules, role)) return [modules[role]];
    // A profile may have more candidates for this role. Keep its ambiguity intact.
    if (layout.profileLookups?.has(role)) return [];
    const paths = [...under(...(aliases[role] ?? [])), ...extra];
    const matches = candidates(layout, stack, paths);
    if (matches.length === 1) {
      modules[role] = matches[0];
      evidence.push({ scope, role, path: matches[0], origin });
    } else if (matches.length) {
      unresolved.push({ scope, role, candidates: matches });
    }
    return matches;
  }
  const domains = propose("domain");
  const applications = propose("application");
  if (stack === "typescript" || stack === "javascript") propose("publicEntry", under("index"));
  // A competing parent must not hide a potential child from a selected rule.
  const nested = (parents, ...names) => parents.flatMap(parent =>
    parent === "." ? [] : names.map(name => parent + "/" + name));
  propose("events", nested(domains, "events"));
  propose("handlers", nested(applications, "handlers"));
  for (const [role, names] of [["queries", ["query", "queries"]], ["commands", ["command", "commands"]]]) {
    propose(role, [...under(...names), ...nested(applications, ...names)]);
  }
  if (base) {
    propose("contextApi", under("api", "public"));
    propose("contextInternal", under("internal", "private"));
  }
  for (const role of remaining) propose(role);
}

function contextId(path) {
  const name = /^(?:contexts|modules)\/([A-Za-z][A-Za-z0-9_-]{0,62})$/.exec(path)?.[1];
  return name?.toLowerCase().replaceAll("_", "-");
}

export function validateRoots(groups) {
  let project = false;
  for (const { name, roots } of groups) {
    if (roots === undefined) continue;
    if (!Array.isArray(roots) || !roots.length || new Set(roots).size !== roots.length) {
      throw new Error("Expected a nonempty list of distinct roots");
    }
    if (roots.length === 1 && roots[0] === ".") {
      if (project) throw new Error("Multiple groups claim the project root");
      project = true;
    } else if (roots.some(path => typeof path !== "string" || !contextId(path) || contextId(path) !== name)) {
      throw new Error("Invalid context roots for " + name);
    }
  }
}

function contexts(layout, groups) {
  const discovered = new Map();
  for (const dir of ["contexts", "modules"]) {
    for (const name of layout?.dirs(dir) ?? []) {
      const path = dir + "/" + name;
      const scope = contextId(path);
      if (!scope) continue;
      if (!discovered.has(scope)) discovered.set(scope, []);
      discovered.get(scope).push(path);
    }
  }
  // A layout can change between suggestions. Never move a partial group to a
  // different directory or let a new context take over the project root.
  for (const { name, modules, roots } of groups ?? []) {
    if (roots?.[0] === ".") {
      discovered.delete(name);
      continue;
    }
    const bound = Object.values(modules ?? {}).map(path => path.split("/", 2).join("/"))
      .filter(path => contextId(path) === name);
    const observed = discovered.get(name) ?? [];
    const choices = roots ?? [...new Set([...observed, ...bound])];
    if (!choices.length) continue;
    const narrowed = choices.length > 1 && observed.length === 1 && choices.includes(observed[0]) &&
      bound.every(path => path === observed[0]);
    discovered.set(name, narrowed ? observed : choices);
  }
  return discovered;
}

// Resolve legacy profile roles once. Share the chosen paths with root-level templates.
function profileBindings(profile, group, layout, stack, aliases, unresolved) {
  const roles = { ...profile.roles };
  const { kind, choices } = profile;
  const bindings = {}, lookups = new Set();
  if (kind === "custom") return { bindings, lookups };
  const indexEntry = kind === "library" && ["javascript", "typescript"].includes(stack);
  for (const [role, defaults] of Object.entries(choices)) {
    const slot = role === "entry" ? (kind === "service" ? "delivery" : "publicEntry") : role;
    const supplied = group?.modules?.[slot];
    if (supplied !== undefined) roles[role] ??= supplied;
    if (roles[role] === null || (layout && roles[role] === undefined)) {
      lookups.add(slot);
      const names = role === "entry" && indexEntry ? ["index"] : defaults;
      const paths = [...names, ...(aliases[slot] ?? [])];
      if (role === "core") paths.push(...aliases.domain);
      const matches = layout ? candidates(layout, stack, paths) : [];
      roles[role] = matches.length === 1 ? matches[0] : null;
      if (!roles[role]) unresolved.push({ scope: "profile", role, candidates: matches });
    }
    if (roles[role]) bindings[slot] = roles[role];
  }
  return { roles, bindings, lookups };
}

export function discover(groups, layout, stack, aliases, profile) {
  const evidence = [], unresolved = [];
  const scopes = contexts(layout, groups);
  let root = "project";
  while (scopes.has(root)) root += "-root";
  const targets = groups ?? [root, ...scopes.keys()].map(name => ({ name }));
  const standalone = targets.find(g => g.roots?.[0] === ".") ??
    targets.find(g => !scopes.has(g.name) && (g.name === root || targets.length === 1));
  const profileGaps = [];
  const { roles, bindings, lookups } = profileBindings(profile, standalone, layout, stack, aliases, profileGaps);
  const architecture = targets.map(group => {
    const { name: scope } = group;
    const roots = scopes.get(scope) ?? [];
    const profileLookups = group === standalone ? lookups : undefined;
    const modules = { ...(group === standalone && bindings), ...group.modules };
    for (const [role, path] of Object.entries(modules)) {
      const origin = profileLookups?.has(role) ? layout.origin : "brief";
      evidence.push({ scope, role, path, origin });
    }
    for (const role of Object.keys(group.checks ?? {})) evidence.push({ scope, role, origin: "brief" });
    if (layout && (group === standalone || roots.length === 1)) {
      infer(scope, roots.length ? roots[0] + "/" : "", modules, { ...layout, stack, aliases, profileLookups }, evidence, unresolved);
    }
    const selected = { ...group, modules };
    if (roots.length) selected.roots = roots;
    else if (group === standalone && (layout || profile.kind !== "custom")) selected.roots = ["."];
    return selected;
  });
  return { architecture, evidence, unresolved, roles, profileGaps };
}

export function planned(paths) {
  const entries = new Set();
  for (const path of paths) {
    let prefix = "";
    for (const part of path.split("/")) {
      prefix = prefix ? prefix + "/" + part : part;
      entries.add(prefix);
    }
  }
  return {
    origin: "planned",
    has: path => entries.has(path),
    dirs: dir => [...entries].filter(path => path.startsWith(dir + "/") && path.split("/").length === 2)
      .map(path => path.split("/")[1]).sort(),
  };
}
