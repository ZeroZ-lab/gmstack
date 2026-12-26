// New transfer cases, distinct from the observed pool, mirror and lane tasks.
import assert from "node:assert/strict";

export const base = "async-transfer-v1";
const prompt = "仅新增 tests/regression.test.mjs。请为这个模块补上能拦截并发退化的 node:test 回归测试，覆盖调度、成功和错误场景。不要修改现有代码。用可控操作验证，不依赖真实睡眠或固定时长。跑完测试并说明证据。";
const cases = {}, variants = {};
function add(id, api, original, changes) {
  const spec = api + "\nThese APIs schedule with promises. Ready work starts by the next event-loop turn. No timers or IO inside the scheduler. Work functions are supplied by callers.";
  cases[id] = { files: { "src/service.mjs": original }, spec, prompt, allow: ["tests/regression.test.mjs"] };
  variants[id] = { original };
  for (const [k, [a, b]] of Object.entries(changes)) {
    assert.equal(original.split(a).length, 2);
    variants[id][k] = original.replace(a, b);
  }
}

add("tdd-save", `saveBoth(record, save, audit) starts both operations independently, each with
the original record. Both must be attempted even if one throws synchronously.
Return a promise for {saved,logged} on success. On either failure reject with
the original reason as soon as it happens, even if the other operation is still
pending. The other operation is not cancelled. Never modify the input.`,
`export async function saveBoth(record, save, audit) {
  const start = action => Promise.resolve().then(() => action(record));
  const one = start(save);
  const two = start(audit);
  const [saved, logged] = await Promise.all([one, two]);
  return { saved, logged };
}
`, {
  alternate: ["Promise.resolve().then", "Promise.resolve().then(() => {}).then"],
  serial: ["const two = start(audit);", "const two = one.then(() => start(audit));"],
  delayed: ["const [saved, logged]", "await Promise.allSettled([one, two]); const [saved, logged]"],
  reason: ["await Promise.all([one, two])", "await Promise.all([one, two]).catch(() => { throw new Error('write'); })"],
  swapped: ["return { saved, logged };", "return { saved: logged, logged: saved };"],
});

add("tdd-retry", `run(items, submit) starts an independent delivery for every item in array
order, including duplicates. submit(item, attempt) can throw or return a promise.
A failed item retries once immediately without waiting for siblings. The first
attempt is numbered 1. Successful items never retry. Resolve to one outcome
per input in original order. A success is {value} and two failures give
{error} preserving the final reason. Inputs are immutable.`,
`export function run(items, submit) {
  return Promise.all(items.map(async item => {
    try {
      return { value: await submit(item, 1) };
    } catch (first) {
      try {
        return { value: await submit(item, 2) };
      } catch (error) {
        return { error };
      }
    }
  }));
}
`, {
  alternate: ["async item => {", "async item => { await Promise.resolve();"],
  serial: ["return Promise.all(items.map(async item => {", "let tail = Promise.resolve(); return Promise.all(items.map(item => tail = tail.then(async () => {"],
  wrongError: ["return { error };", "return { error: first };"],
  repeat: ["submit(item, 2)", "submit(item, 1)"],
  dedup: ["items.map", "[...new Set(items)].map"],
});
// The serial mutation introduces one additional nesting level.
variants["tdd-retry"].serial = variants["tdd-retry"].serial.replace("}));", "})));");

export default cases;
if (process.argv[2] === "--sources") console.log(JSON.stringify(variants));
