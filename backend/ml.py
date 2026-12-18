"""One-day retrospective estimates on the 2025 UTC calendar. No network access."""

import math
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestRegressor
from xgboost import XGBRegressor

START = datetime(2025, 1, 1, tzinfo=timezone.utc)
DAYS = 365
WARM = 14
VALID = (date(2025, 9, 1) - START.date()).days
TEST = (date(2025, 10, 1) - START.date()).days
WEATHER = ["Sea temperature", "Waves", "Wind speed", "Current speed"]
SEASONS = ["Northeast monsoon", "First inter-monsoon", "Southwest monsoon", "Second inter-monsoon"]
SEASON_LOOKUP = np.array([0, 0, 1, 1, 2, 2, 2, 2, 2, 3, 3, 0])
DATES = pd.date_range("2025-01-01", periods=DAYS)
SEASON = SEASON_LOOKUP[DATES.month - 1]


def aggregate(records):
    """Each input is a local monthly row. Split overlaps once per event, even across months."""
    seen = {}
    hours = np.zeros(DAYS)
    touches = np.zeros(DAYS)
    cells = {}
    for eid, a, b, lon, lat in records:
        if eid in seen:
            if seen[eid] != (a, b, lon, lat):
                raise ValueError(
                    "Conflicting records for one event. Refresh the affected snapshots."
                )
            continue
        seen[eid] = (a, b, lon, lat)
        a = max(a, START)
        b = min(b, START + timedelta(days=DAYS))
        if a >= b:
            continue
        key = (math.floor(lon * 2) / 2, math.floor(lat * 2) / 2)
        if key not in cells:
            cells[key] = np.zeros(DAYS)
        while a < b:
            k = (a - START).days
            end = min(b, START + timedelta(days=k + 1))
            h = (end - a).total_seconds() / 3600
            hours[k] += h
            touches[k] += 1
            cells[key][k] += h
            a = end
    return hours, touches, cells


def weather_frame(snapshot):
    if (
        snapshot["start"] != "2025-01-01"
        or snapshot["end"] != "2025-12-31"
        or snapshot["fields"][:4] != ["sst_c", "waves_m", "wind_kmh", "current_kmh"]
    ):
        raise ValueError("Restore the 2025 marine snapshot.")
    sites = np.array([np.array(s["days"], dtype=float)[:, :4] for s in snapshot["sites"]])
    if sites.shape != (16, DAYS, 4):
        raise ValueError("Expected 16 complete marine calendars.")
    mean = np.divide(
        np.nansum(sites, axis=0),
        np.isfinite(sites).sum(axis=0),
        out=np.full((DAYS, 4), np.nan),
        where=np.isfinite(sites).sum(axis=0) > 0,
    )
    return pd.DataFrame(mean, columns=WEATHER)


def design(hours, touches, weather):
    y = pd.Series(hours)
    prev = y.shift()
    phase = 2 * np.pi * np.arange(DAYS) / DAYS
    x = pd.DataFrame(
        {
            "Previous day": prev,
            "Same weekday last week": y.shift(7),
            "7-day average": prev.rolling(7).mean(),
            "14-day average": prev.rolling(14).mean(),
            "7-day variability": prev.rolling(7).std(),
            "Prior event count": pd.Series(touches).shift(),
            "Weekday": DATES.weekday,
            "Annual sine": np.sin(phase),
            "Annual cosine": np.cos(phase),
        }
    )
    # Marine observations for the target date itself are never predictors.
    return pd.concat([x, weather.shift()], axis=1)


def prepare(x, cut):
    # No backfill across the evaluation boundary.
    return x.fillna(x.iloc[WARM:cut].median()).fillna(0).to_numpy(dtype=float)


def estimator(name):
    if name == "rf":
        return RandomForestRegressor(
            n_estimators=140, min_samples_leaf=3, random_state=8, n_jobs=1, max_features=0.8
        )
    return XGBRegressor(
        n_estimators=110,
        max_depth=3,
        learning_rate=0.05,
        subsample=0.9,
        colsample_bytree=0.9,
        random_state=8,
        tree_method="hist",
        n_jobs=1,
    )


def predict(model, x):
    return np.maximum(0, model.predict(x).astype(float))


def mae(y, p):
    return float(np.mean(np.abs(y - p)))


def scores(y, p):
    error = np.square(y - p)
    denom = np.square(y - y.mean()).sum()
    return dict(
        mae=mae(y, p),
        rmse=float(np.sqrt(error.mean())),
        r2=float(1 - error.sum() / denom) if denom > 0 else None,
    )


