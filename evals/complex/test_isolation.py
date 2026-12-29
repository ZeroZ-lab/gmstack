"""Offline replay must use a sandbox even for red/green controls."""
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from run import ROOT, RESOLVER_HOOK, verify_hook_files
from score import execute, green
from replay_sandbox import sandbox


class ReplayIsolation(unittest.TestCase):
    def test_resolver_hook_snapshot(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in RESOLVER_HOOK:
                file = Path(folder) / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes((ROOT / name).read_bytes())
            verify_hook_files(Path(folder))
            for name in ("hooks/playbooks.mjs", "skills/gm/scripts/check-playbooks.mjs", "hooks/session-start.sh"):
                file = Path(folder) / name
                file.write_text("changed")
                with self.assertRaisesRegex(ValueError, "unreviewed"):
                    verify_hook_files(Path(folder))
                file.write_bytes((ROOT / name).read_bytes())

    def test_missing_linux_sandbox_stops_replay(self):
        with patch("replay_sandbox.sys.platform", "linux"), patch("replay_sandbox.shutil.which", return_value=None):
            with self.assertRaisesRegex(RuntimeError, "bubblewrap"):
                sandbox(ROOT, ROOT, ["node"])

    def test_scratch_only(self):
        body = """
import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("scratch", () => {
  writeFileSync(join(tmpdir(), "scratch"), "ok");
  assert.throws(() => writeFileSync("source.txt", "changed"));
});
"""
        with tempfile.TemporaryDirectory() as folder:
            result = execute({"check.mjs": body, "source.txt": "initial"}, "check.mjs", Path(folder) / "log")
            self.assertTrue(green(result), result)

    def test_no_host_network(self):
        import socket
        with socket.socket() as listener, tempfile.TemporaryDirectory() as folder:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            port = listener.getsockname()[1]
            body = f"""
import test from "node:test";
import assert from "node:assert/strict";
import {{ connect }} from "node:net";
import {{ once }} from "node:events";
test("isolated", async () => {{
  const socket = connect({port}, "127.0.0.1");
  try {{ await assert.rejects(once(socket, "connect")); }}
  finally {{ socket.destroy(); }}
}});
"""
            result = execute({"check.mjs": body}, "check.mjs", Path(folder) / "log")
            self.assertTrue(green(result), result)
