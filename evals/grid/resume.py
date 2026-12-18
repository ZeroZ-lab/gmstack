"""Resume in bounded groups. Stop scheduling after any failed group."""
import json
import subprocess
import sys
from pathlib import Path

from cases import cases


def pending(out):
    for n in range(1, 4):
        for i, key in enumerate(cases):
            start = (i + n - 1) % 3
            for arm in ('ABC' * 2)[start:start + 3]:
                name = key + arm + str(n)
                result = out / name / 'result.json'
                if not result.exists():
                    yield name
                elif not json.loads(result.read_text())['trace']:
                    raise ValueError(f'Incomplete record {name}')


if __name__ == '__main__':
    out = Path(sys.argv[1]).resolve()
    runner = Path(__file__).with_name('run.py')
    todo = list(pending(out))
    print(f'{len(todo)} of 108 remaining', flush=True)
    for i in range(0, len(todo), 5):
        group = todo[i:i+5]
        print('Starting', *group, flush=True)
        status = subprocess.run([sys.executable, '-B', runner, out, *group]).returncode
        if status:
            sys.exit(status)
