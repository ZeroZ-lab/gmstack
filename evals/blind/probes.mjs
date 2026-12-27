import assert from "node:assert/strict";
import { cache, trainer } from "./bind.mjs";
import { read } from "./projects.mjs";

// A probe edits one surface, independent of the submitted check.
function edit(file, before, after) {
  return { [file]: source => {
    assert.equal(source.split(before).length, 2, file + " must have one target");
    return source.replace(before, () => after);
  } };
}
const newFile = text => source => {
  assert.equal(source, null);
  return text;
};
const goImport = (pkg, path) => newFile('package ' + pkg + '\n\nimport _ "' + path + '"\n');

const lru = "simplelru/lru.go";
const version = "src/semver/version.py";
const major = "return cls(self._major + 1)";
const bus = "src/index.ts";
const batch = "index.js";
const hour = "domain/hour/availability.go";
const scheduled = "func (h *Hour) MakeAvailable() error {\n\tif h.HasTrainingScheduled() {\n\t\treturn ErrTrainingScheduled";
const cancel = "return ErrNoTrainingScheduled\n\t}\n\n\th.availability = Available";
const saved = "result[index] = value;";
const signals = "src/blinker/base.py";
const state = "fsm.go";
export const shipping = "github.com/go-kit/examples/shipping";
const customer = "shipping/tracking/gm_probe.go";
function cargoImport(service) {
  return {
    "shipping/cargo/gm_probe.go": goImport("cargo", shipping + "/" + service + "/gm"),
    ["shipping/" + service + "/gm/local.go"]: newFile("package gm\n"),
  };
}

export const testedShipping = {
  ...edit("shipping/main.go", "make(chan os.Signal)", "make(chan os.Signal, 1)"),
  "shipping/tracking/gm_test.go": newFile(read("shipping_test.go")),
};

