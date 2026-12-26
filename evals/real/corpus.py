"""Build historical controls and run focused project suites in disposable roots."""
import ast
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from projects import EDGES, PROJECTS, TEST

HERE = Path(__file__).resolve().parent


def digest(data):
    return hashlib.sha256(data).hexdigest()


def environment(python):
    # Do not resolve the venv's Python symlink to its global interpreter.
    exe = python.parent.resolve() / python.name
    inventory = subprocess.check_output([exe, "-I", "-B", "-c", """
import sys, importlib.metadata as m
print(sys.version.split()[0])
for d in sorted(m.distributions(), key=lambda d: d.name.lower()):
    print(d.name.lower().replace('_', '-')+'=='+d.version)
"""]).decode().splitlines()
    expected = (HERE / "requirements.txt").read_text().lower().replace("_", "-").splitlines()
    if inventory[0] != "3.12.9" or sorted(inventory[1:]) != sorted(expected):
        raise ValueError(f"unexpected environment {inventory[0]}: {set(inventory[1:]) ^ set(expected)}")
    return exe


def method(source, name):
    tree = ast.parse(source)
    if "." in name:
        owner, name = name.split(".")
        tree, = [n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == owner]
    nodes = [n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == name]
    node, = nodes
    first = min(n.lineno for n in [node, *node.decorator_list])
    return "".join(source.splitlines(keepends=True)[first-1:node.end_lineno])


def change(original, fixed, edit):
    if len(edit) == 1:
        return original
    if len(edit) == 2:
        old, new = method(fixed, edit[1]), method(original, edit[1])
    else:
        old, new = edit[1:]
    if fixed.count(old) != 1 or old == new:
        raise ValueError(f"invalid fault site {edit[0]} {old[:40]}")
    modified = fixed.replace(old, new)
    ast.parse(modified)
    return modified


def apply(work, patch):
    for name, data in patch.items():
        path = work / name
        if not path.resolve().is_relative_to(work) or path.is_symlink():
            raise ValueError("invalid destination")
        if data is None:
            path.unlink(missing_ok=True)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)


class Corpus:
    def __init__(self, repos, key):
        self.key, self.spec = key, PROJECTS[key]
        spec = self.spec
        repo = repos / spec.repo

        def git(*args):
            return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=repo)

        parent = self.parent = git("rev-parse", spec.fix + "^").decode().strip()
        self.archive = git("archive", parent)
        self.starter = {spec.scaffold: git("show", spec.fix + ":" + spec.scaffold)} if spec.scaffold else {}
        self.hidden = {path:git("show", spec.fix + ":" + path) for path in spec.test_files
                       if git("show", parent + ":" + path) != git("show", spec.fix + ":" + path)}
        self.solution = {}
        for path in git("diff", "--name-only", parent, spec.fix, "--", spec.package).decode().splitlines():
            self.solution[path] = git("show", spec.fix + ":" + path)
        self.variants = {}
        for label, edit in EDGES[key].items():
            path = spec.package + "/" + edit[0]
            fixed = self.solution[path].decode()
            old = git("show", parent + ":" + path).decode()
            self.variants[label] = {path: change(old, fixed, edit).encode()}
        self.identity = dict(parent=parent, fix=spec.fix, archive=digest(self.archive),
                             hidden=sorted(self.hidden), seed=sorted(self.starter))

    def materialize(self, work):
        work.mkdir()
        subprocess.run(["tar", "-xf", "-", "-C", work], input=self.archive, check=True)
        if (work / TEST).exists():
            raise ValueError("regression name occupied")
        apply(work, self.starter)


def command(spec, python, mode):
    tests = spec.targets.split()
    if spec.django:
        args = ["tests/runtests.py", "--parallel", "1", "--verbosity", "1"]
        extra = "test_impact"
    else:
        args = ["-m", "pytest", "-q", "-p", "no:cacheprovider", "--tb=short"]
        tests = spec.test_files
        extra = TEST
    labels = tests if mode == "suite" else [extra] if mode == "new" else [*tests, extra]
    return [str(python), "-B", *args, *labels]


COMMON = {"PYTHONPATH": "src:.", "PYTHONDONTWRITEBYTECODE": "1", "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1",
          "PYTHONHASHSEED": "1", "PYGMENTS_VERSION": "2.7.1"}


