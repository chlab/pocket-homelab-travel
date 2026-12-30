"""No network or daemon needed. Exercise the real SQLite and rollout state."""
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import call, patch

import rollout as r


class RolloutTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(temp.name)
        Path("data").mkdir()
        db = sqlite3.connect(r.DB)
        self.addCleanup(db.close)
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("CREATE TABLE schema_migrations(name TEXT PRIMARY KEY)")
        db.execute("INSERT INTO schema_migrations VALUES ('0014')")
        db.commit()
        for name, result in [
            ("current", {"Image": "id", "Config": {"Labels": {}, "Image": "old"}}),
            ("head", "a"*40), ("candidate", "new"), ("preflight", ["0014"]),
            ("run", '{"status":"ok","version":"' + "a"*40 + '"}'),
            ("inspect", {"Id": "id"}), ("switch", None),
        ]:
            stub = patch.object(r, name, return_value=result)
            stub.start()
            self.addCleanup(stub.stop)

    def test_success_with_wal_snapshot(self):
        r.deploy()
        self.assertEqual(r.migrations(Path(".before-deploy.db")), ["0014"])
        self.assertEqual(r.PREVIOUS.read_text().strip(), "old")
        self.assertFalse(r.PAUSE.exists())
        r.switch.assert_called_once_with("new")

    def test_unchanged(self):
        r.current.return_value["Config"]["Labels"]["org.opencontainers.image.revision"] = "a"*40
        r.deploy()
        r.candidate.assert_not_called()

    def test_unpublished(self):
        r.candidate.return_value = None
        r.deploy()
        r.switch.assert_not_called()

    def test_stale(self):
        r.head.side_effect = ["a"*40, "b"*40]
        r.deploy()
        r.switch.assert_not_called()

    def test_bad_candidate(self):
        r.preflight.side_effect = RuntimeError()
        with self.assertRaises(RuntimeError):
            r.deploy()
        r.switch.assert_not_called()

    def test_rollback_and_pause(self):
        r.switch.side_effect = [RuntimeError(), None]
        with self.assertRaises(RuntimeError):
            r.deploy()
        with self.assertRaisesRegex(RuntimeError, "Paused"):
            r.deploy()
        self.assertEqual(r.switch.call_args_list, [call("new"), call("old")])

    def test_no_blind_downgrade(self):
        r.preflight.return_value = ["0014", "0015"]
        r.switch.side_effect = RuntimeError()
        with self.assertRaises(RuntimeError):
            r.deploy()
        self.assertTrue(r.PAUSE.exists())
        r.switch.assert_called_once_with("new")

    def test_wrong_live_version(self):
        r.run.return_value = '{"status":"ok","version":"wrong"}'
        with self.assertRaisesRegex(RuntimeError, "version"):
            r.deploy()
        self.assertEqual(r.switch.call_args_list, [call("new"), call("old")])
        self.assertTrue(r.PAUSE.exists())

    def test_removed_migration(self):
        r.preflight.return_value = []
        with self.assertRaisesRegex(RuntimeError, "removed"):
            r.deploy()
        r.switch.assert_not_called()

    def test_initial_manual_image_without_labels(self):
        r.current.return_value["Config"]["Labels"] = None
        r.deploy()
        r.switch.assert_called_once_with("new")


class PullTests(unittest.TestCase):
    def pull(self, error="", revision="a", digests=None):
        fake = {"Architecture": "amd64", "Config": {"Labels": {
            "org.opencontainers.image.revision": revision*40}},
            "RepoDigests": digests if digests is not None else [r.IMAGE+"@sha256:"+"b"*64]}
        with patch.object(r, "inspect", return_value=fake), patch.object(r.subprocess, "run") as pull:
            pull.return_value.returncode = int(bool(error))
            pull.return_value.stderr = error
            result = r.candidate("a"*40)
            self.assertEqual(pull.call_args.args[0][-1], r.IMAGE+":"+"a"*40)
            return result

    def test_pull_exact_commit(self):
        self.assertEqual(self.pull(), r.IMAGE+"@sha256:"+"b"*64)

    def test_missing_or_denied(self):
        self.assertIsNone(self.pull(error="manifest unknown"))
        with self.assertRaises(RuntimeError):
            self.pull(error="unauthorized")

    def test_wrong_label_or_registry(self):
        with self.assertRaises(RuntimeError):
            self.pull(revision="c")
        with self.assertRaises(RuntimeError):
            self.pull(digests=["other@sha256:"+"d"*64])
