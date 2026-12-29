"""Check file discovery, separately from model performance. No project code runs."""
import argparse
import json
from functools import cache
from pathlib import Path
import re
import subprocess
import tempfile

from corpus import Corpus, HERE
from projects import PROJECTS

IMPACT = HERE.parents[1] / "skills/gm/scripts/impact.mjs"
BUDGET = 12
# Exploratory leads chosen after inspecting the eight historical changes.
LEADS = {
    "F": ("src/flask/sansio/app.py", "template_filter", ""),
    "C": ("src/click/_textwrap.py", "TextWrapper,wrap_text", ""),
    "J": ("src/jinja2/async_utils.py", "auto_aiter", ""),
    "D": ("django/http/response.py", "streaming_content,StreamingHttpResponse", "async for"),
    "M": ("markdown/extensions/attr_list.py", "get_attrs_and_remainder", ".items()"),
    "A": ("src/attr/_make.py", "on_setattr", ""),
    "S": ("sqlglot/dialects/presto.py", "Presto,FORMAT_DATETIME", ""),
    "W": ("src/werkzeug/routing/matcher.py", "StateMachineMatcher", ""),
}
# Fresh projects, no content or symbol hints, no adjustments by outcome.
TRANSFER = {
    "psf/requests": ("76dfda3dbbe33933fa68700320ad889a3b97aa6a", ("src/requests/", "requests/"), ("tests/",)),
    "encode/httpx": ("e347fb5e93b91f7cf63a575f595f33db8d90fe20", ("httpx/",), ("tests/",)),
    "Textualize/rich": ("7d1483398facc2a90e7dd247cf5a355980fb2d97", ("rich/",), ("tests/",)),
    "eslint/eslint": ("1f911d79da7333141dcb4cc2ab6cd57da2aa9a11", ("lib/",), ("tests/",)),
    "reduxjs/redux": ("82edd722b27385c2a42713d4ce4b30c8cf512b5b", ("src/",), ("test/",)),
    "axios/axios": ("c044b62edc4eca49a19928a12cd480d706054e9f", ("lib/",), ("test/", "tests/")),
}
SUFFIX = (".js", ".ts", ".py", ".mjs", ".cjs", ".mts", ".cts", ".jsx", ".tsx")
IGNORE = re.compile(r"secur|credential|exploit|csrf|ssrf|vulnerab|cve-|xss|auth|crypt|password|privilege|"
                    r"inject|bypass|traversal|denial|redos|token|pollution|attack|certificate|"
                    r"^release |^chore|^deps|dependabot|dependenc|reformat|prettier|codestyle", re.I)


def git(repo, *args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=repo)


def select(repo, tip, roots, tests):
    log = git(repo, "log", "-900", "--no-merges", "--before=2026-12-26T00:00:00Z",
              "--no-renames", "--numstat", "--format=%x00%H %s", tip).decode()
    found = 0
    for block in log.split("\0")[1:]:
        header, *lines = block.splitlines()
        commit, title = header.split(" ", 1)
        if IGNORE.search(title):
            continue
        changes = {f: int(a)+int(b) for a,b,f in (row.split("\t") for row in lines if row.count("\t") == 2)
                   if a.isdecimal() and b.isdecimal()}
        if not any(f.startswith(tests) for f in changes):
            continue
        impl = {f for f in changes if f.startswith(roots) and f.endswith(SUFFIX)
                and not f.endswith(".d.ts") and not re.search(r"/(dist|examples|__tests__)/|\.(spec|test)\.", f)}
        if len(impl) < 2:
            continue
        touched = git(repo, "diff", "--no-renames", "--diff-filter=M", "--name-only",
                      commit + "^", commit, "--", *roots).decode().splitlines()
        targets = impl.intersection(touched)
        if 2 <= len(targets) <= 12:
            seed = min(targets, key=lambda name: (-changes[name], name))
            yield commit, seed, targets - {seed}
            found += 1
            if found == 5:
                break


@cache
def supports_json(tool):
    if tool == IMPACT:
        return True
    # A trusted older --tool can still reproduce the original text trial.
    help_result = subprocess.run(["node", tool, "--help"], text=True, capture_output=True)
    return help_result.returncode == 0 and "--json" in help_result.stdout


