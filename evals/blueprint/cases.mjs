import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function studyDigest() {
  const hash = createHash("sha256");
  for (const file of ["cases.mjs", "replay.mjs", "check_factory.py"]) {
    const data = readFileSync(new URL(file, import.meta.url));
    hash.update(file + ":" + data.length + ":").update(data);
  }
  return hash.digest("hex");
}

// The directions below are study inputs, not claims about maintainers' policies.
function js(path, ext, relative) {
  const edge = name => "import '" + relative + name + ".js';\n";
  return {
    legal: { [path]: edge("index-other"), ["source/index-other." + ext]: "export {};\n" },
    direct: { [path]: edge("index") },
    indirect: { [path]: edge("gm-hop"), ["source/gm-hop." + ext]: "import './index.js';\n" },
  };
}

function go(pkg, path, module, target) {
  const edge = name => "package " + pkg + "\n\nimport _ \"" + module + "/" + name + "\"\n";
  return {
    legal: { [path]: edge(target + "extra"), [target + "extra/extra.go"]: "package extra\n" },
    direct: { [path]: edge(target) },
    indirect: { [path]: edge("gmhop"), "gmhop/hop.go": "package gmhop\n\nimport _ \"" + module + "/" + target + "\"\n" },
  };
}

function facade(via, internal) {
  return { id: "public-entry", type: "facade", via, internal };
}

function access(path, through, bypass, bridge, indirect) {
  return {
    through: { [path]: through },
    bypass: { [path]: bypass },
    helper: { [path]: indirect, [bridge]: bypass },
  };
}

function jsAccess(ext, via, internal) {
  const use = file => "import './" + file + ".js';\n";
  return access("source/gm-user." + ext, use(via), use(internal), "source/gm-bridge." + ext, use("gm-bridge"));
}

function goAccess(module, via, internal) {
  const use = edge => 'package probe\n\nimport _ "' + module + (edge ? "/" + edge : "") + '"\n';
  return access("gmuser/probe.go", use(via), use(internal), "gmbridge/probe.go", use("gmbridge"));
}

export const cases = {
  chalk: {
    repo: "chalk/chalk", revision: "5dbc1e2633f3874f43c144fa4919934bc934c495",
    stack: "javascript", source: "source",
    planned: { tooling: { format: "editorconfig", lint: "xo", typecheck: "tsd", scripts: ["test"] } },
    brief: { tier: "S", kind: "library", roles: { core: "utilities.js" }, policies: [facade("index.js", "utilities.js")] },
    probes: { ...js("source/utilities.js", "js", "./"), ...jsAccess("js", "index", "utilities") },
  },
  ky: {
    repo: "sindresorhus/ky", revision: "f9a9f3889752d033f06335868fc44877fca04953",
    stack: "typescript", source: "source",
    planned: { tooling: { format: "editorconfig", lint: "xo", typecheck: "tsc", scripts: ["build", "test"] } },
    brief: { tier: "S", kind: "library", policies: [facade("core/Ky.ts", "utils/delay.ts")] },
    probes: { ...js("source/core/gm-probe.ts", "ts", "../"), ...jsAccess("ts", "core/Ky", "utils/delay") },
  },
  click: {
    repo: "pallets/click", revision: "934813e4d421071a1b3db3973c02fe2721359a6e",
    stack: "python", source: "src/click",
    planned: { commands: { typecheck: ["mypy"] } },
    brief: {
      tier: "S", kind: "library", roles: { entry: "testing" },
      policies: [facade("formatting", "_textwrap"), {
        id: "command-factory", type: "check", why: "Honor the caller's command subclass",
        command: ["env", "PYTHONPATH=src", "python", "-B", "scripts/check_factory.py"],
      }],
    },
    probes: {
      legal: { "src/click/core.py": "from .testing_extra import value\n", "src/click/testing_extra.py": "value = 1\n" },
      direct: { "src/click/core.py": "def gm_probe():\n    from .testing import CliRunner\n" },
      indirect: { "src/click/core.py": "def gm_probe():\n    from .gm_hop import CliRunner\n", "src/click/gm_hop.py": "from .testing import CliRunner\n" },
      ...access("src/click/gm_user.py", "from .formatting import wrap_text\n", "from ._textwrap import TextWrapper\n",
        "src/click/gm_bridge.py", "from .gm_bridge import TextWrapper\n"),
    },
  },
  chi: {
    repo: "go-chi/chi", revision: "71307f9b7e4e9527638bc951c42b782cd1560331",
    stack: "go", source: ".",
    brief: { tier: "S", kind: "library", roles: { core: ".", entry: "middleware" }, policies: [facade("middleware", ".")] },
    probes: {
      ...go("chi", "gm_probe.go", "github.com/go-chi/chi/v5", "middleware"),
      ...goAccess("github.com/go-chi/chi/v5", "middleware", ""),
    },
  },
  sync: {
    repo: "golang/sync", revision: "b637f27e40ad6e222f3d301cc113e635f0fa08be",
    stack: "go", source: ".",
    brief: { tier: "S", kind: "custom", forbid: [{ from: "semaphore", to: "errgroup" }], policies: [facade("singleflight", "syncmap")] },
    probes: {
      ...go("semaphore", "semaphore/gm_probe.go", "golang.org/x/sync", "errgroup"),
      ...goAccess("golang.org/x/sync", "singleflight", "syncmap"),
    },
  },
};
