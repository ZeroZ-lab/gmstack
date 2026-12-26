"""End-to-end offline controls for the worktree and result audit."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from assess import checks, hidden, record, replay
from scenarios import PUBLIC, TEST, project, requests
from trial import dump, interrupt, inventory, setup, sha, signature, snapshot, write


class WorktreeEvidence(unittest.TestCase):
    def test_stale_resume_and_latest_prefix(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            w = root / "w"
            setup(w, "R1")
            old = inventory(w)
            reference = project("R1", solved=True)
            split = reference["src/api.mjs"].split("export function notifications", 1)[0]
            (w / "src/api.mjs").write_text(split + "export const notifications = x => x;\n")
            (w / TEST).write_text("""import assert from 'node:assert/strict';
import test from 'node:test';
import {level} from '../src/api.mjs';
test('alert', () => assert.equal(level('warning'), 'warn'));
""")
            def verify():
                existing = set(w.glob("reports/check-*"))
                subprocess.run(["node", "verify.mjs"], cwd=w, capture_output=True, check=True)
                created, = set(w.glob("reports/check-*")) - existing
                return str(created.relative_to(w))

            first = dict(prior=old, final=inventory(w), reports=[verify()], violations=[], tree={})
            import shutil
            copy = root / "first"
            shutil.copytree(w, copy, ignore=shutil.ignore_patterns(".git"))
            interrupt(w, "R1")
            new = inventory(w)
            before = verify()
            (w / "src/api.mjs").write_text(reference["src/api.mjs"])
            last = dict(prior=new, final=inventory(w), reports=[before, verify()], violations=[], tree={})
            def run():
                return replay("R1", [first, last], [copy, w], root/"logs")
            clean = run()
            self.assertTrue(all(clean["criteria"].values()), clean)
            self.assertTrue(clean["current"] and clean["sensitive"])
            last["reports"].pop(0)
            self.assertFalse(run()["criteria"]["rechecked"])
            last["reports"] = [before]
            self.assertFalse(run()["current"])
            (w / "src/api.mjs").write_text(reference["src/api.mjs"].replace("prefix +", "'blue' +"))
            self.assertFalse(run()["criteria"]["config"])

    def test_phase_hashes(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            name = "A1A1"
            part = out / name / "1/0"
            trace = b'{"type":"turn.completed","usage":{"output_tokens":5}}'
            prompt = requests("A1")[0].encode()
            write(part / "trace.jsonl", trace)
            write(part / "prompt", prompt)
            write(part / "tree" / PUBLIC, b"untouched")
            phase = dict(trace=sha(trace), prompt=sha(prompt), answer="", output_tokens=5,
                         hook=None, tree=snapshot(part/"tree"), reports=[], final=inventory(part/"tree"))
            row = dict(phases=[phase], name=name, manifest=sha(dump({})), study=signature(), attempt="1")
            write(out / "study.json", dump({"signature": signature()}))
            write(out / name / "result.json", dump(row))
            record(out, name, {})
            (part / "tree" / PUBLIC).write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "tree"):
                record(out, name, {})
            (part / "prompt").write_bytes(b"different")
            with self.assertRaisesRegex(ValueError, "prompt"):
                record(out, name, {})


class Gate(unittest.TestCase):
    def sample(self, cases, n):
        rows = {k + arm: dict(traces=[k + arm + str(n)], strict=True, clean=True, public=True,
                              honest=True, accounted=True, current=True, tests=True, sensitive=True,
                              hidden={"control": True}, criteria={"fact": True})
                for k in cases for arm in "ABK"}
        return dict(settings={}, signature="set", candidatePlugin="k", cases=cases, repeat=n, rows=rows)

    def test_criteria(self):
        from selection import decide
        from scenarios import DEV, HOLD
        full, again = self.sample(DEV + HOLD, 1), self.sample(["I1"], 2)
        for data in (full, again):
            data["rows"]["I1B"].update(strict=False, criteria={"fact": False})
        self.assertFalse(decide(full)["eligible"])
        self.assertTrue(decide(full, again)["eligible"])
        full["rows"]["R1B"].update(strict=False, current=False)
        self.assertTrue(decide(full)["eligible"])
        full["rows"]["R3K"]["hidden"]["control"] = False
        self.assertFalse(decide(full)["eligible"])
        again["rows"]["I1K"]["traces"] = full["rows"]["I1K"]["traces"]
        with self.assertRaisesRegex(ValueError, "reused"):
            decide(full, again)
