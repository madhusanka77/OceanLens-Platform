from unittest import TestCase
from unittest.mock import patch
from fastapi.testclient import TestClient
from backend.main import app, SAMPLE, JAN


class DashboardTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_built_app_and_classic(self):
        html = self.client.get("/").text
        self.assertIn('id="root"', html)
        self.assertIn("/assets/", html)
        self.assertIn("Live API", self.client.get("/classic").text)

    @patch("backend.main.fetch_page")
    def test_sample_explicit_partial(self, fetch):
        data = self.client.get("/api/dashboard?source=sample").json()
        self.assertEqual(len(data["events"]), 10)
        self.assertTrue(data["partial"])
        fetch.assert_not_called()

    @patch("backend.main.database.snapshot")
    def test_database_all_rows(self, snapshot):
        snapshot.return_value = dict(SAMPLE, total=10, month={"synced_at": "2026-12-16T00:00:00Z"})
        r = self.client.get("/api/dashboard")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(data["page_event_hours"], 31.731)
        self.assertFalse(data["partial"])
        snapshot.assert_called_once_with(*JAN, 0, 50000)

    @patch("backend.main.database.snapshot", return_value=SAMPLE)
    def test_missing_records(self, snapshot):
        self.assertEqual(self.client.get("/api/dashboard").status_code, 503)

    @patch("backend.main.database.snapshot", side_effect=RuntimeError("private value"))
    def test_no_implicit_fallback(self, snapshot):
        r = self.client.get("/api/dashboard")
        self.assertEqual(r.status_code, 503)
        self.assertNotIn("private value", r.text)
