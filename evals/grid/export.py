"""Build a shareable dataset without prompts, model text, local paths or generated code."""
import json
import sys
from pathlib import Path

from compare import compare
from summary import summarize


def dataset(root):
    base = root / 'v11'
    summary = summarize(base)
    if len(summary['paired']) != 36:
        raise ValueError('Need all 36 graded blocks')
    trials = {}
    traces = set()
    for label in ('v11', 'plan', 'review'):
        folder = root / label
        manual = json.loads((folder / 'manual.json').read_text())
        rows = json.loads((folder / 'scores.json').read_text())
        trials[label] = {}
        for r in rows:
            if r['trace'] in traces:
                raise ValueError('Duplicate trace')
            traces.add(r['trace'])
            name = r['id']
            fields = ('trace', 'fixture', 'pass', 'route', 'routed', 'violations',
                      'input_tokens', 'cached_input_tokens', 'output_tokens', 'seconds')
            trial = {k: r[k] for k in fields}
            if name in manual:
                trial['judgment'] = manual[name]['evidence']
            else:
                trial['probes'] = r['fullPatch']['probes']
                trial['fullTests'] = r['fullPatch']['tests']
                trial['strictTests'] = r['tests']
                trial['regression'] = r['fullPatch']['regression']
            trials[label][name] = trial
    return dict(baseline=summary, planScreen=compare(base, root/'plan', ['P1B1','P1B2','P2B1','P2B2']),
                planConfirmation=compare(base, root/'plan', ['P1B3','P2B3']),
                reviewScreen=compare(base, root/'review', ['J1B1','J2B1']), trials=trials)


if __name__ == '__main__':
    print(json.dumps(dataset(Path(sys.argv[1])), indent=2))
