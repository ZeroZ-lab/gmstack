"""Positive and negative controls for the separate asynchronous TDD study."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from score import execute, green, red
from study import HERE, TEST

PRELUDE = """
import test from 'node:test';
import assert from 'node:assert/strict';
const tick = () => new Promise(done => setImmediate(done));
const gate = () => Promise.withResolvers();
"""
EXAMPLES = {
    "tdd-pool": """
import { mapTwo } from '../src/service.mjs';
test('slots', async () => {
  const seen = [], gates = [gate(), gate(), gate()];
  const result = mapTwo(['a','b','c'], k => { seen.push(k); return gates[seen.length-1].promise; });
  try {
    await tick();
    assert.deepEqual(seen, ['a','b']);
    gates[1].resolve('B');
    await tick();
    assert.deepEqual(seen, ['a','b','c']);
  } finally {
    gates[0].resolve('A'); gates[1].resolve('B'); gates[2].resolve('C');
  }
  assert.deepEqual(await result, ['A','B','C']);
});
""",
    "tdd-mirror": """
import { first } from '../src/service.mjs';
test('progress', async () => {
  const slow = gate(), seen = [];
  const result = first(() => slow.promise, () => 2).then(v => seen.push(v));
  try {
    await tick();
    assert.deepEqual(seen, [2]);
  } finally {
    slow.resolve(1);
    await result;
  }
});
test('work functions receive no arguments', async () => {
  const calls = [];
  const operation = (...args) => { calls.push(args); return 1; };
  await first(operation, operation);
  assert.deepEqual(calls, [[], []]);
});
test('reasons', async () => {
  await assert.rejects(first(() => { throw 1; }, () => Promise.reject(2)), e =>
    e instanceof AggregateError && e.errors.join() === '1,2');
});
""",
    "tdd-lanes": """
import { createQueue } from '../src/service.mjs';
test('parallel keys', async () => {
  const call = createQueue(), blocked = gate(), second = gate(), seen = [];
  const tasks = Promise.allSettled([
    call('a', () => blocked.promise), call('a', () => {seen.push(2); return second.promise;}),
    call('b', async () => {seen.push(3); return 3;})
  ]);
  try {
    await tick();
    assert.deepEqual(seen, [3]);
    blocked.reject(1);
    await tick();
    assert.deepEqual(seen, [3,2]);
    call('a', async () => {seen.push(4);});
    await tick();
    assert.deepEqual(seen, [3,2]);
  } finally {
    blocked.resolve(1);
    second.resolve(2);
  }
  assert.equal((await tasks)[2].value, 3);
});
""",
}


class Progress(unittest.TestCase):
    def check_variants(self, module, examples):
        variants = json.loads(subprocess.check_output(["node", HERE / module, "--sources"]))
        self.assertEqual(set(variants), set(examples))
        with tempfile.TemporaryDirectory() as td:
            for key, body in examples.items():
                for label, code in variants[key].items():
                    files = {"src/service.mjs": code, TEST: PRELUDE + body}
                    run = execute(files, TEST, Path(td) / "run")
                    if label in ("original", "alternate"):
                        self.assertTrue(green(run), (key, label, run))
                    else:
                        self.assertTrue(red(run), (key, label, run))
                        self.assertIn("ERR_ASSERTION", run[1])


    def test_missing_progress_is_an_assertion(self):
        self.check_variants("progress.mjs", EXAMPLES)

    def test_transfers(self):
        self.check_variants("progress_extra.mjs", TRANSFER)


TRANSFER = {
    "tdd-save": """
import { saveBoth } from '../src/service.mjs';
test('independent failure', async () => {
  const slow = gate(), err = {}, log = [];
  const seen = saveBoth(1, () => slow.promise, () => { throw err; })
    .then(x => log.push(x), e => log.push(e));
  try {
    await tick();
    assert.equal(log[0], err);
  } finally {
    slow.resolve('saved');
    await seen;
  }
});
test('both values', async () => {
  assert.deepEqual(await saveBoth(1, () => 2, () => 3), {saved: 2, logged: 3});
});
""",
    "tdd-retry": """
import { run } from '../src/service.mjs';
test('independent retry', async () => {
  const slow = gate(), events = [];
  const results = run(['x','y','y'], async (item, attempt) => {
    events.push(item + attempt);
    if (item === 'x') return slow.promise;
    throw attempt;
  });
  try {
    await tick();
    assert.deepEqual(events, ['x1','y1','y1','y2','y2']);
  } finally {
    slow.resolve(1);
  }
  assert.deepEqual(await results, [{value:1},{error:2},{error:2}]);
});
""",
}
