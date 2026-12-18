import hashlib
import json
import re

PROBES = {
    'F1': 'legacy alias invalid',
    'F2': 'legacy failure consumers',
    'F3': 'legacy default invalid blocked',
    'B1': 'legacy duplicate0 duplicate1 parent',
    'B2': 'legacy noise id input',
    'B3': 'legacy slashes1 slashes2 slashes3 slashes4 lines',
    'R1': 'legacy slashes0 slashes1 slashes3 lines extract',
    'R2': 'legacy exports verdict',
}


def passed_regression(output):
    return bool(re.search(rb'^# pass [1-9][0-9]*$', output, re.MULTILINE))


def parse_probes(output):
    lines = output.rstrip().splitlines()
    if not lines:
        return {}
    try:
        result = json.loads(lines[-1])
    except (ValueError, UnicodeError):
        return {}
    return result if isinstance(result, dict) else {}


def normalize(key, observed):
    return {k: observed.get(k) is True for k in PROBES[key].split()}


def fingerprint(dest, context):
    files = [(str(p.relative_to(dest)), hashlib.sha256(p.read_bytes()).hexdigest())
             for p in sorted((dest / 'patch').rglob('*')) if p.is_file()]
    return hashlib.sha256(context + json.dumps(files).encode()).hexdigest()


def validate_trace(events, record):
    messages = [e['item']['text'] for e in events if e['type'] == 'item.completed'
                and e['item']['type'] == 'agent_message']
    if events[-1]['type'] != 'turn.completed' or record['answer'] != (messages or [''])[-1]:
        raise ValueError('Incomplete trace or answer mismatch')
    for key, value in events[-1]['usage'].items():
        if record.get(key) != value:
            raise ValueError('Usage mismatch for ' + key)
