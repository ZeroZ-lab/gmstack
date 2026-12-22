import tempfile
import unittest
from pathlib import Path

from evidence import normalize, fingerprint, validate_trace


class Evidence(unittest.TestCase):
    def test_probe_log(self):
        from evidence import parse_probes
        for output in (b'', b'\n', b'bad', b'[]', b'null', b'\xff'):
            with self.subTest(output=output):
                self.assertEqual(parse_probes(output), {})
        self.assertEqual(parse_probes(b'log\n{"legacy": true}\n'), {'legacy': True})

    def test_regression_execution(self):
        import subprocess
        from evidence import passed_regression
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder) / 'regression.test.mjs'
            for body, passed in [('', False), ('// comment', False),
                                 ('test.skip("x", () => {})', False),
                                 ('test("x", () => {})', True)]:
                script.write_text(('import test from "node:test";\n' if 'test' in body else '') + body)
                output = subprocess.check_output(['node', '--test-reporter=tap', script])
                self.assertEqual(passed_regression(output), passed, body)

    def test_acceptance(self):
        import json
        from compare import compare
        with tempfile.TemporaryDirectory() as folder:
            base, candidate = [Path(folder) / name for name in ('old', 'new')]
            ids = ['P1B1', 'P2B1']
            for arm in (base, candidate):
                arm.mkdir()
                (arm / 'manifest.json').write_text(json.dumps(dict(plugin=arm.name, pluginRev=arm.name, pluginVersion=arm.name)))
                for key in ids:
                    (arm / key).mkdir()
                    (arm / key / 'prompt').write_text(key)
                rows = [dict(id=k, fixture=k, trace=k + arm.name, routed=i == 0,
                             input_tokens=50, cached_input_tokens=0,
                             output_tokens=50 if arm == base else 40,
                             **{'pass': True}) for i, k in enumerate(ids)]
                (arm / 'scores.json').write_text(json.dumps(rows))

            def accepted(first, second=None):
                changed = [dict(rows[0], **first), dict(rows[1], **(second or {}))]
                (candidate / 'scores.json').write_text(json.dumps(changed))
                return compare(base, candidate, ids)['accepted']

            self.assertTrue(accepted({}))
            self.assertFalse(accepted(dict(output_tokens=41)))
            self.assertFalse(accepted({'pass': False}))
            self.assertFalse(accepted(dict(routed=False), dict(routed=True)))
            with self.assertRaisesRegex(ValueError, 'duplicate trace'):
                accepted(dict(trace=ids[0] + base.name))

    def test_missing(self):
        self.assertEqual(normalize('F1', {'legacy': True}),
                         dict(legacy=True, alias=False, invalid=False))
        self.assertEqual(len(normalize('B3', {})), 6)

    def test_changed_patch(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            f = p / 'patch' / 'file'
            f.parent.mkdir()
            f.write_text('old')
            key = fingerprint(p, b'fixture')
            f.write_text('new')
            self.assertNotEqual(key, fingerprint(p, b'fixture'))
            self.assertNotEqual(key, fingerprint(p, b'other'))

    def test_mismatched_usage(self):
        events = [dict(type='turn.completed', usage={'input_tokens': 5})]
        with self.assertRaises(ValueError):
            validate_trace(events, dict(answer='', input_tokens=0))


if __name__ == "__main__":
    unittest.main()