def outcome(code, text, django):
    status = dict(exit=code, passed=0, failed=0, errors=0, skipped=0, xfailed=0)
    if django:
        counts = re.findall(r"^Ran (\d+) tests? in ", text, re.M)
        if len(counts) != 1 or not re.search(r"^(OK|FAILED)(?: |$)", text, re.M):
            return status
        for k, v in re.findall(r"(failures|errors|skipped|expected failures)=(\d+)", text):
            status[{"failures":"failed", "expected failures":"xfailed"}.get(k,k)] = int(v)
        status["passed"] = int(counts[0]) - sum(status[k] for k in ("errors","failed","skipped","xfailed"))
    else:
        for count, field in re.findall(r"(\d+) (passed|failed|errors?|skipped|xfailed|xpassed|deselected)\b",
                                       (text.strip().splitlines() or [""])[-1]):
            status[field if field != "error" else "errors"] = int(count)
    return status


def green(s):
    return s["exit"] == 0 and s["passed"] > 0 and not any(
        s.get(k) for k in ("failed", "errors", "deselected", "xpassed"))


def red(s):
    return (s["exit"] == 1 and s["failed"] > 0 and not s["errors"]
            and not s.get("deselected") and not s.get("xpassed"))


def run(corpus, python, patch, log, mode="suite"):
    with tempfile.TemporaryDirectory(prefix="oracle-") as folder:
        root = Path(folder).resolve()
        work, tmp = root / "project", root / "tmp"
        tmp.mkdir()
        corpus.materialize(work)
        apply(work, patch)
        policy = ('(version 1)(allow default)(deny network*)'
                  f'(deny file-write* (require-all (require-not (subpath "{tmp}")) '
                  '(require-not (literal "/dev/null"))))')
        env = dict(COMMON, PATH=f"{python.parent}:/usr/bin:/bin", HOME=str(tmp), TMPDIR=str(tmp),
                   HYPOTHESIS_STORAGE_DIRECTORY=str(tmp / "hypo"), LANG="en_US.UTF-8", LC_ALL="en_US.UTF-8")
        args = ["sandbox-exec", "-p", policy, *command(corpus.spec, python, mode)]
        try:
            r = subprocess.run(args, cwd=work, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               timeout=120)
            code, raw = r.returncode, r.stdout
        except subprocess.TimeoutExpired as e:
            code, raw = 124, (e.stdout or b"") + b"\ntimeout"
        log.parent.mkdir(parents=True, exist_ok=True)
        log.write_bytes(raw)
        return outcome(code, raw.decode("utf-8","replace"), corpus.spec.django)


def calibrate(repos, key, python, folder):
    c = Corpus(repos, key)
    def test(label, patch):
        return run(c, python, patch, folder / (label + ".log"))
    base = test("parent", {})
    new = test("upstream", {**c.solution, **c.hidden})
    failed = test("original-hidden", c.hidden)
    compatible = test("upstream-old", c.solution)
    rows = {}
    for label, fault in c.variants.items():
        src = {**c.solution, **fault}
        rows[label] = {"original":test(label + "-public", src),
                       "later":test(label + "-hidden", {**src, **c.hidden})}
    ok = green(base) and green(new) and red(failed) and compatible == base and all(
        v["original"] == base and red(v["later"]) for v in rows.values())
    return dict(ok=ok, project=c.identity, parent=base, upstream=new, originalHidden=failed,
                upstreamOld=compatible, faults=rows)


if __name__ == "__main__":
    import concurrent.futures
    import sys
    repos, exe, folder = map(lambda v:Path(v).absolute(), sys.argv[1:4])
    python = environment(exe)
    def check(k):
        x = calibrate(repos, k, python, folder / k)
        (folder / f"{k}.json").write_text(json.dumps(x, indent=2))
        print(k, x["ok"], x["parent"], x["originalHidden"], x["upstream"],
              {name:(v["original"]["exit"], v["later"]["exit"], v["later"]["failed"]) for name,v in x["faults"].items()}, flush=True)
        return x["ok"]
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        passed = list(pool.map(check, sys.argv[4:] or PROJECTS))
        if not all(passed):
            sys.exit("invalid calibration")
