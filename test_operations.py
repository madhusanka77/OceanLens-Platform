"""Local security, monitoring and snapshot safeguards. No network or Docker required."""

import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from backend import operations
from deploy import stack


class AccessTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.state.login_hash = hashlib.sha256(b"test-only").hexdigest()
        app.state.read_only = False
        app.middleware("http")(operations.gate)
        app.get("/health")(lambda: {"status": "ok"})
        app.get("/ready")(operations.ready)
        app.get("/api/events")(lambda: {"status": "ok"})
        app.post("/api/sync")(lambda: {"status": "ok"})
        self.app = app
        self.client = TestClient(app, base_url="http://127.0.0.1:8090")
        self.auth = ("oceanlens", "test-only")
        self.addCleanup(self.client.close)

    def test_challenge(self):
        for header in ["", "Basic ###", "Basic YWJj", "Bearer x", "Basic " + "x" * 515]:
            r = self.client.get("/session", headers={"Authorization": header})
            self.assertEqual(r.status_code, 401)
            self.assertIn("Basic", r.headers["www-authenticate"])
        for bad in [("oceanlens", "bad"), ("admin", "test-only")]:
            self.assertEqual(self.client.get("/session", auth=bad).status_code, 401)
        self.assertEqual(self.client.get("/session", auth=self.auth).status_code, 204)
        self.assertEqual(self.client.get("/api/events").status_code, 401)
        self.assertEqual(self.client.get("/health").status_code, 200)

    def test_origin_and_port(self):
        for headers in [
            {"Origin": "https://example.org"},
            {"Origin": "http://127.0.0.1:8089"},
            {"Sec-Fetch-Site": "cross-site"},
        ]:
            self.assertEqual(
                self.client.post("/api/sync", auth=self.auth, headers=headers).status_code, 403
            )
        self.assertEqual(
            self.client.post(
                "/api/sync", auth=self.auth, headers={"Origin": "http://127.0.0.1:8090"}
            ).status_code,
            200,
        )

    def test_read_only(self):
        self.app.state.read_only = True
        self.assertEqual(self.client.post("/api/sync", auth=self.auth).status_code, 403)
        self.assertEqual(
            self.client.get("/api/events?source=live", auth=self.auth).status_code, 403
        )
        self.assertEqual(
            self.client.get("/api/events?source=sample", auth=self.auth).status_code, 200
        )

    def test_logs(self):
        with self.assertLogs("uvicorn.error", level="INFO") as logs:
            self.client.get("/api/events?name=sensitive", auth=self.auth)
        self.assertIn("route=/api/events", logs.output[0])
        self.assertNotIn("sensitive", str(logs.output))
        self.assertNotIn("test-only", str(logs.output))

    def test_readiness(self):
        with patch.object(
            operations.database, "connect", side_effect=RuntimeError("private db secret")
        ):
            r = self.client.get("/ready")
            self.assertEqual(r.status_code, 503)
            self.assertNotIn("secret", r.text)
        with patch.object(operations.database, "connect"):
            self.assertEqual(self.client.get("/ready").json()["status"], "ready")


class DatabaseStartup(unittest.TestCase):
    def test_skip_socket_only_server(self):
        waiting = stack.subprocess.CalledProcessError(2, "pg_isready")
        with (
            patch.object(stack, "compose", side_effect=[waiting, None]) as probe,
            patch.object(stack, "sql", return_value="1") as sql,
            patch.object(stack.time, "sleep") as sleep,
        ):
            stack.wait_db()
        self.assertEqual(probe.call_count, 2)
        self.assertEqual(probe.call_args.args[:7], (
            "exec", "-T", "db", "pg_isready", "-q", "-h", "127.0.0.1"
        ))
        sql.assert_called_once_with("SELECT 1;")
        sleep.assert_called_once_with(2)

    def test_recheck_after_sql_connection_failure(self):
        disconnected = stack.subprocess.CalledProcessError(2, "psql")
        with (
            patch.object(stack, "compose") as probe,
            patch.object(stack, "sql", side_effect=[disconnected, "1"]),
            patch.object(stack.time, "sleep"),
        ):
            stack.wait_db()
        self.assertEqual(probe.call_count, 2)

    def test_timeout_does_not_accept_socket(self):
        waiting = stack.subprocess.CalledProcessError(2, "pg_isready")
        with (
            patch.object(stack, "compose", side_effect=waiting),
            patch.object(stack, "sql") as sql,
            patch.object(stack.time, "sleep"),
        ):
            with self.assertRaisesRegex(RuntimeError, "PostGIS is unavailable"):
                stack.wait_db()
        sql.assert_not_called()


class LocalFiles(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        changes = patch.multiple(
            stack,
            ROOT=self.root,
            PRIVATE=self.root / ".oceanlens-private",
            BACKUPS=self.root / "backups",
        )
        changes.start()
        self.addCleanup(changes.stop)

    def test_idempotent_setup(self):
        for name in (".env", ".env.postgis"):
            (self.root / name).write_text("preserve")
        key = stack.setup()
        pwd = stack.read_password()
        self.assertEqual(stack.setup(), key)
        self.assertEqual(stack.read_password(), pwd)
        self.assertNotIn(pwd, (stack.PRIVATE / "runtime.env").read_text())
        for name in (".env", ".env.postgis"):
            self.assertEqual((self.root / name).read_text(), "preserve")

    def test_existing_volume(self):
        with patch.object(stack.subprocess, "check_output", return_value="oceanlens_ocean_data\n"):
            with self.assertRaisesRegex(RuntimeError, "original"):
                stack.setup()
        self.assertFalse((self.root / ".env.postgis").exists())

    def test_modified_archive(self):
        archive = self.root / "modified.olcopy"
        archive.write_bytes(b"initial")
        archive.with_suffix(".sha256").write_text(stack.checksum(archive))
        archive.write_bytes(b"different")
        with patch.object(stack, "compose") as command:
            with self.assertRaisesRegex(RuntimeError, "Checksum"):
                stack.check_archive(archive, apply=True)
            command.assert_not_called()

    def test_interrupt_removes_partial(self):
        with patch.object(stack, "compose", side_effect=OSError):
            with self.assertRaises(OSError):
                stack.backup()
        self.assertEqual(list(stack.BACKUPS.iterdir()), [])
