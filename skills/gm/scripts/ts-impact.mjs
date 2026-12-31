import { posix } from "node:path";

// TypeScript's common file substitutions, in lookup order. A directory
// entry is considered only after the file candidates for the same stem.
const ordinary = [".ts", ".tsx", ".d.ts", ".js", ".jsx"];
const jsx = [".tsx", ".ts", ".d.ts", ".jsx", ".js"];
const esm = [".mts", ".d.mts", ".mjs"], cjs = [".cts", ".d.cts", ".cjs"];
const extension = /\.(?:d\.[mc]?ts|[mc]?[jt]s|[jt]sx)$/;

function lookup(paths, path, explicit = false) {
  const suffix = extension.exec(path)?.[0];
  if (explicit && suffix && paths.has(path)) return path;
  if (suffix) {
    const choices = esm.includes(suffix) ? esm : cjs.includes(suffix) ? cjs : suffix.endsWith("x") ? jsx : ordinary;
    const stem = path.slice(0, -suffix.length);
    for (const ext of choices) if (paths.has(stem + ext)) return stem + ext;
    return;
  }
  if (!path.endsWith("/")) {
    // Arbitrary extensions such as styles.css can have styles.d.css.ts.
    const ext = posix.extname(path);
    if (ext) {
      const declaration = path.slice(0, -ext.length) + ".d" + ext + ".ts";
      if (paths.has(declaration)) return declaration;
    }
    for (const ext of ordinary) if (paths.has(path + ext)) return path + ext;
  }
  const index = posix.join(path, "index");
  for (const ext of ordinary) if (paths.has(index + ext)) return index + ext;
}

// Keep quoted strings intact in both passes. Consume comments with a sticky
// tokenizer so an unterminated block cannot restart at every later slash.
function parseConfig(text) {
  const tokens = /"(?:[^"\\\r\n]|\\.)*"|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|[^"/]+/gy;
  let json = "";
  while (tokens.lastIndex < text.length) {
    const token = tokens.exec(text)?.[0];
    if (!token) throw Error("Invalid JSONC");
    json += token.startsWith("/") ? " " : token;
  }
  return JSON.parse(json.replace(/"(?:[^"\\]|\\.)*"|,\s*(?=[}\]])/g, part => part[0] === "," ? "" : part));
}

function relative(dir, path) {
  if (typeof path !== "string" || !path || path.length > 4096 || /^(?:\/|[a-z]:)|[\\\x00-\x1f]/i.test(path)) {
    throw Error("Invalid config path");
  }
  const result = posix.join(dir, path);
  if (result === ".." || result.startsWith("../")) throw Error("Outside project");
  return result;
}

function object(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected object");
  return value;
}

function patterns(paths, dir) {
  const exact = new Map(), wildcards = [];
  for (const [key, targets] of Object.entries(object(paths))) {
    if (!key || key.indexOf("*") !== key.lastIndexOf("*") || !Array.isArray(targets) || !targets.length) {
      throw Error("Invalid paths mapping");
    }
    for (const target of targets) {
      relative(dir, target);
      if (target.indexOf("*") !== target.lastIndexOf("*")) throw Error("Invalid substitution");
    }
    if (!key.includes("*")) exact.set(key, targets);
    else {
      const [prefix, suffix] = key.split("*");
      wildcards.push({ prefix, suffix, targets });
    }
  }
  wildcards.sort((a, b) => b.prefix.length - a.prefix.length);
  return { exact, wildcards, dir };
}

