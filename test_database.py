from datetime import datetime, timezone
from unittest import TestCase
from unittest.mock import patch, Mock
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend.main import app, JAN, SAMPLE
from backend import database as db, launch


def fixture(start, end, offset, limit):
    n = min(2543, offset + limit)
    entries = [dict(SAMPLE["entries"][i % 10], id=f"test-{i}") for i in range(offset, n)]
    return dict(SAMPLE, offset=offset, nextOffset=n, entries=entries)


class DatabaseTests(TestCase):
    def test_full_pagination(self):
        fetch = Mock(side_effect=fixture)
        dataset, rows = db.collect(fetch, *JAN)
        self.assertEqual(fetch.call_count, 26)
        self.assertEqual(len(set(row[1] for row in rows)), 2543)
        self.assertEqual(dataset, "public-global-fishing-events:v5.0")
        self.assertEqual(rows[0][-2:], (78.7933, 5.3016))

    def test_duplicates_stop_sync(self):
        page = fixture(*JAN, 0, 100)
        page["entries"][1] = page["entries"][0]
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            db.collect(Mock(return_value=page), *JAN)

    def test_partial_result_rejected(self):
        for p in [
            dict(SAMPLE, nextOffset=None),
            dict(SAMPLE, nextOffset=20),
            dict(SAMPLE, entries=[]),
            dict(SAMPLE, offset=100),
        ]:
            with self.assertRaises(ValueError):
                db.collect(Mock(return_value=p), *JAN)

    def test_total_changed(self):
        pages = [fixture(*JAN, 0, 100), dict(fixture(*JAN, 100, 100), total=2542)]
        with self.assertRaises(ValueError):
            db.collect(Mock(side_effect=pages), *JAN)

    def test_invalid_position(self):
        with self.assertRaises(ValueError):
            db.record(*JAN, dict(SAMPLE["entries"][0], position={"lat": 91, "lon": 70}))

    @patch("backend.main.fetch_page")
    @patch("backend.database.snapshot")
    def test_database_and_month_metrics(self, snapshot, fetch):
        snapshot.return_value = dict(
            SAMPLE, month={"events": 2543, "vessels": 150, "event_hours": 7500}
        )
        response = TestClient(app).get("/api/events?source=database")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["month"]["vessels"], 150)
        self.assertEqual(response.json()["page_event_hours"], 31.731)
        fetch.assert_not_called()

    @patch("backend.database.snapshot", side_effect=RuntimeError("private-error"))
    def test_error_handling(self, _):
        r = TestClient(app).get("/api/events?source=database")
        self.assertEqual(r.status_code, 503)
        self.assertNotIn("private-error", r.text)

    @patch("backend.database.connect")
    @patch("backend.database.month_stats")
    @patch("backend.launch.fetch_page")
    @patch("backend.database.replace_month")
    def test_cache_and_failed_refresh(self, replace, fetch, stats, connect):
        stats.return_value = {"synced_at": datetime.now(timezone.utc).isoformat(), "events": 2543}
        launch.sync(False)
        fetch.assert_not_called()
        fetch.side_effect = HTTPException(429, "Simulated HTTP 429")
        launch.sync(True)
        replace.assert_not_called()

    def test_zero_events(self):
        page = dict(SAMPLE, total=0, entries=[], nextOffset=None)
        self.assertEqual(db.collect(Mock(return_value=page), *JAN)[1], [])
