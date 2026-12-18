import math
from unittest import TestCase
from unittest.mock import patch
from fastapi.testclient import TestClient
from backend.main import app
from backend import weather


class MarineTests(TestCase):
    @patch("backend.weather.httpx.Client.get")
    def test_offline_endpoint_and_year(self, remote):
        with TestClient(app) as client:
            # Use the in-process transport, independently of an upstream client.
            result = client.request("GET", "/api/marine")
        self.assertEqual(result.status_code, 200)
        archive = result.json()
        self.assertEqual(archive["timezone"], "UTC")
        self.assertEqual(len(archive["sites"]), 16)
        for s in archive["sites"]:
            self.assertEqual(len(s["days"]), 365)
            for row in s["days"]:
                self.assertEqual(len(row), 8)
                self.assertTrue(all(x is None or math.isfinite(x) for x in row))
            for column in zip(*s["days"]):
                self.assertGreater(sum(x is not None for x in column), 290)
        remote.assert_not_called()

    def test_no_filling_missing_observations(self):
        self.assertIsNone(weather.daily_mean([3] * 17 + [None] * 7))
        self.assertEqual(weather.daily_mean([0] * 18 + [None] * 6), 0)
        self.assertEqual(weather.vector([3] * 24, [None] * 24), [None, None])

    def test_bearings_around_north(self):
        e, n = weather.vector([1] * 24, [359, 1] * 12)
        self.assertAlmostEqual(e, 0)
        self.assertGreater(n, 0.99)
        self.assertEqual(weather.vector([1] * 24, [0, 180] * 12), [0, 0])

    def test_invalid_grid_and_units(self):
        place = weather.PLACES[0]
        d = {
            "latitude": place[1],
            "longitude": place[2],
            "utc_offset_seconds": 0,
            "hourly": {"time": weather.CLOCK},
            "hourly_units": {"wind_speed_10m": "mph"},
        }
        for k in weather.SOURCES["wind"][1]:
            d["hourly"][k] = [1] * 8760
        with self.assertRaisesRegex(ValueError, "units"):
            weather.validate(d, place, "wind")
        d["longitude"] = 0
        with self.assertRaisesRegex(ValueError, "location"):
            weather.validate(d, place, "wind")
        d["hourly"]["time"] = []
        with self.assertRaisesRegex(ValueError, "UTC"):
            weather.validate(d, place, "wind")

    def test_same_utc_dates_for_both_apis(self):
        for key in weather.SOURCES:
            params = weather.parameters(weather.PLACES[:4], key)
            self.assertEqual(params["start_date"], "2025-01-01")
            self.assertEqual(params["end_date"], "2025-12-31")
            self.assertEqual(params["timezone"], "GMT")
            self.assertEqual(len(params["latitude"].split(",")), 4)
            self.assertNotIn("apikey", params)
