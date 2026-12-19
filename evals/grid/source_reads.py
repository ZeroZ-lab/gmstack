"""Estimate repeated fixture lines in pre-edit command outputs, outside scoring."""
import re
from collections import Counter


def measure(files, outputs):
    """Count only unambiguous source lines. The caller selects pre-edit outputs."""
    counts = Counter(line.strip() for text in files for line in text.splitlines())
    unique = {line for line, n in counts.items() if n == 1 and len(line) >= 16}
    seen = set()
    calls = repeats = 0
    for output in outputs:
        matches = set()
        for line in output.splitlines():
            text = line.strip()
            if text not in unique:
                # grep -n / rg -n, with or without a file name.
                text = re.sub(r"^(?:[^:]+\.mjs:)?[0-9]+:\s*", "", text)
            if text in unique:
                matches.add(text)
        if matches:
            calls += 1
            repeats += len(seen & matches)
            seen.update(matches)
    return dict(calls=calls, distinct=len(seen), repeats=repeats)