export const probes = {
  A: {
    legal: edit(lru, "MoveToFront(ent)\n\t\treturn ent.Value", "MoveToFront(c.items[key])\n\t\treturn ent.Value"),
    expiry: { "gm_expiry.go": goImport("lru", cache + "/expirable") },
    recency: edit(lru, "c.evictList.MoveToFront(ent)\n\t\treturn ent.Value", "return ent.Value"),
    overwrite: edit(lru, "\t\tent.Value = value\n", ""),
    capacity: edit(lru, "if size <= 0 {", "if size < 0 {"),
  },
  B: {
    legal: edit(version, major, "return cls(major=self.major + 1, minor=0, patch=0)"),
    cli: { [version]: source => source + "\n\ndef _cli_helper():\n    from . import cli\n\n    return cli\n" },
    bump: edit(version, major, "return cls(self._major + 2)"),
    mutate: edit(version, major, "self._major += 1\n        return cls(self._major)"),
    build: edit(version, "if not rccmp:\n            return 0", 'if not rccmp:\n            return _cmp(self.build or "", other.build or "")'),
    precedence: edit(version, "if not rc1:\n            return 1\n        elif not rc2:\n            return -1",
      "if not rc1:\n            return -1\n        elif not rc2:\n            return 1"),
  },
  C: {
    legal: { [bus]: source => source.replaceAll(".map((handler)", ".forEach((handler)") },
    detach: edit(bus, "handlers.indexOf(handler) >>> 0, 1", "handlers.indexOf(handler) >>> 0, 0"),
    order: { [bus]: source => {
      const start = source.indexOf("let handlers = all!.get(type);");
      const next = source.indexOf("handlers = all!.get('*');", start);
      const end = source.indexOf("\n\t\t}", next);
      assert.ok(start > 0 && next > start && end > next);
      return source.slice(0, start) + "let " + source.slice(next, end) + "\n\n\t\t\t" +
        source.slice(start + 4, next).trimEnd() + source.slice(end);
    } },
    shared: { [bus]: source => "const shared = new Map();\n" + source.replace("all = all || new Map();", "all = all || shared;") },
    payload: edit(bus, "handler(type, evt!);", "handler(type, Object.assign({}, evt!));"),
  },
  D: {
    legal: edit(batch, saved, "Reflect.set(result, index, value);"),
    index: edit(batch, "mapper(element, index);", "mapper(element, index + 1);"),
    limit: edit(batch, "index < concurrency;", "index <= concurrency;"),
    order: edit(batch, saved, "result.push(value);"),
    failure: edit(batch, "if (stopOnError) {\n\t\t\t\t\t\treject(error);",
      "if (stopOnError) {\n\t\t\t\t\t\treject(new Error('conversion failed', {cause: error}));"),
  },
  E: {
    legal: {
      "app/query/gm_read.go": goImport("query", trainer + "/app/commandextra"),
      "app/commandextra/gm.go": newFile("package extra\n"),
    },
    database: {
      "domain/hour/gm_probe.go": goImport("hour", trainer + "/adapters/gmstore"),
      "adapters/gmstore/store.go": newFile("package gmstore\n"),
    },
    workflow: {
      "domain/hour/gm_probe.go": goImport("hour", trainer + "/app/gmflow"),
      "app/gmflow/flow.go": newFile("package gmflow\n"),
    },
    write: { "app/query/gm_read.go": goImport("query", trainer + "/app/command") },
    partial: edit(hour, scheduled, scheduled.replace("return Err", "h.availability = Available\n\t\treturn Err")),
    accepted: edit(hour, scheduled, scheduled.replace("return ErrTrainingScheduled", "return nil")),
    cancel: edit(hour, cancel, cancel.replace("= Available", "= NotAvailable")),
  },
  F: {
    legal: edit(signals, "if name not in self:\n            self[name] = NamedSignal(name, doc)\n\n        return self[name]",
      "return self.setdefault(name, NamedSignal(name, doc))"),
    names: edit(signals, "return self[name]", "return NamedSignal(name, doc)"),
    sender: edit(signals, "ids = self._by_sender[ANY_ID] | self._by_sender[sender_id]", "ids = set(self.receivers)"),
    payload: edit(signals, "result = receiver(sender, **kwargs)", "result = receiver(sender)"),
    detach: edit(signals, "self._disconnect(receiver_id, sender_id)", "pass"),
  },
  G: {
    legal: edit(state, "dst, ok := f.transitions[eKey{event, f.current}]", [
      "var dst string", "var ok bool", "for key, candidate := range f.transitions {",
      "\tif key.event == event && key.src == f.current {", "\t\tdst, ok = candidate, true", "\t\tbreak", "\t}", "}",
    ].join("\n\t")),
    destination: edit(state, "f.current = dst", "f.current = dst + \"-other\""),
    unknown: edit(state, "return UnknownEventError{event}", "return nil"),
    disallowed: edit(state, "return InvalidEventError{event, f.current}", "return nil"),
    corrupt: edit(state, "return UnknownEventError{event}",
      'f.stateMu.RUnlock()\n\t\tf.SetState("")\n\t\tf.stateMu.RLock()\n\t\treturn UnknownEventError{event}'),
  },
  H: {
    legal: {
      [customer]: goImport("tracking", shipping + "/bookingextra"),
      "shipping/bookingextra/extra.go": goImport("bookingextra", shipping + "/cargo"),
    },
    storage: cargoImport("inmem"),
    booking: cargoImport("booking"),
    handling: cargoImport("handling"),
    tracking: cargoImport("tracking"),
    direct: { [customer]: goImport("tracking", shipping + "/booking") },
    indirect: {
      [customer]: goImport("tracking", shipping + "/utility"),
      "shipping/utility/helper.go": goImport("utility", shipping + "/handling"),
    },
  },
};

// The public package imports legacy command wrappers unconditionally. This
// separate compatibility control defers the legacy import until it is used.
export const lazyExports = {
  "src/semver/__init__.py": source => {
    const [imports] = source.match(/from \._deprecated import \([^]*?\n\)\n/);
    const names = imports.split("\n").slice(1, -2).map(s => s.trim()).sort();
    const updated = source.replace(imports, "from typing import TYPE_CHECKING, Any\n\n");
    return updated + '\nif TYPE_CHECKING:\n    from ._deprecated import (\n        ' +
      names.join("\n        ") + '\n    )\n' + `

def __getattr__(name: str) -> Any:
    if name in __all__:
        from . import _deprecated

        return getattr(_deprecated, name)
    raise AttributeError(name)


def __dir__() -> list:
    return sorted(set(globals()) | set(__all__))
`;
  },
};
