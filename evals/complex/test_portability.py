"""Confirm neutral and faulty control behavior independently of submitted tests."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from score import execute, green, red
from study import HERE, TEST

SUITES = {
    "tdd-shipping": """
import { quote } from '../src/service.mjs';
test('contract', () => {
  const o = (code, base, cap = 2) => ({ code, base, unit: 1, enabled: true, cap });
  const choices = [o('a', 2), o('b', 2)];
  assert.ok(['a', 'b'].includes(quote(choices, 1).code));
  assert.equal(quote([o('a', 2)], 2).total, 4);
  assert.equal(quote([{ ...o('x', 1), enabled: false }], 1), null);
  assert.equal(quote([o('a', 9), o('b', 2)], 1).code, 'b');
  assert.throws(() => quote([], 2**53), RangeError);
});
""",
    "tdd-catalog": """
import { readCatalog } from '../src/service.mjs';
test('contract', () => {
  assert.deepEqual(readCatalog(['A=1','B=2']), new Map([['A',1],['B',2]]));
  assert.throws(() => readCatalog(['#','x']), { name: 'RangeError', line: 2 });
  for (const input of [['A=1','A=1'], ['A=01'], ['A=9007199254740992']]) {
    assert.throws(() => readCatalog(input), RangeError);
  }
});
""",
}


class Portability(unittest.TestCase):
    def test_equivalence_and_independent_faults(self):
        sources = json.loads(subprocess.check_output(["node", HERE / "portability.mjs", "--sources"]))
        with tempfile.TemporaryDirectory() as td:
            for key, body in SUITES.items():
                test = 'import test from "node:test"; import assert from "node:assert/strict";\n' + body
                for label, code in sources[key].items():
                    run = execute({"src/service.mjs": code, TEST: test}, TEST, Path(td) / "check")
                    self.assertTrue((green if label in ("original", "alternate") else red)(run), (key, label))
