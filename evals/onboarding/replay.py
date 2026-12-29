"""Read pinned project metadata and exercise generated public API checks offline."""
import argparse
import json
import os
import re
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "grid"))
from replay_sandbox import sandbox

INIT = HERE.parents[1] / "skills/init/scripts"
PROJECTS = {
    "is-stream": ("7a154e620ac1c4fabacf92af64d60e6083c6a8d1", "javascript", ["node-version: 18", "node-version: 23"]),
    "type-fest": ("3e079170b4a928a045d02d10af7a1c5c8c044f2c", "typescript", ["node-version: 26"]),
    "itsdangerous": ("672971d66a2ef9f85151e53283113f33d642dabd", "python", ["python: 3.10", "python: pypy-3.11"]),
    "uuid": ("2d3c2a9cc518326daf99a383f07c4d3c44317e4d", "go", ["go-version: [1.19, 1.20.x, 1.21]"]),
}


def inspect(folder):
    result = {}
    for name, (revision, stack, expected) in PROJECTS.items():
        directory = folder / name
        def git(*args):
            return subprocess.check_output(["git", "--no-optional-locks", "-c", "core.fsmonitor=false", *args],
                                           cwd=directory, text=True).strip()
        if git("rev-parse", "HEAD") != revision or git("status", "--porcelain"):
            raise ValueError("Expected clean pinned checkout: " + name)
        report = json.loads(subprocess.check_output(["node", INIT / "doctor.mjs", "--json", "--root", directory]))
        if report["stacks"] != [stack] or not all(any(row.endswith(hint) for row in report["ci"]) for hint in expected):
            raise ValueError("Missing stack or runtime hints for " + name)
        if name == "type-fest" and "types-only root" not in report["detected"]:
            raise ValueError("Missing type-only root export")
        if git("status", "--porcelain"):
            raise ValueError("Inspector changed " + name)
        result[name] = {key: report[key] for key in ("stacks", "runtime", "ci", "detected")}
    return result


def tuple_result(work, output, diagnostic):
    # Verify the compiler actually consumed both sides of the public API.
    inputs = {work / line for line in output.splitlines() if line.endswith(".ts")}
    for path in (".gmstack/tuple.ts", "index.d.ts", "source/non-empty-tuple.d.ts"):
        if work / path not in inputs:
            raise ValueError("Compiler did not load " + path)
    expected = []
    if diagnostic:
        lines = (HERE / "tuple.ts").read_text().splitlines()
        expected = [str(i) for i, line in enumerate(lines, 1) if line.startswith("type " + diagnostic + " ")]
        if len(expected) != 1:
            raise ValueError("Expected one tuple assertion")
    rows = re.findall(r"^\.gmstack/tuple\.ts\((\d+),\d+\): error TS2344:", output, re.M)
    return rows == expected and output.count("error TS") == len(expected)