// Use inventoried JSON only. Never load a compiler, run a config, resolve
// packages or probe a path constructed from an import on the filesystem.
export function typescriptTarget(paths, configs, read, skip) {
  const cache = new Map();
  let inventoryBudget = 256 * 1024 * 1024;
  function inventoried(file) {
    if (configs.roots.has(file)) return true;
    for (const list of configs.bases) {
      // A wide extends array must not rescan a large inventory indefinitely.
      inventoryBudget -= list.length;
      if (inventoryBudget < 0) throw Error("Config search limit");
      if (list.includes("\0" + file + "\0")) return true;
    }
    return false;
  }
  function nearest(file) {
    for (let dir = posix.dirname(file); ; dir = posix.dirname(dir)) {
      const name = posix.join(dir, "tsconfig.json");
      if (configs.roots.has(name)) return name;
      if (dir === ".") return;
    }
  }
  function config(file, depth = 0) {
    if (cache.has(file)) return cache.get(file);
    if (depth >= 16) throw Error("Config depth exceeded");
    // Report the referring config, never an uninventoried name from it.
    if (!inventoried(file)) throw Error("Config outside inventory");
    cache.set(file, null); // Recursive extends is incomplete.
    try {
      const data = object(parseConfig(read(file))), dir = posix.dirname(file);
      const options = {};
      if (data.extends !== undefined) {
        for (const name of Array.isArray(data.extends) ? data.extends : [data.extends]) {
          if (typeof name !== "string" || !/^\.{1,2}\//.test(name)) throw Error("Expected local extends");
          let base = relative(dir, name);
          if (!/\.jsonc?$/.test(base)) base += ".json";
          const parent = config(base, depth + 1);
          if (!parent) throw Error("Unavailable config");
          Object.assign(options, parent);
        }
      }
      const own = data.compilerOptions === undefined ? {} : object(data.compilerOptions);
      if (own.baseUrl !== undefined) options.base = relative(dir, own.baseUrl);
      if (own.paths !== undefined) options.paths = patterns(own.paths, options.base ?? dir);
      cache.set(file, options);
      return options;
    } catch {
      skip(file);
      return null;
    }
  }

  // Bound the product of source imports and config patterns or fallbacks.
  let remaining = 1_000_000;
  function substitute(options, name) {
    if (name.length > 4096) throw Error("Import too long");
    const rules = options.paths;
    let targets = rules?.exact.get(name), capture;
    if (!targets && rules) {
      for (const pattern of rules.wildcards) {
        if (--remaining < 0) throw Error("Alias lookup limit");
        const { prefix, suffix } = pattern;
        if (name.length >= prefix.length + suffix.length && name.startsWith(prefix) && name.endsWith(suffix)) {
          capture = name.slice(prefix.length, name.length - suffix.length);
          targets = pattern.targets;
          break;
        }
      }
    }
    if (!targets) return options.base && lookup(paths, posix.join(options.base, name));
    for (const target of targets) {
      if (--remaining < 0) throw Error("Alias lookup limit");
      const mapped = capture === undefined ? target : target.replace("*", () => capture);
      const found = lookup(paths, relative(options.base ?? rules.dir, mapped), extension.test(target));
      if (found) return found;
    }
  }

  // Reuse hits and misses only within the same effective configuration.
  let active, lastFile, settings;
  const recent = new Map();
  function alias(file, name) {
    if (!configs.roots.size || /^(?:\/|[a-z]+:)|(?:^|\/)\.{1,2}(?:\/|$)/i.test(name)) return;
    if (lastFile !== file) {
      lastFile = file;
      settings = nearest(file);
    }
    if (!settings) return;
    const options = config(settings);
    if (!options) return;
    if (active !== options) {
      active = options;
      recent.clear();
    }
    if (recent.has(name)) return recent.get(name);
    try {
      const target = substitute(options, name);
      if (recent.size < 512) recent.set(name, target);
      return target;
    } catch {
      cache.set(settings, null);
      skip(settings);
    }
  }

  return function resolve(file, spec) {
    function find(name) {
      if (name === "." || name === "..") name += "/";
      if (/^\.{1,2}\//.test(name)) return lookup(paths, posix.join(posix.dirname(file), name));
      return alias(file, name);
    }
    const found = find(spec);
    if (found) return found;
    // A leading # can be part of an alias.
    const plain = spec[0] + spec.slice(1).split(/[?#]/, 1)[0];
    if (plain !== spec) return find(plain);
  };
}
