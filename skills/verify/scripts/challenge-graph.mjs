import { posix } from "node:path";
import { architecture } from "../../init/scripts/architecture.mjs";

const moduleName = "example.org/gmprobe";

// Go limits imports of an internal package to the tree rooted at the
// parent of its last "internal" component.
function importScope(path) {
  const parts = path.split("/");
  const index = parts.lastIndexOf("internal");
  return index > 0 ? parts.slice(0, index).join("/") : "";
}

const within = (path, root) => !root || path === root || path.startsWith(root + "/");

// Use the actual bound endpoint names and the native renderer for one rule.
// Other rules and any pre-existing package scripts must not mask a survivor.
export function graphFixture(project, rule, stage) {
  const { stack, source } = project;
  const { from, to, type } = rule;
  const files = architecture(project, [rule], null, []);
  const go = stack === "go", python = stack === "python";
  const ext = stack === "typescript" ? ".ts" : ".js";
  if (go) files["go.mod"] = "module " + moduleName + "\n\ngo 1.18\n";
  if (python) files[source + "/__init__.py"] = "";
  if (stack === "typescript") files["tsconfig.json"] = '{"compilerOptions":{"module":"NodeNext"}}\n';

  const facade = type === "facade";
  const viaScope = go ? importScope(from) : "";
  const targetScope = go ? importScope(to) : "";
  const helpers = facade && within(viaScope, targetScope) ? viaScope : targetScope;
  const name = stem => {
    let path = helpers ? helpers + "/" + stem : stem;
    while ([from, to].some(p => within(p.toLowerCase(), path.toLowerCase()) ||
      p.toLowerCase().startsWith(path.toLowerCase() + "."))) path += "x";
    return path;
  };
  const caller = name("gmcaller"), bridge = name("gmbridge");
  const edges = new Map([[from, null], [to, null], [bridge, null], [caller, null]]);
  if (stage === "alternative") {
    if (facade) edges.set(caller, from).set(from, to);
    else if (within(to, viaScope)) edges.set(to, from);
    else edges.set(from, bridge).set(to, bridge);
  }
  if (stage === "direct") edges.set(facade ? caller : from, to);
  if (stage === "indirect") edges.set(facade ? caller : from, bridge).set(bridge, to);

  const nodeFile = path => source + "/" + (/\.[cm]?[jt]sx?$/.test(path) ? path : path + "/witness" + ext);
  for (const [path, target] of edges) {
    if (go) {
      const dest = path === "." ? "witness.go" : path + "/witness.go";
      const imported = moduleName + (target === "." ? "" : "/" + target);
      files[dest] = "package witness\n" + (target ? '\nimport _ "' + imported + '"\n' : "");
    } else if (python) {
      const parts = path.split("/");
      for (let i = 1; i < parts.length; i++) files[source + "/" + parts.slice(0, i).join("/") + "/__init__.py"] ??= "";
      files[source + "/" + path + "/__init__.py"] = target
        ? "import " + posix.basename(source) + "." + target.replaceAll("/", ".") + "\n" : "";
    } else {
      const file = nodeFile(path);
      const route = target && posix.relative(posix.dirname(file), nodeFile(target));
      files[file] = route ? "import '" + (route.startsWith(".") ? route : "./" + route) + "';\n" : "export {};\n";
    }
  }
  return { files, project, facts: go ? { module: moduleName } : null, rules: [rule], policies: [], design: { decisions: [] } };
}
