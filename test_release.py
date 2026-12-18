"""Offline tests for the candidate release. No cloud account needed."""

import json
import unittest
from pathlib import Path
from tools.release_check import inspect

ROOT = Path(__file__).resolve().parent


class ReleaseChecks(unittest.TestCase):
    def test_private_paths(self):
        for name in [
            "backup.olcopy",
            "notes/.env.local",
            "db-export.sql",
            ".oceanlens-ml/report.json",
            ".oceanlens-private/login.txt",
            "keys.pem",
            "backups/sample",
            "folder/.env.postgis",
        ]:
            self.assertTrue(inspect(name, b""), name)

    def test_template(self):
        self.assertEqual(inspect(".env.example", b"GFW_API_TOKEN=\r\n"), [])
        self.assertTrue(inspect(".env.example", b"GFW_API_TOKEN=x"))

    def test_values_remain_redacted(self):
        for prefix in [b"GFW_API_TOKEN=", b"POSTGRES_PASSWORD=", b"Bearer ", b"ghp_"]:
            marker = b"q" * 48
            result = inspect("notes.txt", prefix + marker)
            self.assertTrue(result)
            self.assertNotIn(marker.decode(), str(result))

    def test_local_contract(self):
        from backend.main import app

        spec = json.loads((ROOT / "docs/openapi.json").read_bytes())
        actual = app.openapi()
        self.assertEqual(spec["info"]["version"], actual["info"]["version"])
        self.assertEqual(spec["security"], [{"localLogin": []}])
        guide = (ROOT / "docs/api.md").read_text(encoding="utf8")
        self.assertEqual(set(spec["paths"]), set(actual["paths"]))
        for route, methods in actual["paths"].items():
            self.assertEqual(set(spec["paths"][route]), set(methods))
            for method in methods:
                self.assertIn(f"{method.upper()} {route}`", guide)
                self.assertEqual(
                    spec["paths"][route][method].get("security") == [],
                    route in {"/ready", "/health"},
                )

    def test_docker_frontend_uses_local_bundle(self):
        dockerfile = (ROOT / "Dockerfile").read_text()
        self.assertNotIn("apt-get", dockerfile)
        self.assertNotIn("npm ci", dockerfile)
        self.assertIn("COPY backend/web/assets/", dockerfile)
        self.assertIn("COPY backend/web/index.html", dockerfile)
        import re

        site = ROOT / "backend/web"
        assets = re.findall('(?:src|href)="(/assets/[^"]+)"', (site / "index.html").read_text())
        self.assertGreaterEqual(len(assets), 2)
        for asset in assets:
            self.assertTrue((site / asset.lstrip("/")).is_file())