def candidates(proc, seed, structured):
    if proc.returncode not in (0, 1):
        raise ValueError(proc.stderr)
    if structured:
        report = json.loads(proc.stdout)
        if (not isinstance(report, dict) or type(report.get("version")) is not int
                or report["version"] != 1 or report.get("roots") != [seed]
                or report.get("complete") is not (proc.returncode == 0)
                or not isinstance(report.get("candidates"), list)):
            raise ValueError("invalid impact report")
        counts = (report.get("skipped"), report.get("omitted"))
        if any(type(n) is not int or n < 0 for n in counts) or report["complete"] != (sum(counts) == 0):
            raise ValueError("inconsistent impact totals")
        for item in report["candidates"]:
            if not isinstance(item, dict) or not isinstance(item.get("file"), str):
                raise ValueError("invalid candidate")
            yield item["file"]
        return
    if not proc.stdout.startswith("Possible "):
        raise ValueError(proc.stderr)
    for line in proc.stdout.splitlines()[1:]:
        rest = line.split("  ", 1)[1]
        yield rest.split("  via ", 1)[0] if line.startswith("input ") else rest.split(":", 1)[0]


def scan(tool, root, seed, flags, targets):
    paths = {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}
    structured = supports_json(tool)
    options = ["--json"] if structured else []
    proc = subprocess.run(["node", tool, *options, "--files0", "--limit", str(BUDGET), *flags, seed],
                          input="".join(p+"\0" for p in sorted(paths)), text=True, capture_output=True, cwd=root)
    names = set()
    for name in candidates(proc, seed, structured):
        if name not in paths or name in names or name == seed:
            raise ValueError("invalid candidate")
        names.add(name)
    if len(names) > BUDGET:
        raise ValueError("candidate budget exceeded")
    return dict(hits=sorted(names & targets), listed=len(names), partial=proc.returncode == 1)


def compare(tool, root, seed, targets, leads=None):
    arms = {"callers":["--callers-only"], "both":[]}
    if leads:
        names, literal = leads
        arms["symbols"] = ["--callers-only", "-s", names]
        arms["combined"] = ["-s", names] + (["-t", literal] if literal else [])
    if not targets or not all((root / p).is_file() for p in targets | {seed}):
        raise ValueError("targets must be existing files")
    results = {name: scan(tool, root, seed, args, targets) for name, args in arms.items()}
    return dict(seed=seed, targets=sorted(targets), results=results)


def run(tool, repos, fresh):
    if fresh:
        for slug, args in TRANSFER.items():
            repo = repos / slug.split("/")[1]
            for change, seed, targets in select(repo, *args):
                parent = change + "^"
                sources = git(repo, "ls-tree", "--name-only", "-r", parent, "--", *args[1]).decode().splitlines()
                present = [d for d in args[1] if any(name.startswith(d) for name in sources)]
                data = git(repo, "archive", parent, "--", *present)
                with tempfile.TemporaryDirectory() as tmp:
                    subprocess.run(["tar", "-xf", "-"], input=data, cwd=tmp, check=True)
                    yield dict(repo=slug, change=change, **compare(tool, Path(tmp), seed, targets))
    else:
        for key, (seed, names, op) in LEADS.items():
            case = Corpus(repos, key)
            targets = set(case.solution) - {seed, case.spec.scaffold}
            with tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp).resolve() / "project"
                case.materialize(root)
                yield dict(repo=PROJECTS[key].slug, change=case.spec.fix,
                           **compare(tool, root, seed, targets, (names, op)))


def summarize(rows):
    totals = {arm: {"found": sum(len(r["results"][arm]["hits"]) for r in rows),
                    "listed": sum(r["results"][arm]["listed"] for r in rows),
                    "partial": sum(r["results"][arm]["partial"] for r in rows)}
              for arm in rows[0]["results"]}
    return dict(limit=BUDGET, changes=len(rows), targets=sum(len(r["targets"]) for r in rows),
                totals=totals, rows=rows)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("repos", type=Path)
    p.add_argument("--tool", type=Path, default=IMPACT)
    p.add_argument("--transfer", action="store_true")
    args = p.parse_args()
    rows = list(run(args.tool.resolve(), args.repos.resolve(), args.transfer))
    print(json.dumps(summarize(rows), indent=2))