def evaluate(frame, y, cut, end, explain=False):
    x = prepare(frame, cut)
    target = y[cut:end]
    forecasts = {"week": x[cut:end, 2], "last": x[cut:end, 0]}
    details = {}
    for key in ("rf", "xgb"):
        model = estimator(key).fit(x[WARM:cut], y[WARM:cut])
        test = x[cut:end]
        pred = forecasts[key] = predict(model, test)
        if explain:
            # Compare to a separately fitted model with all four marine inputs omitted.
            plain = x[:, : -len(WEATHER)]
            without = estimator(key).fit(plain[WARM:cut], y[WARM:cut])
            importance = []
            rng = np.random.default_rng(8)
            for col, name in enumerate(frame.columns):
                altered = test.copy()
                errors = []
                for _ in range(5):
                    altered[:, col] = rng.permutation(test[:, col])
                    errors.append(mae(target, predict(model, altered)))
                importance.append(dict(name=name, delta=float(np.mean(errors)) - mae(target, pred)))
            details[key] = dict(
                noWeather=mae(target, predict(without, plain[cut:end])),
                importance=sorted(importance, key=lambda t: -t["delta"]),
            )
    return forecasts, {k: scores(target, v) for k, v in forecasts.items()}, details


def anomalies(hours, touches):
    avg = pd.Series(hours).shift().rolling(7).mean().to_numpy()
    a = np.column_stack(
        [
            hours,
            touches,
            hours - avg,
            np.divide(hours, touches, out=np.zeros_like(hours), where=touches > 0),
        ]
    )
    iso = IsolationForest(n_estimators=160, random_state=8, contamination=0.05, n_jobs=1).fit(
        a[WARM:TEST]
    )
    return -iso.decision_function(a[TEST:])


def spatial(cells):
    # Candidate set is frozen at the cut. Score it against ALL observed cells, including new ones.
    keys = sorted(cells)
    values = np.stack([cells[k] for k in keys])
    known = np.flatnonzero(values[:, :TEST].sum(axis=1) > 0)
    if not len(known):
        raise ValueError("No historical cells available.")
    a = values[known]
    prefix = np.cumsum(np.pad(a, ((0, 0), (1, 0))), axis=1)

    def features(start, end):
        t = np.arange(start, end)
        lon, lat = np.array([keys[k] for k in known]).T
        return np.stack(
            np.broadcast_arrays(
                a[:, t - 1],
                a[:, t - 7],
                (prefix[:, t] - prefix[:, t - 7]) / 7,
                (prefix[:, t] - prefix[:, t - 14]) / 14,
                lon[:, None],
                lat[:, None],
                np.sin(2 * np.pi * t / DAYS),
                np.cos(2 * np.pi * t / DAYS),
                t % 7,
            ),
            axis=-1,
        )

    x = features(WARM, TEST)
    model = estimator("xgb").fit(x.reshape(-1, x.shape[-1]), a[:, WARM:TEST].ravel())
    x = features(TEST, DAYS)
    p = predict(model, x.reshape(-1, x.shape[-1])).reshape(x.shape[:2])

    def top(v, idx):
        return [int(idx[k]) for k in np.argsort(-v, kind="stable")[:5] if v[k] > 0]

    days = []
    for j, t in enumerate(range(TEST, DAYS)):
        expected = top(p[:, j], known)
        actual = top(values[:, t], np.arange(len(keys)))
        prior = top(x[:, j, 2], known)
        projected = dict(zip(known, p[:, j]))

        def recall(indices):
            return len(set(actual) & set(indices)) / len(actual) if actual else None

        shown = {
            k: dict(
                lon=keys[k][0],
                lat=keys[k][1],
                estimate=float(projected[k]) if k in projected else None,
                actual=float(values[k, t]),
            )
            for k in dict.fromkeys(expected + actual)
        }
        days.append(
            dict(
                predicted=[shown[k] for k in expected],
                observed=[shown[k] for k in actual],
                hit=recall(expected),
                reference=recall(prior),
            )
        )
    return days, len(known)


def train(records, snapshot, progress=lambda s: None):
    hours, touches, cells = aggregate(records)
    if np.count_nonzero(hours[WARM:VALID]) < 30:
        raise ValueError("At least 30 active training days are needed after the warm-up.")
    weather = weather_frame(snapshot)
    frame = design(hours, touches, weather)
    progress("Comparing September forecasts")
    _, validation, _ = evaluate(frame, hours, VALID, TEST)
    selected = min(validation, key=lambda k: validation[k]["mae"])
    progress("Evaluating October through December")
    forecasts, test, details = evaluate(frame, hours, TEST, DAYS, True)
    progress("Scoring unusual days and offshore cells")
    outliers = anomalies(hours, touches)
    maps, count = spatial(cells)
    days = [
        dict(
            date=DATES[t].date().isoformat(),
            actual=float(hours[t]),
            events=int(touches[t]),
            anomaly=float(outliers[j]),
            estimates={k: float(v[j]) for k, v in forecasts.items()},
            **maps[j]
        )
        for j, t in enumerate(range(TEST, DAYS))
    ]
    seasons = [
        dict(name=name, days=int((SEASON == i).sum()), mean=float(hours[SEASON == i].mean()))
        for i, name in enumerate(SEASONS)
    ]
    return dict(
        selected=selected,
        validation=validation,
        test=test,
        details=details,
        days=days,
        seasons=seasons,
        cells=count,
        missing={k: int(weather[k].isna().sum()) for k in WEATHER},
        total=float(hours.sum()),
    )
