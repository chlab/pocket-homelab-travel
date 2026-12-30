"""No network or daemon needed. Exercise the real SQLite and rollout state."""
import json
import subprocess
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
    def setUp(self):
        self.digest = "sha256:" + "b"*64
        self.ref = r.IMAGE + "@" + self.digest
        self.sha = "a"*40
        self.subject = {"name": r.IMAGE, "digest": {"sha256": "b"*64}}
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        (Path(tmp.name)/"github-token").write_text("test-only")
        env = patch.dict(os.environ, CREDENTIALS_DIRECTORY=tmp.name)
        env.start()
        self.addCleanup(env.stop)
        for obj, name in [(r, "run"), (r.subprocess, "check_output"), (r.subprocess, "run")]:
            stub = patch.object(obj, name)
            stub.start()
            self.addCleanup(stub.stop)
        self.check_output = r.subprocess.check_output
        self.run_metadata = r.subprocess.run
        self.pull_image = r.run
        self.run_metadata.return_value.returncode = 0
        self.run_metadata.return_value.stdout = json.dumps({"digest": self.digest})
        self.check_output.return_value = self.bundle()
        self.info = {"Architecture": "amd64", "Config": {"Labels": {
            "org.opencontainers.image.revision": self.sha}}, "RepoDigests": [self.ref]}
        stub = patch.object(r, "inspect", return_value=self.info)
        self.inspect = stub.start()
        self.addCleanup(stub.stop)

    def bundle(self):
        return json.dumps([{"verificationResult": {"statement": {"subject": [self.subject]}}}])

    def test_policy_and_order(self):
        self.pull_image.side_effect = lambda *a, **kw: self.check_output.assert_called_once()
        self.assertEqual(r.candidate(self.sha), self.ref)
        self.assertEqual(self.run_metadata.call_args.args[0][-1], r.IMAGE+":"+self.sha)
        cmd = self.check_output.call_args.args[0]
        self.assertIn("oci://"+self.ref, cmd)
        self.assertIn("--deny-self-hosted-runners", cmd)
        for flag, value in {
            "--repo": r.REPO, "--source-ref": "refs/heads/main", "--source-digest": self.sha,
            "--cert-identity": "https://github.com/"+r.REPO+"/.github/workflows/ci.yml@refs/heads/main",
            "--cert-oidc-issuer": "https://token.actions.githubusercontent.com",
            "--predicate-type": "https://slsa.dev/provenance/v1",
        }.items():
            self.assertEqual(cmd[cmd.index(flag)+1], value)
        self.assertNotIn("test-only", cmd)
        self.pull_image.assert_called_once_with("docker", "pull", "--platform", "linux/amd64",
                                                self.ref, timeout=300)
        self.inspect.assert_called_once_with("image", self.ref)

    def test_missing_or_denied(self):
        self.run_metadata.return_value.returncode = 1
        self.run_metadata.return_value.stderr = "manifest unknown"
        self.assertIsNone(r.candidate(self.sha))
        self.run_metadata.return_value.stderr = "unauthorized"
        with self.assertRaises(RuntimeError):
            r.candidate(self.sha)
        self.check_output.assert_not_called()
        self.pull_image.assert_not_called()

    def test_bad_digest(self):
        self.run_metadata.return_value.stdout = '{"digest":"latest"}'
        with self.assertRaises(RuntimeError):
            r.candidate(self.sha)
        self.check_output.assert_not_called()
        self.pull_image.assert_not_called()

    def test_verifier_failure(self):
        for error in [subprocess.CalledProcessError(1, "gh"), subprocess.TimeoutExpired("gh", 120),
                      FileNotFoundError("gh")]:
            self.check_output.side_effect = error
            with self.assertRaises(type(error)):
                r.candidate(self.sha)
        self.pull_image.assert_not_called()

    def test_missing_or_wrong_subject(self):
        self.subject["name"] = "wrong"
        wrong_name = self.bundle()
        self.subject.update(name=r.IMAGE, digest={"sha256": "c"*64})
        for response in ["[]", wrong_name, self.bundle(), "bad json"]:
            self.check_output.return_value = response
            with self.assertRaises((RuntimeError, ValueError)):
                r.candidate(self.sha)
        self.pull_image.assert_not_called()

    def test_wrong_label_or_digest_after_pull(self):
        self.info["Config"]["Labels"]["org.opencontainers.image.revision"] = "c"*40
        with self.assertRaises(RuntimeError):
            r.candidate(self.sha)
        self.info["Config"]["Labels"]["org.opencontainers.image.revision"] = self.sha
        self.info["RepoDigests"] = ["other@"+self.digest]
        with self.assertRaises(RuntimeError):
            r.candidate(self.sha)
