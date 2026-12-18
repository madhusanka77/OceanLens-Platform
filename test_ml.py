"""Offline tests. All generated activity is artificial and stays in memory."""

from datetime import timedelta
import json
import unittest
from unittest.mock import patch
from tempfile import TemporaryDirectory
from pathlib import Path
from fastapi.testclient import TestClient
from backend import lab, ml
from backend.main import app
import numpy as np


def example(n=5):
    for day in range(365):
        for k in range(n):
            a = ml.START + timedelta(days=day, hours=(k * 7) % 24)
            yield (
                str(day) + "-" + str(k),
                a,
                a + timedelta(hours=1 + ((day // 5 + k) % 7)),
                79 + (k % 9) * 0.5,
                4 + (k // 9 % 13) * 0.5,
            )


class Backtest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = json.loads(lab.WEATHER.read_bytes())
        cls.report = ml.train(example(), cls.snapshot)

    def test_overlap(self):
        a = ml.START + timedelta(days=30, hours=23)
        row = ("cross", a, a + timedelta(hours=3), 79.5, 6.1)
        y, n, c = ml.aggregate([row, row])
        self.assertEqual(sum(y), 3)
        self.assertEqual(sum(n), 2)
        self.assertEqual(c[79.5, 6][30:32].tolist(), [1, 2])
        with self.assertRaises(ValueError):
            ml.aggregate([row, (*row[:3], 80, 6)])

    def test_no_target_features(self):
        y, n, _ = ml.aggregate(example())
        w = ml.weather_frame(self.snapshot)
        x = ml.design(y, n, w)
        y[ml.TEST :] = 100000
        w.loc[ml.TEST :] = 0
        n[ml.TEST :] = 700
        changed = ml.design(y, n, w)
        np.testing.assert_allclose(
            ml.prepare(x, ml.TEST)[: ml.TEST + 1], ml.prepare(changed, ml.TEST)[: ml.TEST + 1]
        )
        self.assertEqual(x.iloc[ml.TEST]["Previous day"], y[ml.TEST - 1])
        self.assertNotEqual(
            x.iloc[ml.TEST + 1]["Previous day"], changed.iloc[ml.TEST + 1]["Previous day"]
        )

    def test_holdout(self):
        r = self.report
        self.assertEqual(len(r["days"]), 92)
        self.assertEqual(r["days"][0]["date"], "2025-10-01")
        self.assertEqual(r["days"][-1]["date"], "2025-12-31")
        self.assertEqual(
            r["selected"], min(r["validation"], key=lambda k: r["validation"][k]["mae"])
        )
        self.assertEqual(sum(s["days"] for s in r["seasons"]), 365)
        self.assertEqual(r["missing"]["Sea temperature"], 13)
        for model in ["xgb", "rf"]:
            self.assertEqual(len(r["details"][model]["importance"]), 13)
            self.assertGreaterEqual(r["details"][model]["noWeather"], 0)
        for k in r["test"]:
            self.assertAlmostEqual(
                r["test"][k]["mae"],
                sum(abs(d["actual"] - d["estimates"][k]) for d in r["days"]) / 92,
            )
        json.dumps(r, allow_nan=False)

    def test_new_cells_and_empty_days(self):
        a = np.ones(365)
        a[-1] = 0
        b = np.zeros(365)
        b[ml.TEST] = 50
        days, count = ml.spatial({(80, 6): a, (82, 6): b})
        self.assertEqual(count, 1)
        self.assertEqual(days[0]["hit"], 0.5)
        self.assertIsNone(days[0]["observed"][0]["estimate"])
        self.assertIsNone(days[-1]["hit"])

    def test_missing_and_mixed(self):
        with patch.object(lab.db, "calendar_stats", return_value=[]):
            with self.assertRaises(ValueError):
                lab.signature()
        with patch.object(
            lab.db,
            "calendar_stats",
            return_value=[{"month": m, "dataset": str(m % 2)} for m in range(1, 13)],
        ):
            with self.assertRaises(ValueError):
                lab.signature()
        with self.assertRaises(ValueError):
            ml.train([], self.snapshot)

    def test_api_and_cache(self):
        client = TestClient(app)
        self.assertEqual(client.post("/api/ml/train").status_code, 422)
        with patch.dict(lab.job, state="running"):
            self.assertEqual(
                client.post("/api/ml/train", headers={"X-OceanLens": "train"}).status_code, 409
            )
        with TemporaryDirectory() as td, patch.object(
            lab, "CACHE", Path(td) / "cache.json"
        ), patch.object(lab, "signature", return_value=("abc", "test")) as sig, patch.object(
            lab, "records", return_value=[]
        ), patch.object(
            ml, "train", return_value=dict(self.report)
        ):
            lab.run()
            self.assertEqual(client.get("/api/ml").json()["state"], "ready")
            sig.return_value = ("updated", "test")
            self.assertEqual(client.get("/api/ml").json()["state"], "idle")
            sig.side_effect = [("a", "test"), ("b", "test")]
            with patch.dict(lab.job):
                lab.run()
                self.assertEqual(lab.job["state"], "error")
            self.assertEqual(json.loads(lab.CACHE.read_text())["signature"], "abc")
