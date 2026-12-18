import tempfile
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
import json
import numpy as np
from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from backend import experiments as exp, tuning as opt, database as db
from backend.main import app


def activity(start=2025, n=365, size=4):
    origin = datetime(start, 1, 1, tzinfo=timezone.utc)
    for i in range(n):
        for k in range(size):
            a = origin + timedelta(days=i, hours=(i + k) % 21)
            yield (
                f"{i}-{k}",
                a,
                a + timedelta(hours=(k + i * 3) % 6 + 1),
                79 + (k % 10) * 0.5,
                4 + (k // 10 % 12) * 0.5,
            )


class Experiments(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = opt.run(activity(), 2025, 2025)

    def test_time(self):
        dates, edges = opt.calendar(2024, 2026)
        self.assertEqual(len(dates), 366 + 365 + 90)
        self.assertEqual((db.window(2, 2024)[1] - db.window(2, 2024)[0]).days, 29)
        self.assertEqual(str(dates[edges[0]].date()), "2025-08-01")
        self.assertEqual(str(dates[edges[-2]].date()), "2025-12-01")
        self.assertEqual(str(dates[edges[-1]].date()), "2026-01-01")
        self.assertEqual(len(self.r["days"]), 92)
        self.assertEqual(self.r["folds"][0]["trainedThrough"], "2025-04-30")
        self.assertEqual(self.r["calibration"], "September 2025")

    def test_no_lookahead(self):
        dates, edges = opt.calendar(2025, 2025)
        y, n, c = opt.aggregate(activity(), dates)
        cut = edges[-1]
        x = opt.design(y, n, dates)
        y[cut:] = 9000
        n[cut:] = 100
        x2 = opt.design(y, n, dates)
        np.testing.assert_allclose(x[: cut + 1], x2[: cut + 1])
        a = opt.intervals([2] * 30, np.arange(90), np.zeros(90))
        b = opt.intervals([2] * 30, np.arange(90) * 9, np.zeros(90))
        np.testing.assert_equal(a[0], b[0])
        self.assertNotEqual(a[-1, 1], b[-1, 1])

    def test_metrics(self):
        r = self.r
        self.assertAlmostEqual(sum(r["weights"].values()), 1.0)
        self.assertGreaterEqual(sum(v > 0 for v in r["weights"].values()), 2)
        self.assertEqual(r["selected"], min(r["validation"], key=r["validation"].get))
        self.assertEqual(r["spatialPick"], max(r["spatialCV"], key=r["spatialCV"].get))
        hits = 0
        for d in r["days"]:
            self.assertLessEqual(d["low"], d["estimates"][r["selected"]])
            self.assertGreaterEqual(d["high"], d["estimates"][r["selected"]])
            hits += int(d["low"] <= d["actual"] <= d["high"])
            self.assertAlmostEqual(
                d["estimates"]["Ensemble"], opt.blend(d["estimates"], r["weights"])
            )
        self.assertAlmostEqual(hits / 92, r["coverage"])
        json.dumps(r, allow_nan=False)

    def test_versions(self):
        plan = exp.Plan(start=2024, quarter=2026)
        with patch.object(db, "calendar_stats", return_value=[]):
            with self.assertRaises(ValueError):
                exp.signature(plan)
        with patch.object(
            db,
            "calendar_stats",
            side_effect=lambda y: [dict(month=i, dataset=str(y)) for i in range(1, 13)],
        ):
            with self.assertRaises(ValueError):
                exp.signature(plan)
        with patch.object(
            db,
            "calendar_stats",
            side_effect=lambda y: [
                dict(month=i, dataset="same") for i in range(1, 4 if y == 2026 else 13)
            ],
        ):
            self.assertEqual(exp.signature(plan)[1], "same")

    def test_invalid(self):
        c = TestClient(app)
        self.assertEqual(c.get("/api/months?year=2022").status_code, 422)
        self.assertEqual(
            c.post(
                "/api/sync", headers={"X-OceanLens": "sync"}, json={"months": [4], "year": 2026}
            ).status_code,
            422,
        )
        self.assertEqual(c.post("/api/optimization/run", json={}).status_code, 422)
        self.assertEqual(c.get("/api/optimization?start=2023").status_code, 422)
        with patch.dict(exp.job, state="running"):
            self.assertEqual(
                c.post(
                    "/api/optimization/run", json={}, headers={"X-OceanLens": "optimize"}
                ).status_code,
                409,
            )

    def test_storage(self):
        with tempfile.TemporaryDirectory() as t, patch.object(exp, "ROOT", Path(t)), patch.object(
            exp, "signature", return_value=("sig", "set")
        ) as sig, patch.object(exp, "records", return_value=[]), patch.object(
            opt, "run", return_value=self.r.copy()
        ), patch.dict(
            exp.job
        ):
            exp.work(exp.Plan())
            self.assertEqual(exp.status(2025, 2025)["state"], "ready")
            self.assertEqual(exp.status(2024, 2025)["state"], "idle")
            sig.return_value = ("different", "set")
            self.assertEqual(exp.status(2025, 2025)["state"], "idle")
