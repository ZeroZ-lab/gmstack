"""Check predeclared paired efficiency thresholds against the unchanged baseline."""
import json
import sys
from pathlib import Path


def compare(base, candidate, ids):
    def read(folder, name):
        return json.loads((folder / (name + '.json')).read_text())

    old, new = (read(folder, 'manifest') for folder in (base, candidate))
    before, after = old.pop('plugin'), new.pop('plugin')
    for manifest in (old, new):
        manifest.pop('pluginRev', None)
        manifest.pop('pluginVersion', None)
    if old != new or before == after:
        raise ValueError('Need a plugin change and identical experiment settings')
    if len(ids) < 2 or len(set(ids)) != len(ids):
        raise ValueError('Need distinct trials')
    arms = []
    seen = set()
    for folder in (base, candidate):
        rows = {r['id']: r for r in read(folder, 'scores')}
        trial = [rows[i] for i in ids]
        for row in trial:
            if row['pass'] is None or row['trace'] in seen:
                raise ValueError('Missing grade or duplicate trace')
            seen.add(row['trace'])
        arms.append(trial)
    if any(x['fixture'] != y['fixture'] or
           (base / x['id'] / 'prompt').read_bytes() != (candidate / y['id'] / 'prompt').read_bytes()
           for x, y in zip(*arms)):
        raise ValueError('Different fixtures or prompts')

    def totals(group):
        return {key: sum(r[key] for r in group) for key in
                ['pass', 'routed', 'input_tokens', 'cached_input_tokens', 'output_tokens']}

    a, b = map(totals, arms)
    saved = 1 - b['output_tokens'] / a['output_tokens']
    return dict(ids=ids, before=a, after=b, saved=saved,
                accepted=a['pass'] == b['pass'] == len(ids) and
                all(y['routed'] or not x['routed'] for x, y in zip(*arms)) and
                b['output_tokens'] * 5 <= a['output_tokens'] * 4)


if __name__ == '__main__':
    print(json.dumps(compare(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:]), indent=2))
