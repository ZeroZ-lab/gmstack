import { projects } from "../blind/projects.mjs";
import { probes } from "../blind/probes.mjs";

// One behavior change per fault. Exact replacements must match the pinned tree once.
const own = "source/object-has-own.ts";
const present = "source/is-present.ts";
const parser = "src/tomli/_parser.py";
const linked = "queues/linkedlistqueue";
const queue = linked + "/linkedlistqueue.go";
const mod = "github.com/emirpasic/gods/queues/";

export const cases = {
  js: {
    repo: "sindresorhus/yocto-queue", pin: "b07eac099753833b29d06c614149904445739776",
    native: ["npm", "run", "test"], count: "7 tests passed",
    legal: [["index.js", "return this.#head.value;", "const {value} = this.#head;\n\t\treturn value;"]],
    faults: {
      tail: {
        edits: [["index.js", "return this.#head.value;", "return this.#tail.value;"]],
        rule: "read-front", message: "查看应返回当前队首原对象",
      },
      clear: {
        edits: [["index.js", "this.#size = 0;", "this.#size ??= 0;"]],
        rule: "clear-and-reuse", message: "清空后长度应立即归零",
      },
    },
  },
  ts: {
    repo: "sindresorhus/ts-extras", pin: "0cd7a9ae0f2eb6b0dbb569061d58f30eb520e7b2",
    native: ["npm", "run", "test"], count: "15 tests passed",
    legal: [[present, "value !== null && value !== undefined", "value !== undefined && value !== null"]],
    // After the first probe also failed lint, isolate the same behavior with
    // a second implementation. Keep the original outcome and count it once.
    additional: {
      edits: [[own, "return has.call(object, key);",
        "return has.call(object, key) || (typeof object === 'object' && object !== null && key in object);"]],
      rule: "own-property", message: "继承字段不能算自有属性",
    },
    faults: {
      falsey: {
        edits: [[present, "value !== undefined;", "value !== undefined && value !== false;"]],
        rule: "value-presence", message: "布尔值 false 应算已提供",
      },
      inherited: {
        edits: [[own, "return has.call(object, key);", "return has.call(object, key) || Reflect.has(Object(object), key);"]],
        rule: "own-property", message: "继承字段不能算自有属性",
      },
    },
  },
  py: {
    repo: "hukkin/tomli", pin: "3ec6775b118f2ae030d5b12c90939c7f65668e7e",
    native: ["env", "PYTHONPATH=src", "python", "-m", "unittest"], count: "Ran 14 tests in ",
    legal: [[parser, "return out.data.dict", "return dict(out.data.dict)"]],
    faults: {
      ignored: {
        edits: [[parser, "parse_float = make_safe_parse_float(parse_float)", "parse_float = make_safe_parse_float(float)"]],
        rule: "float-conversion-strategy", message: "converter must receive the exact text 1.2500",
      },
      overwrite: {
        edits: [[parser, '    if key_stem in nest:\n        raise suffixed_err(src, pos, "Cannot overwrite a value")\n', ""]],
        rule: "duplicate-keys", message: "duplicate port accepted in root",
      },
    },
  },
  go: {
    repo: "emirpasic/gods", pin: "dbdbadc158ae6b453820b3cfb8c6cb48be4d7ddf",
    native: ["go", "test", "./..."], count: "github.com/emirpasic/gods/queues/linkedlistqueue",
    legal: [[queue, "return queue.list.Get(0)", "value, ok = queue.list.Get(0)\n\treturn value, ok"]],
    faults: {
      consume: {
        edits: [[queue, "return queue.list.Get(0)", "return queue.Dequeue()"]],
        rule: "peek-and-drain", message: "first dequeue after peek must still return red",
      },
      indirect: {
        edits: [
          [linked + "/probe.go", null, 'package linkedlistqueue\n\nimport _ "' + mod + 'bridge"\n'],
          ["queues/bridge/bridge.go", null, 'package bridge\n\nimport _ "' + mod + 'arrayqueue"\n'],
        ],
        rule: "linked-independence", edge: mod + "linkedlistqueue -> " + mod + "arrayqueue",
      },
    },
  },
};

// Reuse the historical inputs and probes only. The binding comes from a new
// context that never sees the hand-written translations or expected results.
for (const id of ["F", "G"]) {
  const { repo, revision: pin } = projects[id];
  const { legal, ...changes } = probes[id];
  const native = id === "F" ? ["env", "PYTHONPATH=src", "python", "-m", "pytest"] : ["go", "test", "-race", "./..."];
  const count = id === "F" ? "25 passed" : "github.com/looplab/fsm";
  const faults = Object.fromEntries(Object.entries(changes).map(([key, edits]) => [key, { edits: Object.entries(edits) }]));
  cases[id] = { repo, pin, native, count, legal: Object.entries(legal), faults, input: "../blind/answers/" + id + ".json" };
}
