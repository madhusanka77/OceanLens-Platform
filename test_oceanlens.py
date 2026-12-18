import os
import unittest
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
from backend.main import app, SAMPLE, REGION


class OceanLensTests(unittest.TestCase):
    def setUp(self):
        self.api = TestClient(app)

    def test_pages(self):
        for route in ["/", "/health", "/api/region", "/docs", "/openapi.json"]:
            self.assertEqual(self.api.get(route).status_code, 200)

    def test_summary(self):
        data = self.api.get("/api/events").json()
        self.assertEqual(data["returned"], 10)
        self.assertEqual(data["page_vessels"], 10)
        self.assertEqual(data["total_matching_events"], 2543)
        self.assertEqual(data["next_offset"], 10)

    def test_midnight(self):
        data = self.api.get("/api/events").json()
        self.assertEqual(data["page_event_hours"], 31.731)
        self.assertEqual(
            data["events"][0]["hours_in_window"], round((6 * 3600 + 28 * 60 + 47) / 3600, 3)
        )

    def test_bounds(self):
        for query in [
            "offset=10",
            "limit=0",
            "source=live&offset=-1",
            "start=2025-02-01",
            "source=live&end=2026-01-01",
            "source=invalid",
        ]:
            self.assertEqual(self.api.get("/api/events?" + query).status_code, 422)

    @patch.dict(os.environ, GFW_API_TOKEN="")
    def test_no_key(self):
        self.assertEqual(self.api.get("/api/events?source=live").status_code, 503)

    @patch.dict(os.environ, GFW_API_TOKEN="mock-secret")
    @patch("backend.main.httpx.post")
    def test_live_request(self, post):
        post.return_value = httpx.Response(200, json=SAMPLE)
        r = self.api.get("/api/events?source=live")
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("mock-secret", r.text)
        args = post.call_args.kwargs
        self.assertEqual(args["json"]["region"], REGION)
        self.assertEqual(args["headers"]["Authorization"], "Bearer mock-secret")
        self.assertEqual(args["params"], {"limit": 10, "offset": 0})

    @patch.dict(os.environ, GFW_API_TOKEN="mock-secret")
    @patch("backend.main.httpx.post")
    def test_live_201_with_events(self, post):
        page = {**SAMPLE, "offset": 10, "nextOffset": 20, "total": 120}
        post.return_value = httpx.Response(201, json=page)
        r = self.api.get("/api/events?source=live&offset=10")
        self.assertEqual(r.status_code, 200, r.text)
        data = r.json()
        self.assertEqual(data["source"], "live")
        self.assertEqual(data["total_matching_events"], 120)
        self.assertEqual(data["returned"], 10)
        self.assertEqual(data["next_offset"], 20)
        self.assertEqual(post.call_args.kwargs["params"]["offset"], 10)
        self.assertNotIn("mock-secret", r.text)

    @patch.dict(os.environ, GFW_API_TOKEN="mock-secret")
    @patch("backend.main.httpx.post")
    def test_failures(self, post):
        for code, expected in [(429, 429), (401, 502), (200, 502), (201, 502), (204, 502)]:
            post.return_value = httpx.Response(code, text="mock-secret")
            r = self.api.get("/api/events?source=live")
            self.assertEqual(r.status_code, expected)
            self.assertNotIn("mock-secret", r.text)
