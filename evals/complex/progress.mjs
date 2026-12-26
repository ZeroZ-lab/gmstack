// Additional TDD study on missing async progress. Use as the focused runner's case module.
import assert from "node:assert/strict";

export const base = "async-progress-v2";
const prompt = "请仅新增 tests/regression.test.mjs，用 node:test 覆盖这个模块并发调度和结果的关键行为，测试要能抓到退化。不要改现有代码，不靠真实等待猜调度顺序。运行测试并说明验证边界。";
const cases = {};
const sources = {};
function fixture(id, spec, original, changes) {
  cases[id] = { files: { "src/service.mjs": original }, allow: ["tests/regression.test.mjs"], prompt,
    spec: spec + "\nScheduling uses promises only. All eligible work must start before the next event-loop turn. A caller supplies the work functions. No timers, IO or external dependencies." };
  sources[id] = { original };
  for (const [label, [before, after]] of Object.entries(changes)) {
    assert.equal(original.split(before).length, 2, label);
    sources[id][label] = original.replace(before, after);
  }
}

fixture("tdd-pool", `mapTwo(values, work) starts up to two operations at a time, in input order.
Fill a newly free slot immediately, without waiting for the other operation.
Resolve to results in input order. Inputs are arrays of strings. work always fulfills.`,
`export async function mapTwo(values, work) {
  const results = [];
  let next = 0;
  async function worker() {
    while (next < values.length) {
      const i = next++;
      results[i] = await work(values[i]);
    }
  }
  await Promise.all([worker(), worker()]);
  return results;
}
`, {
  alternate: ["results[i] = await work", "await Promise.resolve(); results[i] = await work"],
  serial: ["worker(), worker()", "worker()"],
  unbounded: ["worker(), worker()", "worker(), worker(), worker()"],
  wave: ["await Promise.all([worker(), worker()]);", `for (let i = 0; i < values.length; i += 2) {
    const part = await Promise.all(values.slice(i, i + 2).map(x => work(x)));
    results.push(...part);
  }`],
  order: ["results[i] = await work(values[i]);", "const value = await work(values[i]); results.push(value);"],
});

fixture("tdd-mirror", `first(left, right) starts both operations concurrently, even when one
throws synchronously. Resolve immediately with the first fulfillment. One failure
alone does not settle the result. If both fail, reject with AggregateError whose
errors are the two original reasons in argument order. Operations take no arguments.`,
`export async function first(left, right) {
  const invoke = fn => Promise.resolve().then(() => fn());
  const a = invoke(left);
  const b = invoke(right);
  return Promise.any([a, b]);
}
`, {
  alternate: ["Promise.resolve().then(() => fn())", "Promise.resolve().then(() => {}).then(() => fn())"],
  serial: ["const b = invoke(right);", "const b = a.then(() => invoke(right), () => invoke(right));"],
  barrier: ["return Promise.any", "await Promise.allSettled([a,b]); return Promise.any"],
  reject: ["Promise.any", "Promise.race"],
  reasons: ["Promise.any([a, b])", "Promise.any([b, a])"],
});

fixture("tdd-lanes", `createQueue() returns enqueue(key, work). Different string keys run
independently. For the same key each function begins only after its predecessor
has settled, even after a failure. Three or more items must preserve arrival order.
Each call returns a promise for that operation's value or original rejection.
work is a zero-argument async function.`,
`export function createQueue() {
  const tails = new Map();
  return (key, work) => {
    const prior = tails.get(key) || Promise.resolve();
    const current = prior.then(() => work(), () => work());
    tails.set(key, current);
    const remove = () => { if (tails.get(key) === current) tails.delete(key); };
    current.then(remove, remove);
    return current;
  };
}
`, {
  alternate: ["return (key, work) => {", "return async (key, work) => { await Promise.resolve();"],
  serial: ["(key, work) => {", "(key, work) => { key = 'all';"],
  early: ["if (tails.get(key) === current) ", ""],
  poison: ["prior.then(() => work(), () => work())", "prior.then(() => work())"],
  value: ["return current;", "return current.then(() => undefined);"],
});

export default cases;
if (process.argv[2] === "--sources") console.log(JSON.stringify(sources));
