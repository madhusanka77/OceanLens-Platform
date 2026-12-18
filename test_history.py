from datetime import date
from threading import Event
from unittest import TestCase
from unittest.mock import patch, Mock
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend import database as db
from backend.main import app, SAMPLE
from backend.history import SyncJob, SyncPlan


class HistoryTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_calendar_boundaries(self):
        self.assertEqual(db.window(12), (date(2025, 12, 1), date(2026, 1, 1)))
        self.assertEqual((db.window(2)[1] - db.window(2)[0]).days, 28)
        self.assertEqual(sum((db.window(m)[1] - db.window(m)[0]).days for m in range(1, 13)), 365)
        for n in [0, 13]:
            self.assertEqual(self.client.get("/api/dashboard?month=" + str(n)).status_code, 422)
        self.assertEqual(self.client.get("/api/dashboard?source=sample&month=2").status_code, 422)

    @patch("backend.database.snapshot")
    def test_saved_december(self, snapshot):
        snapshot.return_value = dict(SAMPLE, total=0, entries=[], month={"synced_at": "now"})
        data = self.client.get("/api/dashboard?month=12").json()
        self.assertEqual(data["end_exclusive"], "2026-01-01")
        snapshot.assert_called_once_with(*db.window(12), 0, 50000)

    def test_invalid_and_unguarded_sync(self):
        self.assertEqual(self.client.post("/api/sync", json={"months": [1]}).status_code, 422)
        for m in [[], [13], [-1], [True], [2.3], list(range(1, 14))]:
            self.assertEqual(
                self.client.post(
                    "/api/sync", json={"months": m}, headers={"X-OceanLens": "sync"}
                ).status_code,
                422,
            )

    @patch("backend.database.calendar_stats", return_value=[{"month": 1}])
    @patch("backend.database.replace_month")
    def test_resume_skips_saved_then_stops_on_limit(self, replace, stats):
        job = SyncJob()
        fetch = Mock(side_effect=HTTPException(429, "limited"))
        job.run([1, 2, 3], False, fetch)
        self.assertEqual(job.read()["skipped"], [1])
        self.assertEqual(job.read()["month"], 2)
        self.assertEqual(job.read()["status"], "error")
        fetch.assert_called_once_with(*db.window(2), 0, 100)
        replace.assert_not_called()

    @patch("backend.database.calendar_stats", return_value=[])
    @patch("backend.database.replace_month")
    def test_cancel_before_write(self, replace, stats):
        job = SyncJob()
        job.state["status"] = "running"

        def cancel(*args):
            job.cancel()
            return dict(SAMPLE, total=10)

        job.run([1], False, cancel)
        self.assertEqual(job.read()["status"], "stopped")
        replace.assert_not_called()

    @patch("backend.database.calendar_stats", return_value=[])
    def test_no_overlapping_sync(self, stats):
        job = SyncJob()
        started = Event()
        release = Event()
        finished = Event()

        def fake(*args):
            started.set()
            release.wait(5)
            finished.set()

        job.run = fake
        try:
            plan = SyncPlan(months=[3, 1, 3])
            self.assertEqual(job.begin(plan, None)["months"], [1, 3])
            self.assertTrue(started.wait(2))
            with self.assertRaises(HTTPException) as ctx:
                job.begin(plan, None)
            self.assertEqual(ctx.exception.status_code, 409)
        finally:
            release.set()
            finished.wait(2)

    @patch("backend.database.calendar_stats", side_effect=RuntimeError("private"))
    def test_local_calendar_error(self, stats):
        r = self.client.get("/api/months")
        self.assertEqual(r.status_code, 503)
        self.assertNotIn("private", r.text)
