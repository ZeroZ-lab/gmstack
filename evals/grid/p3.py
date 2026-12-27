"""Score six B pairs and an independent repeat without exporting raw sessions."""
import hashlib
import json
from pathlib import Path
import sys

from compare import compare
from efficiency import TASKS, measure
from evidence import PROBES, validate_trace

METRICS = ('uncached', 'output', 'commands')
IDS = [task + 'B1' for task in TASKS]


def compare_round(before, after):
    totals = []
    for rows in (before, after):
        if set(rows) != set(TASKS):
            raise ValueError('Need all six implementation tasks')
        for row in rows.values():
            if any(type(row[k]) is not int or row[k] <= 0 for k in METRICS):
                raise ValueError('Missing or invalid usage')
        totals.append({k: sum(row[k] for row in rows.values()) for k in METRICS})
    a, b = totals
    quality = all(row['passed'] is True and row['routed'] is True
                  for rows in (before, after) for row in rows.values())
    limits = {k: b[k] * 5 <= a[k] * 4 for k in METRICS}
    return dict(before=a, after=b, quality=quality, limits=limits,
                accepted=quality and all(limits.values()))


def confirm(first, second, initial_plugins, repeat_plugins):
    if initial_plugins != repeat_plugins or initial_plugins[0] == initial_plugins[1]:
        raise ValueError('Repeated plugin snapshots must match the original pair')
    hashes = [r['trace'] for group in first + second for r in group.values()]
    if len(set(hashes)) != len(hashes):
        raise ValueError('Repeated trace')
    rounds = [compare_round(*pair) for pair in (first, second)]
    return dict(rounds=rounds, accepted=all(r['accepted'] for r in rounds))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def collect(folder):
    scores = json.loads((folder / 'scores.json').read_text())
    index = {r['id']: r for r in scores}
    if len(index) != len(scores):
        raise ValueError('Duplicate trial ID')
    rows = {}
    for key, name in zip(TASKS, IDS):
        dest = folder / name
        score = index[name]
        record = json.loads((dest / 'result.json').read_text())
        if (record['key'], record['arm'], record['n']) != (key, 'B', 1):
            raise ValueError('Wrong trial ' + name)
        if any(score[k] != v for k, v in record.items() if k != 'answer'):
            raise ValueError('Stale score ' + name)
        raw, = (data for data in map(Path.read_bytes, dest.glob('*.jsonl'))
                if digest(data) == record['trace'])
        events = [json.loads(line) for line in raw.splitlines()]
        validate_trace(events, record)
        m = measure(events)
        if any(type(record[k]) is not int or record[k] < 0 or
               events[-1]['usage'].get(k) != record[k]
               for k in ('input_tokens', 'cached_input_tokens', 'output_tokens')):
            raise ValueError('Invalid usage ' + name)
        checks = score['probes']
        passed = (score['pass'] and score['tests'] and score['regression']
                  and not score['violations'] and set(checks) == set(PROBES[key].split())
                  and all(value is True for value in checks.values()))
        rows[key] = dict(trace=record['trace'], passed=passed, routed=score['routed'],
                         probes=sum(v is True for v in checks.values()),
                         input=record['input_tokens'], cached=record['cached_input_tokens'],
                         uncached=record['input_tokens'] - record['cached_input_tokens'],
                         output=record['output_tokens'], commands=m['commands'],
                         chars=m['return_chars'])
    return rows


def report(folders):
    if len(folders) != 4:
        raise ValueError('Usage: p3.py BASE CANDIDATE FRESH_BASE FRESH_CANDIDATE')
    manifests = [json.loads((d / 'manifest.json').read_text()) for d in folders]
    if manifests[:2] != manifests[2:]:
        raise ValueError('Confirmation settings changed')
    # Keep the frozen comparator checks on every pair. Also require identical repeat inputs.
    pairs = [folders[:2], folders[2:]]
    original = [compare(a, b, IDS) for a, b in pairs]
    groups = [collect(d) for d in folders]
    # The paired comparator validates both arms, so compare one side across repeats.
    for name in IDS:
        a, b = (folder / name for folder in (folders[0], folders[2]))
        if ((a / 'prompt').read_bytes() != (b / 'prompt').read_bytes() or
                json.loads((a / 'result.json').read_text())['fixture'] !=
                json.loads((b / 'result.json').read_text())['fixture']):
            raise ValueError('Confirmation inputs changed')
    plugins = [digest(json.dumps(m['plugin'], sort_keys=True).encode()) for m in manifests]
    result = confirm(groups[:2], groups[2:], plugins[:2], plugins[2:])
    if result['accepted'] and not all(r['accepted'] for r in original):
        raise ValueError('Frozen comparator rejected a pair')
    settings = {k: v for k, v in manifests[0].items() if k != 'plugin'}
    return dict(settings=settings, plugins=plugins[:2], groups=groups, **result)


if __name__ == '__main__':
    result = report([Path(arg) for arg in sys.argv[1:]])
    print(json.dumps(result, indent=2))
    sys.exit(0 if result['accepted'] else 1)
