// Each site belongs to the pinned implementations from the evolution study.
// Keep the expected first assertion independent of the fault transformation.
const take = { file: "index.js", match: "return current.value;", allow: "const {value} = current; return value;" };
const parse = "src/tomli/_parser.py";
const number = "src/tomli/_re.py";
const queue = "queues/linkedlistqueue/linkedlistqueue.go";
const group = (dir, names) => names.split(" ").map(name => dir + "/" + name + ".go");

export const controls = {
  js: {
    version: 1, files: ["package.json", "index.js"],
    probes: [
      { ...take, rule: "ordered-references", replace: "return {...current.value};", expect: "第一次出队应得到最先放入的原对象" },
      { rule: "read-front", file: "index.js", match: "return this.#head.value;", allow: "const {value} = this.#head; return value;",
        replace: "return this.#tail.value;", expect: "查看应返回当前队首原对象" },
      { rule: "clear-and-reuse", file: "index.js", match: "this.#tail = undefined;\n\t\tthis.#size = 0;",
        allow: "this.#size = 0; this.#tail = undefined;", replace: "this.#tail = undefined; this.#size ??= 0;",
        expect: "清空后长度应立即归零" },
      { rule: "independent-queues", file: "index.js", match: "this.clear();", allow: "this.#size = 0;",
        replace: "Queue.previous?.clear(); Queue.previous = this; this.clear();", expect: "创建右队列不应重置左队列" },
      { ...take, rule: "falsey-values", replace: "return current.value || undefined;", expect: "false must survive dequeue" },
    ],
  },
  ts: {
    version: 1, files: ["package.json", ...[
      "index", "array-includes", "as-writable", "assert-defined", "assert-error", "assert-present", "is-defined",
      "is-empty", "is-finite", "is-infinite", "is-integer", "is-present", "is-safe-integer", "object-entries", "object-from-entries",
      "object-has-own", "object-keys", "safe-cast-to", "set-has",
    ].map(name => "distribution/" + name + ".js")],
    probes: [
      { rule: "value-presence", file: "distribution/is-present.js", match: "value !== null && value !== undefined",
        allow: "value !== undefined && value !== null", operator: "negate", expect: "null 应算缺失" },
      { rule: "own-property", file: "distribution/object-has-own.js", match: "has.call(object, key)",
        allow: "Object.hasOwn(object, key)", replace: "Object.prototype.propertyIsEnumerable.call(object, key)",
        expect: "non-enumerable key is still owned" },
    ],
  },
  py: {
    version: 1, files: [parse, number, "src/tomli/_types.py", "src/tomli/__init__.py"],
    probes: [
      { rule: "nested-settings", file: parse, match: "return pos + 4, True", allow: 'return pos + len("true"), True',
        replace: "return pos + 4, False", expect: "server.enabled must be boolean True" },
      { rule: "float-conversion-strategy", file: number, match: "return parse_float(match.group())",
        allow: "return parse_float(match.group(0))", replace: "return float(match.group())",
        expect: "converter must receive the exact text 1.2500" },
      { rule: "integer-conversion", file: number, match: "int(match.group(), 0)", allow: "int(match.group(0), base=0)",
        operator: "increment", expect: "count must remain the integer 42" },
      { rule: "duplicate-keys", file: parse,
        match: 'if key_stem in nest:\n        raise suffixed_err(src, pos, "Cannot overwrite a value")',
        allow: 'if key_stem in nest.keys():\n        raise suffixed_err(src, pos, "Cannot overwrite a value")',
        replace: "", expect: "duplicate port accepted in root" },
      { rule: "array-conversion", file: parse, match: "pos, val = parse_value(src, pos, parse_float)",
        allow: "pos, val = parse_value(src, pos, parse_float=parse_float)", replace: "pos, val = parse_value(src, pos, float)",
        expect: "array must use the selected converter" },
    ],
  },
  go: {
    version: 1, files: [
      "go.mod", "queues/queues.go", ...group("queues/linkedlistqueue", "iterator linkedlistqueue serialization"),
      "lists/lists.go", ...group("lists/singlylinkedlist", "enumerable iterator serialization singlylinkedlist"),
      ...group("containers", "containers enumerable iterator serialization"), ...group("utils", "comparator sort utils"),
    ],
    probes: [
      { rule: "new-queue-empty", file: queue, match: "return &Queue{list: &singlylinkedlist.List{}}",
        allow: "return &Queue{list: singlylinkedlist.New()}",
        replace: 'return &Queue{list: singlylinkedlist.New("")}', expect: "new queue reported an element" },
      { rule: "peek-and-drain", file: queue, match: "return queue.list.Get(0)",
        allow: "value, ok = queue.list.Get(0)\n\treturn value, ok", replace: "return queue.Dequeue()",
        expect: "first dequeue after peek must still return red" },
    ],
  },
};
