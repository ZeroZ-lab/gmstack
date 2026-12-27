import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from efficiency import TASKS
from evidence import PROBES
from p3 import collect, compare_round, confirm, digest


def sample(scale):
    return {task: dict(uncached=scale, output=scale, commands=scale,
                       passed=True, routed=True, trace=f'{task}-{scale}')
            for task in TASKS}


class P3(unittest.TestCase):
    def test_three_limits_are_independent_and_inclusive(self):
        before, after = sample(10), sample(8)
        self.assertTrue(compare_round(before, after)['accepted'])
        for key in ('uncached', 'output', 'commands'):
            rows = deepcopy(after)
            rows['F3'][key] += 1
            self.assertFalse(compare_round(before, rows)['accepted'], key)
        self.assertTrue(compare_round(before, after)['accepted'])

    def test_quality_misses_and_invalid_evidence(self):
        for field in ('passed', 'routed'):
            after = sample(7)
            after['R2'][field] = False
            self.assertFalse(compare_round(sample(10), after)['accepted'])
        for value in (-1, True, None, 1.25, 0):
            rows = sample(7)
            rows['B1']['commands'] = value
            with self.assertRaises(ValueError):
                compare_round(sample(10), rows)
        rows = sample(7)
        del rows['B3']
        with self.assertRaises(ValueError):
            compare_round(sample(10), rows)

    def test_confirmation_needs_four_distinct_groups_and_same_pair_of_plugins(self):
        first = [sample(10), sample(7)]
        second = [sample(11), sample(8)]
        self.assertTrue(confirm(first, second, ['a', 'b'], ['a', 'b'])['accepted'])
        with self.assertRaises(ValueError):
            confirm(first, second, ['a', 'b'], ['a', 'c'])
        with self.assertRaises(ValueError):
            confirm(first, [first[0], second[1]], ['a', 'b'], ['a', 'b'])
        second[1]['F1']['commands'] = 13
        self.assertFalse(confirm(first, second, ['a', 'b'], ['a', 'b'])['accepted'])

    def test_real_collector_checks_trace_identity_usage_and_all_probes(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            scores = []
            for task in TASKS:
                name = task + 'B1'
                dest = folder / name
                dest.mkdir()
                usage = dict(input_tokens=10, cached_input_tokens=4, output_tokens=5)
                events = [
                    dict(type='item.completed', item=dict(type='command_execution',
                         command='run', aggregated_output=task, exit_code=1)),
                    dict(type='turn.completed', usage=usage),
                ]
                raw = '\n'.join(map(json.dumps, events)).encode()
                (dest / 'session.jsonl').write_bytes(raw)
                record = dict(usage, trace=digest(raw), violations=[], key=task,
                              arm='B', n=1, fixture='same')
                (dest / 'result.json').write_text(json.dumps(dict(record, answer='')))
                checks = dict.fromkeys(PROBES[task].split(), True)
                scores.append(dict(record, id=name, routed=True, tests=True, regression=True,
                                   probes=checks, **{'pass': True}))
            path = folder / 'scores.json'
            path.write_text(json.dumps(scores))
            rows = collect(folder)
            self.assertTrue(all(row['passed'] and row['commands'] == 1 and row['uncached'] == 6
                                for row in rows.values()))
            del scores[-1]['probes']['legacy']
            path.write_text(json.dumps(scores))
            self.assertFalse(collect(folder)[task]['passed'])
            scores[-1]['output_tokens'] = 4
            path.write_text(json.dumps(scores))
            with self.assertRaises(ValueError):
                collect(folder)
            scores[-1]['output_tokens'] = 5
            path.write_text(json.dumps(scores))
            (dest / 'session.jsonl').write_bytes(b'')
            with self.assertRaises(ValueError):
                collect(folder)

    def test_saved_pairs_are_distinct_qualified_and_recalculate(self):
        path = Path(__file__).resolve().parents[2] / 'docs/evals/2026-12-27-efficiency.json'
        report = json.loads(path.read_text())
        self.assertEqual(report['settings']['pluginRev'], '48c45c52a12513540ebcbb4095c95b1d9d470b5b')
        self.assertEqual(report['settings']['rev'], '44065ea677c6cfc18e78619a4329e73e2c573b8d')
        groups, plugins = report['groups'], report['plugins']
        self.assertEqual(len(groups), 4)
        self.assertEqual(len(plugins), 2)
        for g in groups:
            for task, row in g.items():
                self.assertRegex(row['trace'], '^[a-f0-9]{64}$')
                self.assertEqual(row['uncached'], row['input'] - row['cached'])
                self.assertEqual(row['probes'], len(PROBES[task].split()))
        verified = confirm(groups[:2], groups[2:], plugins, plugins)
        self.assertEqual(verified['rounds'], report['rounds'])
        self.assertTrue(verified['accepted'])
        self.assertTrue(report['accepted'])

    def test_mixed_candidate_stays_below_the_default_gate(self):
        path = Path(__file__).resolve().parents[2] / 'docs/evals/2026-12-27-efficiency-candidate.json'
        data = json.loads(path.read_text())
        groups = data['groups']
        for group in groups:
            for key, row in group.items():
                self.assertEqual(row['probes'], len(PROBES[key].split()))
                self.assertEqual(row['uncached'], row['input'] - row['cached'])
        result = confirm(groups[:2], groups[2:], data['plugins'], data['plugins'])
        self.assertEqual(data['rounds'], result['rounds'])
        self.assertTrue(all(r['quality'] for r in result['rounds']))
        self.assertEqual(result['rounds'][0]['limits'], dict(uncached=True, output=False, commands=False))
        self.assertTrue(result['rounds'][1]['accepted'])
        self.assertFalse(result['accepted'])
        self.assertFalse(data['accepted'])
