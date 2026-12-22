import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import efficiency


class Efficiency(unittest.TestCase):
    def test_completed_commands_only(self):
        command = dict(type='command_execution', command='cat SKILL.md; node --test tests/*.mjs',
                       aggregated_output='中文')
        events = [dict(type=status, item=command) for status in
                  ['item.started', 'item.completed', 'item.completed']]
        events.append(dict(type='item.completed', item=dict(type='file_change')))
        totals = efficiency.measure(events, {'entry': '中文'})
        self.assertEqual(totals['entry_matches'], 2)
        self.assertEqual(totals['matched_chars'], 4)
        self.assertEqual(totals['commands'], 2)
        self.assertEqual(totals['test_chars'], 4)
        self.assertEqual(totals['duplicate_chars'], 2)
        self.assertEqual(totals['file_changes'], 1)
        self.assertEqual(totals['plugin_chars'], 0)

    @patch.object(efficiency, 'TASKS', ('F1',))
    def test_paired_records(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            (out / 'manifest.json').write_text(json.dumps(dict(pluginRev='new', rev='old', model='m')))
            scores = []
            for arm in 'AB':
                dest = out / ('F1' + arm + '1')
                dest.mkdir()
                (dest / 'prompt').write_text('same')
                usage = dict(input_tokens=50, cached_input_tokens=20, output_tokens=10)
                raw = json.dumps(dict(type='turn.completed', usage=usage, id=arm)).encode()
                (dest / 'trial.jsonl').write_bytes(raw)
                record = dict(usage, arm=arm, fixture='same', seconds=1, violations=[],
                              trace=hashlib.sha256(raw).hexdigest())
                (dest / 'result.json').write_text(json.dumps(dict(record, answer='')))
                scores.append(dict(record, id=dest.name, probes={'ok': True}, tests=True,
                                   regression=True, routed=True, **{'pass': True}))
            (out / 'scores.json').write_text(json.dumps(scores))
            result = efficiency.report(out)
            self.assertEqual(result['groups']['B']['uncached'], 30)
            self.assertEqual(result['groups']['A']['hidden'], 1)
            (dest / 'prompt').write_text('different')
            with self.assertRaisesRegex(ValueError, 'prompt mismatch'):
                efficiency.report(out)
            (dest / 'prompt').write_text('same')
            (dest / 'trial.jsonl').write_bytes(b'')
            with self.assertRaises(ValueError):
                efficiency.report(out)


if __name__ == '__main__':
    unittest.main()
