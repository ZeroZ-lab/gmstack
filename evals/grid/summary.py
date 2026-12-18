"""Report only complete A/B/C blocks. Never convert unscored answers to failures."""
import json
import sys
from pathlib import Path

from cases import cases
from resume import pending


def summarize(out):
    rows = json.loads((out / 'scores.json').read_text())
    index = {row['id']: row for row in rows}
    expected = {k + arm + str(n) for k in cases for n in range(1, 4) for arm in 'ABC'}
    remaining = list(pending(out))
    if len(rows) != len(index) or set(index) != expected - set(remaining):
        raise ValueError('Missing or stale scores. Run score.py again.')
    groups = []
    for n in range(1, 4):
        for k in cases:
            triple = [index.get(k + arm + str(n)) for arm in 'ABC']
            if all(row and row['pass'] is not None for row in triple):
                groups.append(triple)
    metrics = {}
    for arm, runs in zip('ABC', zip(*groups)):
        full = [r['fullPatch'] for r in runs if 'fullPatch' in r]
        metrics[arm] = dict(
            n=len(runs), strict=sum(r['pass'] for r in runs),
            route=sum(r['routed'] for r in runs) if arm != 'A' else None,
            outside=sum(bool(r['violations']) for r in runs),
            fullTests=sum(t['tests'] for t in full), implementations=len(full),
            hidden=sum(sum(t['probes'].values()) for t in full),
            probes=sum(len(t['probes']) for t in full),
            **{key: sum(r[key] for r in runs) for key in
               ('input_tokens', 'cached_input_tokens', 'output_tokens')})
    return dict(completed=len(rows), remaining=len(remaining),
                paired=[g[0]['key'] + '-' + str(g[0]['n']) for g in groups],
                metrics=metrics)


if __name__ == '__main__':
    print(json.dumps(summarize(Path(sys.argv[1])), indent=2))
