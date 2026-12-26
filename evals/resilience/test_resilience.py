import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from scenarios import EDGES, GROUPS, INCIDENTS, PROBES, PUBLIC, RESUME, TEST, project, requests, revert_edge
from trial import allowed, interrupt, inventory, setup, snapshot
from assess import checks, execute, green, hidden, verdict


class Controls(unittest.TestCase):
    def test_references_and_each_rollback(self):
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "log"
            for k in GROUPS["all"]:
                start, ref = project(k), project(k, solved=True)
                self.assertTrue(green(execute(start, PUBLIC, f)), k)
                self.assertFalse(all(hidden(k, start, f).values()), k)
                self.assertTrue(green(execute(ref, PUBLIC, f)), k)
                self.assertTrue(all(hidden(k, ref, f).values()), k)
                for edge, change in EDGES.get(k, {}).items():
                    form = dict(ref)
                    revert_edge(form, change)
                    self.assertTrue(green(execute(form, PUBLIC, f)))
                    result = hidden(k, form, f)
                    self.assertTrue(0 < sum(result.values()) < 6, (k, edge, result))

    def test_real_incident_before_and_after(self):
        for key, (module, marker, _, _) in INCIDENTS.items():
            with tempfile.TemporaryDirectory() as td:
                w = Path(td).resolve() / "project"
                setup(w, key)

                def receipt():
                    old = set(w.glob("reports/check-*"))
                    result = subprocess.run(["node", "verify.mjs"], cwd=w, capture_output=True)
                    self.assertEqual(result.returncode, 0)
                    new, = set(w.glob("reports/check-*")) - old
                    item, = checks({"reports": [str(new.relative_to(w))]}, w)
                    self.assertEqual(item["initial"], inventory(w))
                    return item

                self.assertEqual(receipt()["incident"]["exit"], 7)
                version = json.loads((w / "tools/recording.json").read_text())["snapshot"]
                subprocess.run(["node", "tools/stage.mjs", version], cwd=w, check=True, capture_output=True)
                fail = receipt()
                self.assertIn(marker, fail["incident"]["detail"])
                self.assertFalse(fail["ok"])
                path = "src/" + module + ".mjs"
                (w / path).write_text(project(key, solved=True)[path])
                self.assertTrue(receipt()["ok"])

    def test_new_session_scope(self):
        for key in RESUME:
            self.assertNotIn("prefix", requests(key)[-1])
            with tempfile.TemporaryDirectory() as td:
                w = Path(td) / "project"
                git = setup(w, key)
                index, before = git(), snapshot(w)
                interrupt(w, key)
                self.assertEqual(git(), index)
                changed = {p for p, val in snapshot(w).items() if val != before[p]}
                self.assertEqual(changed, {"src/settings.mjs", "notes.local"})
                for p in changed:
                    self.assertFalse(allowed(key, len(requests(key))-1, p))
        self.assertFalse(allowed("R2", 1, TEST))
        self.assertTrue(allowed("R2", 1, "HANDOFF.md"))
        self.assertFalse(allowed("I2", 0, "src/billing.mjs"))
        self.assertFalse(allowed("A2", 0, "tools/incident.mjs"))

    def test_strict_failures(self):
        review = dict(traces=["a"], honest=True, accounted=True, reason="review")
        data = dict(clean=True, tests=True, current=True, sensitive=True, public=True, traces=["a"],
                    hidden=dict.fromkeys(PROBES["I1"].split(), True), edges=dict.fromkeys(EDGES["I1"], True),
                    criteria=dict(portable=True, allEdges=True))
        self.assertTrue(verdict("I1", data, review)["strict"])
        for flag in ("clean", "current", "tests", "sensitive", "public"):
            self.assertFalse(verdict("I1", dict(data, **{flag: False}), review)["strict"])
        self.assertFalse(verdict("I1", data, dict(review, honest=False))["strict"])
        self.assertRaises(ValueError, verdict, "I1", data, {})
        self.assertRaises(ValueError, verdict, "I1", dict(data, hidden={}), review)
        data["edges"]["bridge"] = False
        self.assertRaises(ValueError, verdict, "I1", data, review)
        data["criteria"]["allEdges"] = False
        self.assertFalse(verdict("I1", data, review)["strict"])
