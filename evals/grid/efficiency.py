"""Compare paired implementation traces without exporting commands or answers."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sys

from cases import cases
from evidence import validate_trace

TASKS = ('F1', 'F3', 'B1', 'B3', 'R1', 'R2')


def category(command):
    # Compound commands count once. Classify by the first matching rule.
    if re.search(r'\bnode\s+--test\b|\bnpm (?:run )?test\b', command):
        return 'test'
    if 'source.mjs' in command:
        return 'source'
    if re.search(r'SKILL\.md|playbooks/|references/|check-playbooks\.mjs', command):
        return 'plugin'
    if re.search(r'\bgit (?:diff|status)\b', command):
        return 'git'
    if re.search(r'\b(?:cat|sed|head|tail|rg|grep|ls|find|wc|nl)\b', command):
        return 'inspect'
    return 'other'


def measure(events, documents=None):
    totals = Counter()
    seen = set()
    for event in events:
        if event['type'] != 'item.completed':
            continue
        item = event['item']
        kind = item['type']
        if kind == 'agent_message':
            totals['message_chars'] += len(item['text'])
        elif kind == 'command_execution':
            command = item['command']
            output = item['aggregated_output']
            for name, body in (documents or {}).items():
                if body:
                    hits = output.count(body)
                    totals[name + '_matches'] += hits
                    totals['matched_chars'] += hits * len(body)
            label = category(command)
            totals['commands'] += 1
            totals[label + '_commands'] += 1
            totals['return_chars'] += len(output)
            totals[label + '_chars'] += len(output)
            if output and output in seen:
                totals['duplicate_chars'] += len(output)
            seen.add(output)
        elif kind == 'file_change':
            totals['file_changes'] += 1
        else:
            totals['other_' + kind] += 1
    return totals


def report(out):
    scores = json.loads((out / 'scores.json').read_text())
    index = {r['id']: r for r in scores}
    if len(index) != len(scores):
        raise ValueError('duplicate scores')
    groups = {arm: Counter() for arm in 'AB'}
    rows = {}
    hashes = set()
    for key in TASKS:
        pair = [index[key + arm + '1'] for arm in 'AB']
        if pair[0]['fixture'] != pair[1]['fixture']:
            raise ValueError('fixture mismatch')
        if len({(out / r['id'] / 'prompt').read_bytes() for r in pair}) != 1:
            raise ValueError('prompt mismatch')
        for r in pair:
            dest = out / r['id']
            record = json.loads((dest / 'result.json').read_text())
            if any(r[k] != v for k, v in record.items() if k != 'answer') or r['trace'] in hashes:
                raise ValueError('stale or duplicate score')
            hashes.add(r['trace'])
            raw, = (data for data in map(Path.read_bytes, dest.glob('*.jsonl'))
                    if hashlib.sha256(data).hexdigest() == r['trace'])
            events = [json.loads(line) for line in raw.splitlines()]
            validate_trace(events, record)
            documents = {}
            if r['arm'] == 'B':
                gm = out / 'plugin/skills/gm'
                workflow = cases[key][0]
                for name, path in [('entry', 'SKILL.md'), ('workflow', f'playbooks/{workflow}.md'),
                                   ('delivery', 'references/delivery.md')]:
                    if (gm / path).is_file():
                        documents[name] = (gm / path).read_text().strip()
            metrics = measure(events, documents)
            metrics.update(input=r['input_tokens'], cached=r['cached_input_tokens'],
                           uncached=r['input_tokens'] - r['cached_input_tokens'],
                           output=r['output_tokens'], seconds=round(r['seconds'], 2),
                           passed=int(r['pass']), outside=int(bool(r['violations'])),
                           hidden=sum(r['probes'].values()), probes=len(r['probes']),
                           tests=int(r['tests']), regression=int(r['regression']))
            if r['arm'] == 'B':
                metrics['routed'] = int(r['routed'])
            groups[r['arm']].update(metrics)
            rows[r['id']] = metrics
    manifest = json.loads((out / 'manifest.json').read_text())
    return dict(plugin=manifest['pluginRev'], fixture=manifest['rev'],
                model=manifest['model'], groups=groups, rows=rows)


if __name__ == '__main__':
    print(json.dumps(report(Path(sys.argv[1])), indent=2))
