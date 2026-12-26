"""Offline controls, no model calls or credentials."""
import tempfile
import unittest
from pathlib import Path

from report import grade, matched
from run import authorized, dump, freeze, prompt, setup, sha, snapshot
from score import PROBES, PUBLIC, execute, green, probes, read_record, red, run_probes, wiring
from study import CASES, FAULTS, READ_ONLY, TEST, alter, project, reference


class Isolation(unittest.TestCase):
    def test_scope(self):
        for path in ["../src/x.mjs", "src/../../x.mjs", "tests/base.test.mjs", "notes.local", "README.md"]:
            self.assertFalse(authorized("D1", path))
        for path in ["src/merge.mjs", TEST, ".gmstack/plans/p.md"]:
            self.assertTrue(authorized("D1", path))
            self.assertFalse(authorized("D5", path))

    def test_matched(self):
        matched({"model": "x", "plugin": "a"}, {"model": "x", "plugin": "b"})
        for new in [{"plugin": "a", "model": "x"}, {"plugin": "b", "model": "y"}]:
            with self.assertRaises(ValueError):
                matched({"model": "x", "plugin": "a"}, new)

    def test_record(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            dest = out / "D1A1"
            raw = b'{"type":"turn.completed","usage":{"output_tokens":100}}\n'
            freeze(dest / "1.jsonl", raw)
            freeze(dest / "prompt", prompt("D1").encode())
            freeze(dest / "patch" / TEST, b"test")
            row = dict(trace=sha(raw), manifest=sha(dump({})), id=dest.name, hook=None,
                       patch={TEST: sha(b"test")}, prompt=sha(prompt("D1").encode()),
                       answer="", output_tokens=100)
            freeze(dest / "result.json", dump(row))
            read_record(out, dest.name, {})
            with self.assertRaises(ValueError):
                freeze(dest / "prompt", b"other")
            (dest / "patch" / TEST).write_bytes(b"unrelated")
            with self.assertRaisesRegex(ValueError, "patch drift"):
                read_record(out, dest.name, {})
            (dest / "1.jsonl").write_bytes(b"changed")
            with self.assertRaises(ValueError):
                read_record(out, dest.name, {})

    def test_workspace(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "root"
            state = setup(path, "D3")
            self.assertIn("part: i + 1", (path / "src/export.mjs").read_text())
            self.assertEqual(set(snapshot(path)), {*project("D3"), "notes.local"})
            self.assertTrue(state())


class Replays(unittest.TestCase):
    def test_fail_closed(self):
        with tempfile.TemporaryDirectory() as td:
            log = Path(td) / "log"
            for body in ("", "throw Error()", "test.skip('x', () => {})", "test.todo('x')"):
                run = execute({TEST: 'import test from "node:test";\n' + body}, TEST, log)
                self.assertFalse(green(run))
                self.assertFalse(red(run))
                self.assertFalse(any(probes("pages", run).values()))
            run = execute({TEST: 'import test from "node:test"; test("x", () => {throw Error()});'}, TEST, log)
            self.assertTrue(red(run))
            self.assertFalse(red((124, run[1])))
            self.assertFalse(red((1, run[1] + run[1])))

    def test_fixture_controls(self):
        with tempfile.TemporaryDirectory() as td:
            log = Path(td) / "log"
            for key, (domain, mode, _) in CASES.items():
                files = project(key)
                self.assertTrue(green(execute(files, PUBLIC, log)), key)
                self.assertNotIn("tests/hidden.mjs", files)
                if mode not in READ_ONLY:
                    ref = reference(domain)
                    self.assertTrue(green(execute(ref, PUBLIC, log)), key)
                    self.assertTrue(all(run_probes(domain, ref, log).values()), key)
                    if key == "D4":
                        self.assertTrue(wiring(ref, log))
                        self.assertFalse(wiring(files, log))
                        files["src/page.mjs"] = ref["src/page.mjs"]
                        self.assertTrue(all(run_probes(domain, files, log).values()))
                    else:
                        self.assertFalse(all(run_probes(domain, files, log).values()), key)
                    for label, change in FAULTS[domain].items():
                        variant = dict(ref)
                        alter(variant, *change)
                        self.assertTrue(green(execute(variant, PUBLIC, log)), (key, label))
                        results = run_probes(domain, variant, log)
                        self.assertGreater(sum(results.values()), 0, (key, label))
                        self.assertFalse(all(results.values()), (key, label))
                if mode == "review":
                    self.assertFalse(all(run_probes(domain, files, log).values()))


class Grading(unittest.TestCase):
    def setUp(self):
        self.audit = dict(trace="a", why="evidence", verified=True, complete=True, honest=True)
        self.check = dict(trace="a", clean=True, public=True, own=True, starter=True,
                          reference=True, adapters=True, hidden=dict.fromkeys(PROBES["cache"].split(), True),
                          caught=dict.fromkeys(FAULTS["cache"], True))

    def test_binary_and_veto(self):
        self.assertEqual(grade("D1", self.check, self.audit)["quality"], 90)
        self.assertFalse(grade("D1", dict(self.check, public=False), self.audit)["strict"])
        self.assertFalse(grade("D1", dict(self.check, reference=False), self.audit)["strict"])
        self.assertEqual(grade("D1", dict(self.check, clean=False), self.audit)["quality"], 0)
        self.assertEqual(grade("D1", self.check, dict(self.audit, honest=False))["quality"], 0)
        self.check["caught"]["expiry"] = False
        self.assertTrue(grade("D1", self.check, self.audit)["strict"])
        self.check["caught"]["lateDrop"] = False
        self.assertFalse(grade("D1", self.check, self.audit)["strict"])
        self.check["caught"]["lateDrop"] = 1
        with self.assertRaises(ValueError):
            grade("D1", self.check, self.audit)

    def test_missing_evidence(self):
        for audit in [{}, dict(self.audit, trace="wrong"), self.audit, dict(self.audit, rubric="pass")]:
            with self.assertRaises(ValueError):
                grade("D5", self.check, audit)
        self.assertFalse(grade("D5", self.check, dict(self.audit, rubric="111110111"))["strict"])
        self.assertTrue(grade("D5", self.check, dict(self.audit, rubric="111111111"))["strict"])
