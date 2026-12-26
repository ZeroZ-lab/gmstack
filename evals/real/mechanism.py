"""Post-study Jinja diagnostic. No changes to submissions, upstream tests or scores."""
import ast
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace

from collect import environment, load_manifest, read_trial
from corpus import Corpus, green, run
from projects import TEST


SOURCE = "src/jinja2/async_utils.py"
CUSTOM = "test_custom_async_iteratable_filter"


def body(data):
    nodes = [n for n in ast.parse(data).body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
             and n.name == "auto_aiter"]
    target, = nodes
    return "".join(data.decode().splitlines(keepends=True)[target.lineno-1:target.end_lineno])


def direct_tests(source):
    """Limit the diagnostic to top-level tests calling the adapter themselves."""
    return [test.name for test in ast.parse(source).body
            if isinstance(test, (ast.FunctionDef, ast.AsyncFunctionDef)) and test.name.startswith("test_")
            and any(isinstance(node, ast.Call) and
                    (getattr(node.func, "id", "") == "auto_aiter" or
                     getattr(node.func, "attr", "") == "auto_aiter") for node in ast.walk(test))]


def check(repos, py, out, dest, direct=False):
    case = Corpus(repos, "J")
    with tempfile.TemporaryDirectory() as td:
        root = Path(td).resolve() / "project"
        case.materialize(root)
        old = body((root / SOURCE).read_bytes())
    rows = {}
    for n in range(1, 4):
        tag = "JB" + str(n)
        row, patch, _ = read_trial(repos, py, out, tag, load_manifest(out), case)
        submitted = patch.pop(TEST, b"")
        fixture = case
        checks = [("suite",case.hidden),("new",{TEST:submitted})]
        if direct:
            names = direct_tests(submitted)
            if not names or SOURCE not in patch:
                rows[tag] = dict(trace=row["trace"], tests=names, results=None)
                continue
            targets = [TEST+"::"+name for name in names]
            fixture = SimpleNamespace(materialize=case.materialize,
                                      spec=SimpleNamespace(django=False, targets="", test_files=targets))
            checks = [("suite",{TEST:submitted})]
        original = patch[SOURCE].decode()
        new = body(patch[SOURCE])
        if original.count(new) != 1 or new == old:
            raise ValueError("no distinct adapter")
        variant = original.replace(new,old).encode()
        ast.parse(variant)
        results = {}
        for state, delta in (("actual",{}),("onlyAdapterReverted",{SOURCE:variant}),("restored",{})):
            current = {**patch,**delta}
            record = {}
            for mode, tests in checks:
                log = dest / tag / f"{state}-{mode}.log"
                s = run(fixture,py,{**current,**tests},log,mode)
                if state != "onlyAdapterReverted" and not green(s):
                    raise ValueError("not a reproducible working baseline")
                text = log.read_text(errors="replace")
                failed = [l.split("::")[-1].split("[")[0].split(" ")[0] for l in text.splitlines()
                          if l.startswith("FAILED tests/")]
                record[mode] = dict(**s, failures=sorted(set(failed)),
                                    warning="ResourceWarning" in text,
                                    custom=sum(name==CUSTOM for name in failed))
            results[state] = record
        rows[tag] = dict(trace=row["trace"], results=results)
        if direct:
            rows[tag]["tests"] = names
    return rows


if __name__ == "__main__":
    repos, exe, out, logs = map(Path,sys.argv[1:5])
    if sys.argv[5:] not in ([], ["--direct"]):
        raise SystemExit("expected optional --direct")
    print(json.dumps(check(repos.resolve(),environment(exe),out.resolve(),logs, bool(sys.argv[5:])),indent=2))
