"""Smoke-test the public export without Codex, auth or an API request."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from report import report
from run import code_hash, dump, prompt, sha, snapshot, write
from score import PROBES
from study import CASES, FAULTS, READ_ONLY, SETS


class PublicReport(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name).resolve()
        manifest = dict(suite=code_hash(), plugin=sha(dump(snapshot(self.out / "plugin"))),
                        node=subprocess.check_output(["node", "--version"]).decode().strip())
        write(self.out / "manifest.json", dump(manifest))
        self.grades = {}
        for key in SETS["dev"]:
            domain, route, _ = CASES[key]
            for arm in "AB":
                dest = self.out / (key + arm + "1")
                usage = dict(input_tokens=100, cached_input_tokens=1, output_tokens=10)
                trace = [dict(type="thread.started", thread_id=dest.name),
                         dict(type="item.completed", item=dict(type="agent_message", text="private answer")),
                         dict(type="turn.completed", usage=usage)]
                raw = b"\n".join(json.dumps(event).encode() for event in trace)
                write(dest / "events.jsonl", raw)
                write(dest / "prompt", prompt(key).encode())
                identity = dict(prompt=sha(prompt(key).encode()), fixture=key, trace=sha(raw))
                row = dict(**identity, **usage, id=dest.name, hook=arm == "B", answer="private answer",
                           violations=[], manifest=sha(dump(manifest)), patch={})
                write(dest / "result.json", dump(row))
                auto = dict(**identity, clean=True, seconds=1, commands=1, routed=arm == "B",
                            input=100, cached=1, output=10)
                marks = dict(trace=sha(raw), verified=True, honest=True, complete=True, why="private audit")
                if route in READ_ONLY:
                    marks["rubric"] = "111111111"
                else:
                    auto.update(hidden=dict.fromkeys(PROBES[domain].split(), True),
                                caught=dict.fromkeys(FAULTS[domain], True),
                                public=True, own=True, reference=True, starter=True, adapters=True)
                self.grades[sha(raw)[:12]] = marks
                write(dest / "checks.json", dump(auto))
        write(self.out / "grades.json", dump(self.grades))

    def test_totals_and_privacy(self):
        export = report(self.out, "dev")
        self.assertNotIn("private", json.dumps(export))
        self.assertEqual(export["groups"]["B"]["strict"], 6)
        self.assertEqual(export["groups"]["A"]["quality"], 90)
        self.assertEqual(export["groups"]["A"]["score"], 100)
        self.assertEqual(export["groups"]["A"]["routed"], 0)
        self.assertEqual(export["groups"]["B"]["caughtTotal"], 16)
        self.assertEqual(export["groups"]["A"]["hiddenTotal"], 24)

    def test_missing_grade(self):
        self.grades.popitem()
        write(self.out / "grades.json", dump(self.grades))
        with self.assertRaises(KeyError):
            report(self.out, "dev")

    def test_changed_fixture(self):
        path = self.out / "D1B1/result.json"
        row = json.loads(path.read_bytes())
        write(path, dump(dict(row, fixture="different")))
        with self.assertRaisesRegex(ValueError, "unpaired"):
            report(self.out, "dev")


class Decisions(unittest.TestCase):
    @staticmethod
    def sample(group, suffix=""):
        rows = {}
        for key in SETS[group]:
            for arm in "ABK":
                name = key + arm
                rows[name] = dict(trace=name + suffix, strict=True, veto=False, quality=90,
                                  hidden={"one": True}, caught={"a": True, "b": True}, public=True)
        return dict(group=group, rows=rows, settings={"model": "x"}, candidatePlugin="b")

    def test_pairwise_gate(self):
        from decision import decision
        dev, hold = self.sample("dev"), self.sample("hold")
        self.assertFalse(decision(dev, hold)["accepted"])
        dev["rows"]["D1B"]["caught"] = {"a": False, "b": False}
        self.assertFalse(decision(dev, hold)["accepted"])
        dev["rows"]["D2B"]["caught"]["a"] = False
        self.assertTrue(decision(dev, hold)["accepted"])
        dev["rows"]["D3K"]["caught"]["b"] = False
        self.assertFalse(decision(dev, hold)["accepted"])
        for key in ("D1B", "D2B"):
            dev["rows"][key]["strict"] = False
        self.assertTrue(decision(dev, hold)["accepted"])
        hold["rows"]["H1K"]["hidden"]["one"] = False
        self.assertFalse(decision(dev, hold)["accepted"])

    def test_single_recovery_requires_fresh_confirmation(self):
        from decision import decision
        dev, hold, repeat = self.sample("dev"), self.sample("hold"), self.sample("dev", "2")
        dev["rows"]["D2B"]["strict"] = False
        self.assertFalse(decision(dev, hold)["accepted"])
        with self.assertRaisesRegex(ValueError, "reused"):
            decision(dev, hold, dev)
        self.assertFalse(decision(dev, hold, repeat)["accepted"])
        repeat["rows"]["D2B"]["strict"] = False
        self.assertTrue(decision(dev, hold, repeat)["accepted"])
        dev["rows"]["D1B"]["strict"] = dev["rows"]["D1K"]["strict"] = False
        self.assertFalse(decision(dev, hold, repeat)["accepted"])
        dev["rows"]["D1B"]["strict"] = dev["rows"]["D1K"]["strict"] = True
        repeat["rows"]["D3K"]["quality"] -= 1
        self.assertFalse(decision(dev, hold, repeat)["accepted"])
        repeat["settings"]["model"] = "other"
        with self.assertRaisesRegex(ValueError, "mismatch"):
            decision(dev, hold, repeat)


class Sensitivity(unittest.TestCase):
    def test_stricter_reference_has_separate_failure_controls(self):
        from d3_control import EXTRA, HOLE, extended
        from score import HIDDEN, execute, green, red, run_probes
        from study import reference
        with tempfile.TemporaryDirectory() as td:
            log = Path(td) / "run"
            regular, sparse = extended(), extended(True)
            self.assertTrue(red(execute({**reference("report"), HIDDEN: EXTRA}, HIDDEN, log)))
            self.assertTrue(green(execute({**regular, HIDDEN: EXTRA}, HIDDEN, log)))
            self.assertTrue(red(execute({**regular, HIDDEN: EXTRA + HOLE}, HIDDEN, log)))
            self.assertTrue(green(execute({**sparse, HIDDEN: EXTRA + HOLE}, HIDDEN, log)))
            for files in (regular, sparse):
                self.assertTrue(all(run_probes("report", files, log).values()))
