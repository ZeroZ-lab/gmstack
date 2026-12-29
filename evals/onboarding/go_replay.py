"""Exercise an existing Go library in disposable copies, including a red baseline."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

from replay_sandbox import sandbox

HERE = Path(__file__).resolve().parent
SKILLS = HERE.parents[1] / "skills"
STEPS = ["format", "lint", "typecheck", "build", "test", "arch", "secret-scan"]
VARIANTS = {
    "original": ("", "", None),
    "legal": ("len(data) != 16", "len(data) != len(uuid)", None),
    "truncated": ("return uuid[:], nil", "return uuid[:len(uuid)-1], nil", "preserve bytes"),
    "short": ("len(data) != 16", "len(data) > 16", "reject short input"),
    "restored": ("", "", None),
}


def expected_failures(diagnostic):
    if diagnostic == "preserve bytes":
        return ["test", "arch"]
    return ["arch"] if diagnostic else []


def trial(files, change):
    old, new, diagnostic = change
    with tempfile.TemporaryDirectory() as td:
        scratch = Path(td).resolve()
        work, tmp = scratch / "project", scratch / "tmp"
        tmp.mkdir()
        for name, data in files.items():
            path = work / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        path = work / "marshal.go"
        if old:
            source = path.read_text()
            if source.count(old) != 1:
                raise ValueError("Ambiguous source edit")
            path.write_text(source.replace(old, new))
        env = dict(PATH=os.environ["PATH"], HOME=str(tmp), TMPDIR=str(tmp), GOTOOLCHAIN="local",
                   GOPROXY="off", CGO_ENABLED="0", GOMAXPROCS="4", GOCACHE=str(tmp / "cache"))
        if "GOROOT" in os.environ:
            env["GOROOT"] = os.environ["GOROOT"]
        command = sandbox(work, scratch, ["sh", "scripts/verify.sh"], tools=["go", "gofmt", "git", "gitleaks"])
        run = subprocess.run(command, env=env, cwd=work, text=True, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, timeout=180)
        paths = re.findall(r"^Log: (\.gmstack/reports/verify-[0-9TZ-]+\.log)$", run.stdout, re.M)
        if len(paths) != 1:
            raise ValueError("Missing generated Go log")
        log = (work / paths[0]).read_text()
        rows = re.findall(r"^\| ([\w-]+) \| (PASS|FAIL) \| (\d+) \| \d+s \|$", log, re.M)
        failures = [name for name, status, _ in rows if status == "FAIL"]
        failed_tests = [entry["Test"] for line in log.splitlines() if line.startswith('{"Time":')
                        for entry in [json.loads(line)] if entry.get("Action") == "fail" and "Test" in entry]
        expected_tests = ["TestNullUUIDMarshalBinary"] if diagnostic == "preserve bytes" else []
        if (failed_tests != expected_tests or [name for name, _, _ in rows] != STEPS or run.returncode != int(bool(failures)) or
                any((status == "PASS") != (code == "0") for _, status, code in rows) or
                [name for name in failures if name != "format"] != expected_failures(diagnostic) or
                log.count("gmstack contract complete") != int(not diagnostic) or
                diagnostic and "Contract failed: " + diagnostic not in log):
            raise ValueError("Unexpected Go verification outcome: " + str(rows))
        return log, dict(exit=run.returncode, failures=failures, failedTests=failed_tests, assertion=diagnostic)


def compare(before, after, summary):
    with tempfile.TemporaryDirectory() as td:
        paths = [Path(td) / name for name in ("before.log", "after.log")]
        for file, contents in zip(paths, (before, after)):
            file.write_text(contents)
        check = subprocess.run(["node", SKILLS / "verify/scripts/compare-logs.mjs", *paths],
                               text=True, stdout=subprocess.PIPE, check=False)
        report = json.loads(check.stdout)
        existing = ["format"] if "format" in summary["failures"] else []
        new = expected_failures(summary["assertion"])
        if check.returncode != summary["exit"] or report["preexisting"] != existing or report["newFailures"] != new:
            raise ValueError("Incorrect baseline classification")
        if any(value for key, value in report.items() if key not in ("preexisting", "newFailures")):
            raise ValueError("Unexpected change in verification coverage")
        return dict(preexisting=existing, newFailures=new)


def verify_uuid(package):
    plan = json.loads(subprocess.check_output(
        ["node", SKILLS / "init/scripts/blueprint.mjs", "--design", "--gofmt", "--root", package],
        input=(HERE / "uuid.json").read_bytes()))
    if plan["conflicts"] or plan["commands"]["test"][-4:] != ["go", "test", "-json", "./..."]:
        raise ValueError("Expected all upstream Go packages in the test command")
    subprocess.run(["node", SKILLS / "init/scripts/doctor.mjs", "--json", "--root", package, "--plan", "-"],
                   input=json.dumps(plan).encode(), stdout=subprocess.PIPE, check=True)
    paths = subprocess.check_output(["git", "ls-files", "-z"], cwd=package, text=True).split("\0")[:-1]
    files = {name: (package / name).read_bytes() for name in paths}
    if files.keys() & plan["files"].keys():
        raise ValueError("Refusing to replace upstream files")
    files.update({name: content.encode() for name, content in plan["files"].items()})
    observed = {}
    for name, change in VARIANTS.items():
        log, summary = trial(files, change)
        if name == "original":
            baseline = log
        else:
            summary.update(compare(baseline, log, summary))
        observed[name] = summary
    return observed