def contracts(package, definition, paths, target, variants, deps=None):
    plan = json.loads(subprocess.check_output(["node", INIT / "blueprint.mjs", "--design", "--root", package],
                                              input=(HERE / definition).read_bytes()))
    python = plan["project"]["stack"] == "python"
    expected = ["env", "PYTHONPATH=src", "python", "-m", "pytest"] if python else ["npm", "run", "test"]
    if plan["conflicts"] or plan["commands"]["test"] != expected:
        raise ValueError("Unexpected upstream test entry or file conflict")
    if python and "--no-fix" not in plan["commands"]["lint"]:
        raise ValueError("Ruff must override the project's rewriting configuration")
    names = subprocess.check_output(["git", "ls-files", "-z", "--", *paths], cwd=package, text=True).split("\0")[:-1]
    files = {name: (package / name).read_bytes() for name in names}
    files.update({path: content.encode() for path, content in plan["files"].items()})
    if deps:
        if not any("compile-time" in item for item in plan["review"]):
            raise ValueError("Missing advice on testing type declarations")
        files[".gmstack/tuple.ts"] = (HERE / "tuple.ts").read_bytes()
    source = files[target].decode()
    observed = {}
    for label, (old, new, diagnostic) in variants.items():
        if old and source.count(old) != 1:
            raise ValueError("Ambiguous edit: " + label)
        with tempfile.TemporaryDirectory() as td:
            work, tmp = Path(td).resolve() / "project", Path(td).resolve() / "tmp"
            tmp.mkdir()
            for path, content in files.items():
                file = work / path
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(content)
            if old:
                (work / target).write_text(source.replace(old, new))
            if deps:
                for tool in ("typescript", "tagged-tag"):
                    shutil.copytree(deps / tool, work / "node_modules" / tool)
            command = sandbox(work, tmp, ["sh", "scripts/architecture.sh"], tools=["python" if python else "node"])
            env = dict(PATH=os.environ["PATH"], HOME=str(tmp), TMPDIR=str(tmp), PYTHONDONTWRITEBYTECODE="1",
                       PYTHONNOUSERSITE="1", PYTHONUTF8="1")
            trial = subprocess.run(command, cwd=work, text=True, timeout=90, stdout=subprocess.PIPE,
                                   stderr=subprocess.STDOUT, env=env)
            if deps:
                matched = tuple_result(work, trial.stdout, diagnostic)
            else:
                matched = (trial.stdout.count("gmstack contract complete") == 2 - int(bool(diagnostic))
                           and (not diagnostic or "Contract failed: " + diagnostic in trial.stdout))
            # The pinned compiler returns 2 on a rejected type assertion.
            expected_exit = (2 if deps else 1) if diagnostic else 0
            if trial.returncode != expected_exit or not matched:
                raise ValueError(f"{definition} {label} unexpected exit {trial.returncode} or output: {trial.stdout[:400]}")
            observed[label] = {"exit": trial.returncode, "assertion": diagnostic}
    return observed


def streams(package):
    return contracts(package, "streams.json", ["package.json", "index.js"], "index.js", {
        "original": ("", "", None),
        "legal": ("stream !== null", "null !== stream", None),
        "duplex": ("&& isReadableStream(stream, options)", "|| isReadableStream(stream, options)", "one-way input"),
        "closed": ("isStream(stream, {checkOpen = true}", "isStream(stream, {checkOpen = false}", "closed by default"),
        "restored": ("", "", None),
    })


def text_bytes(package):
    return contracts(package, "text.json", ["src/itsdangerous"], "src/itsdangerous/encoding.py", {
        "original": ("", "", None),
        "legal": ("s.encode(encoding, errors)", "s.encode(encoding=encoding, errors=errors)", None),
        "encoding": ('encoding: str = "utf-8"', 'encoding: str = "latin-1"', "UTF-8 text"),
        "trim": ("    return s\n", "    return s.rstrip()\n", "binary whitespace"),
        "restored": ("", "", None),
    })


def tuples(package, deps):
    for name, version in (("typescript", "6.0.3"), ("tagged-tag", "1.0.0")):
        info = json.loads((deps / name / "package.json").read_bytes())
        if info.get("name") != name or info.get("version") != version:
            raise ValueError(f"Expected {name}@{version}")
    original = "readonly [T, ...T[]]"
    return contracts(package, "tuple.json", ["package.json", "index.d.ts", "source"], "source/non-empty-tuple.d.ts", {
        "original": ("", "", None),
        "legal": (original, "readonly [first: T, ...rest: T[]]", None),
        "empty": (original, "readonly T[]", "RejectsEmpty"),
        "writable": (original, "[T, ...T[]]", "RejectsWrite"),
        "restored": ("", "", None),
    }, deps)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkouts", type=Path)
    parser.add_argument("--go", action="store_true", help="also run the Go pipeline and compare its full logs")
    parser.add_argument("--ts-deps", type=Path, help="node_modules with TypeScript and tagged-tag for the tuple check")
    args = parser.parse_args()
    folder = args.checkouts.resolve()
    results = dict(projects=inspect(folder), javascript=streams(folder / "is-stream"),
                   python=text_bytes(folder / "itsdangerous"))
    if args.ts_deps:
        results["typescript"] = tuples(folder / "type-fest", args.ts_deps.resolve())
    if args.go:
        from go_replay import verify_uuid
        results["go"] = verify_uuid(folder / "uuid")
    print(json.dumps(results, indent=2))
