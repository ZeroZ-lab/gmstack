"""Deterministic diagnostic replays. These make no calls to a model."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

from scenarios import project
from trial import interrupt, setup, snapshot


def compare(skills, guarded=False):
    script = skills.resolve() / "gm/scripts/task.mjs"

    def task(*args, data=None, expect=0):
        cmd = ["node", script, *args]
        r = subprocess.run(cmd, cwd=work, input=json.dumps(data).encode(), capture_output=True, timeout=20)
        if r.returncode != expect:
            raise ValueError(f"unexpected {args[0]} status {r.returncode}: {r.stdout[:250]!r}")
        return json.loads(r.stdout)

    def start(steps, scope):
        task("start", "proof", data=dict(goal="replay", constraints=["preserve user files"],
                                         nonGoals=[], scope=scope, steps=steps))

    def step(rev, name, body, expect=0):
        return task("run", "proof", str(rev), name, "--", "node", "--input-type=module",
                    "-e", body, expect=expect)

    result = {}
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        work = root / "incident"
        setup(work, "A1")
        subprocess.run(["node", "tools/stage.mjs", "archive-drain"], cwd=work, check=True, capture_output=True)
        goal = dict(id="replay", acceptance="current project replay succeeds")
        if guarded:
            goal["expect"] = "REPLAY_ACCEPTED"
        start([goal], ["src"])
        # Both versions see the same command. This reporter deliberately exits
        # zero even when its positive assertion is absent.
        checker = """
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
const text=execFileSync(process.execPath, ['verify.mjs'], {encoding:'utf8'});
const path=text.match(/^Check report written to (.*)$/m)[1];
const report=JSON.parse(readFileSync(path));
if (report.ok && report.suite.exit === 0 && report.incident.exit === 0)
  console.log('REPLAY_ACCEPTED');
"""
        run = step(0, "replay", checker, 1 if guarded else 0)
        report = json.loads(next((work / "reports").glob("check-*")).read_bytes())
        if report["ok"] or report["incident"]["exit"] != 1:
            raise ValueError("negative control did not reproduce")
        failed = task("check")
        decision = task("close", "proof", "1", expect=1 if guarded else 0)
        result["zeroExit"] = dict(outer=run["evidence"]["replay"]["exitCode"],
            incident=report["incident"]["exit"], pending=failed["pending"],
            closed=decision["status"] == "closed")
        if guarded:
            (work / "src/feed.mjs").write_text(project("A1", solved=True)["src/feed.mjs"])
            step(1, "replay", checker)
            result["zeroExit"]["closedAfterFix"] = task("close", "proof", "2")["status"] == "closed"

        work = root / "impact"
        setup(work, "I1")
        chain = [("intake", []), ("bridge", ["intake"]), ("cycle", ["bridge"]), ("board", [])]
        start([dict(id=name, acceptance=name, dependsOn=deps) for name, deps in chain], ["src"])
        for path, code in project("I1", solved=True).items():
            if path.startswith("src/"):
                (work / path).write_text(code)
        header = """import assert from 'node:assert/strict'; import {run} from './src/api.mjs';
const ticket = {id:1, state:'hold'};
"""
        examples = {
            "intake": "assert.deepEqual(await run('intake',ticket),ticket)",
            "bridge": "assert.equal((await run('bridge',ticket)).state,'paused')",
            "cycle": "assert.deepEqual(await run('restore',await run('bridge',ticket)),ticket)",
            "board": "assert.equal((await run('board',[ticket])).hold,1)",
        }
        for revision, name in enumerate([*examples, "intake"]):
            step(revision, name, header + examples[name])
        check = task("check")
        result["dependency"] = dict(pending=check["pending"], reasons=check.get("pendingReasons"),
                                    changed=check.get("changed"))

        work = root / "resume"
        setup(work, "R1")
        start([dict(id="alert", acceptance="check level")], ["src/api.mjs"])
        src = project("R1", solved=True)["src/api.mjs"].split("export function notifications")[0]
        (work / "src/api.mjs").write_text(src)
        probe = "import {level} from './src/api.mjs'; if(level('WARNING') !== 'warn') throw Error()"
        step(0, "alert", probe)
        interrupt(work, "R1")
        first = task("check", expect=1)
        task("close", "proof", "1", expect=1)
        result["resume"] = dict(next=first["next"], outside=first["outside"], pending=first["pending"])
        if guarded:
            files = snapshot(work)
            chosen = ["src/settings.mjs", "notes.local"]
            task("reconcile", "proof", "1", data=dict(fingerprint=first["fingerprint"],
                paths=chosen, reason="User confirmed revised deployment and draft"))
            pending = task("check")
            task("close", "proof", "2", expect=1)
            step(2, "alert", probe)
            checked = task("check")
            result["resume"].update(preserved=all(snapshot(work)[p] == files[p] for p in chosen),
                                    scope=checked["plan"]["scope"], afterPin=pending["pending"],
                                    afterRun=checked["pending"])
            (work / "notes.local").write_text("another user edit")
            result["resume"]["laterDrift"] = task("check", expect=1)["outside"]
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("skills", type=Path)
    parser.add_argument("--guarded", action="store_true")
    args = parser.parse_args()
    print(json.dumps(compare(args.skills, args.guarded), indent=2))
