import { readFileSync } from "node:fs";
import { cases } from "../adapt/cases.mjs";

// The draft changes only the inventory or the labels. The proposal adds the
// missing test or boundary. Both use the exact same package binding as before.
export const scenarios = {
  js: {
    requirement: "falsey", promise: "队列按原值返回 false、0 和空字符串。", attach: "ordered-references",
    rule: "falsey-values", previous: "tail", message: "false must survive dequeue",
    edits: [["index.js", "return current.value;", "return current.value || undefined;"]],
    revise(input) {
      input.decisions.push({
        name: this.rule, covers: [this.requirement], why: "Distinguish falsey data from an empty queue.",
        custom: { type: "check", allow: "Keep false.", reject: "Replace false with undefined.",
          code: `import {make, put, take} from './project_api.mjs';

function check(expect) {
  const queue = make();
  for (const item of [false, 0, '']) put(queue, item);
  expect(take(queue) === false, 'false must survive dequeue');
  expect(take(queue) === 0, 'zero must survive dequeue');
  expect(take(queue) === '', 'empty text must survive dequeue');
}` },
      });
    },
  },
  ts: {
    requirement: "ownership", promise: "不可枚举的自有属性也必须被识别。", attach: "own-property",
    rule: "own-property", previous: "falsey", message: "non-enumerable key is still owned",
    edits: [["source/object-has-own.ts", "Object.prototype.hasOwnProperty", "Object.prototype.propertyIsEnumerable"]],
    revise(input) {
      const check = input.decisions.find(d => d.name === this.attach).custom;
      check.reject += " Ignore a non-enumerable own key.";
      check.code = check.code.replace(/}\s*$/, `  const hidden = Object.defineProperty({}, 'secret', {value: 1});
  expect(owns(hidden, 'secret') === true, 'non-enumerable key is still owned');
}`);
    },
  },
  py: {
    requirement: "float-policy", promise: "数组里的浮点值也要经过这个转换函数。", attach: "float-conversion",
    rule: "array-conversion", previous: "overwrite", message: "array must use the selected converter",
    edits: [["src/tomli/_parser.py", "pos, val = parse_value(src, pos, parse_float)", "pos, val = parse_value(src, pos, float)"]],
    revise(input) {
      input.decisions.push({
        name: this.rule, covers: [this.requirement], why: "The converter applies inside arrays.",
        custom: { type: "check", allow: "Retain decimal text.", reject: "Use the default float.",
          code: `from project_api import read_with_converter


def check(expect):
    obj = read_with_converter("prices = [1.2500, 3.00]", lambda raw: "text:" + raw)
    expect(obj["prices"] == ["text:1.2500", "text:3.00"], "array must use the selected converter")
` },
      });
    },
  },
  go: {
    requirement: "no-ring", promise: "链式队列也必须能脱离循环缓冲区独立交付。", attach: "linked-independence",
    rule: "ring-free", previous: "indirect", message: "linkedlistqueue -> github.com/emirpasic/gods/queues/circularbuffer",
    edits: [
      ["queues/linkedlistqueue/ring_probe.go", null, 'package linkedlistqueue\n\nimport _ "github.com/emirpasic/gods/queues/ringbridge"\n'],
      ["queues/ringbridge/ring.go", null, 'package ringbridge\n\nimport _ "github.com/emirpasic/gods/queues/circularbuffer"\n'],
    ],
    revise(input) {
      input.decisions.push({
        name: this.rule, covers: [this.requirement], why: "Ship even when the circular buffer is absent.",
        custom: { type: "forbid", from: "queues/linkedlistqueue", to: "queues/circularbuffer",
          allow: "A common interface.", reject: "An indirect import of the ring buffer." },
      });
    },
  },
};

export function scenario(id) {
  const change = scenarios[id];
  const base = cases[id];
  const approved = JSON.parse(readFileSync(new URL("../adapt/designs/" + id + ".json", import.meta.url)));
  const proposed = structuredClone(approved);
  const { requirement, promise, attach } = change;
  const added = !Object.hasOwn(approved.requirements, requirement);
  proposed.requirements[requirement] = (approved.requirements[requirement] ?? "") + promise;
  const draft = structuredClone(proposed);
  if (added) draft.decisions.find(d => d.name === attach).covers.push(requirement);
  change.revise(proposed);
  return { ...base, ...change, approved, draft, proposed, added, oldFault: base.faults[change.previous] };
}
