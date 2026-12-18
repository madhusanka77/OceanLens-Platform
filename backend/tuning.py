"""Historical next-day optimization. Each forecast uses only prior observations."""

import math
from datetime import datetime, timedelta, timezone
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from xgboost import XGBRegressor
from .ml import scores, mae

WARM = 28
# Both test windows use a predeclared search space.
GRID = {
    "RF depth 5": ("rf", 5, 0, False),
    "RF change depth 8": ("rf", 8, 0, True),
    "XGB depth 2": ("xgb", 2, 0.045, False),
    "XGB depth 4": ("xgb", 4, 0.06, False),
    "XGB change depth 2": ("xgb", 2, 0.04, True),
    "XGB change depth 3": ("xgb", 3, 0.07, True),
}
SPATIAL = ["7-day mean", "Previous day", "Weighted recency", "Grid XGBoost", "Grid blend"]


def calendar(start, quarter):
    if start not in (2024, 2025) or quarter not in (2025, 2026):
        raise ValueError("Unsupported archive window.")
    test = pd.Timestamp("2025-10-01" if quarter == 2025 else "2026-01-01")
    dates = pd.date_range(str(start) + "-01-01", test + pd.DateOffset(months=3), inclusive="left")
    edges = [dates.get_loc(test - pd.DateOffset(months=i)) for i in range(5, -1, -1)]
    return dates, edges


def aggregate(rows, dates):
    start = dates[0].to_pydatetime().replace(tzinfo=timezone.utc)
    stop = start + timedelta(days=len(dates))
    cells = {}
    y = np.zeros(len(dates))
    counts = np.zeros_like(y)
    seen = {}
    for eid, a, b, x, z in rows:
        if eid in seen:
            if seen[eid] != (a, b, x, z):
                raise ValueError("Conflicting duplicate events. Check the source snapshots.")
            continue
        seen[eid] = (a, b, x, z)
        a, b = max(start, a), min(b, stop)
        if b <= a:
            continue
        key = (math.floor(x * 2) / 2, math.floor(z * 2) / 2)
        if key not in cells:
            cells[key] = np.zeros_like(y)
        while a < b:
            t = (a - start).days
            end = min(start + timedelta(days=t + 1), b)
            h = (end - a).total_seconds() / 3600
            cells[key][t] += h
            counts[t] += 1
            y[t] += h
            a = end
    return y, counts, cells


def design(y, counts, dates):
    h = pd.Series(y).shift()
    n = pd.Series(counts).shift()
    annual = 2 * np.pi * (dates.dayofyear - 1) / np.where(dates.is_leap_year, 366, 365)
    week = 2 * np.pi * dates.weekday / 7
    x = {
        "last": h,
        "week": h.rolling(7).mean(),
        "2d": h.shift(1),
        "3d": h.shift(2),
        "7d": h.shift(6),
        "14d": h.shift(13),
        "28d": h.shift(27),
        "change": h.diff(),
        "trend": h.diff(3),
        "recent": h.ewm(span=4, adjust=False).mean(),
        "events": n,
        "event_change": n.diff(),
        "duration": h / n.clip(lower=1),
        "annual_sin": np.sin(annual),
        "annual_cos": np.cos(annual),
        "weekly_sin": np.sin(week),
        "weekly_cos": np.cos(week),
    }
    for w in (3, 7, 14, 28):
        x[f"median{w}"] = h.rolling(w).median()
        x[f"std{w}"] = h.rolling(w).std()
        x[f"mean{w}"] = n.rolling(w).mean()
    return pd.DataFrame(x).fillna(0).to_numpy(dtype=float)


def candidates(x, y, cut, end, configs):
    output = {"Previous day": x[cut:end, 0], "7-day mean": x[cut:end, 1]}
    for key in configs:
        method, depth, rate, delta = GRID[key]
        if method == "rf":
            fit = RandomForestRegressor(
                n_estimators=100,
                max_depth=depth,
                min_samples_leaf=4,
                max_features=0.75,
                random_state=9,
                n_jobs=1,
            )
        else:
            fit = XGBRegressor(
                n_estimators=95,
                learning_rate=rate,
                max_depth=depth,
                min_child_weight=6,
                reg_lambda=3,
                random_state=9,
                n_jobs=1,
                tree_method="hist",
            )
        target = y[WARM:cut].copy()
        if delta:
            target -= x[WARM:cut, 0]
        fit.fit(x[WARM:cut], target)
        pred = fit.predict(x[cut:end]).astype(float)
        if delta:
            pred += x[cut:end, 0]
        output[key] = np.maximum(pred, 0)
    return output


def blend_search(y, p):
    # Select one configuration per family, then search a coarse convex weight grid.
    rf, xgb = [
        min((k for k in GRID if GRID[k][0] == family), key=lambda k: mae(y, p[k]))
        for family in ("rf", "xgb")
    ]
    names = ["Previous day", rf, xgb]
    results = []
    for r in range(5):
        for g in range(5 - r):
            if r + g == 0:
                continue
            weights = dict(zip(names, [(4 - r - g) / 4, r / 4, g / 4]))
            results.append((mae(y, blend(p, weights)), weights))
    # Prefer a true mixture on ties. A pure ML winner is allowed.
    mixed = min((row for row in results if max(row[1].values()) < 1), key=lambda t: t[0])
    return rf, xgb, mixed[1]


def blend(p, weights):
    return sum(p[k] * w for k, w in weights.items())


def intervals(initial, y, p):
    # Sliding absolute-error quantile. Score the current prediction before updating.
    errors = list(initial)
    bounds = []
    for actual, pred in zip(y, p):
        recent = sorted(errors[-60:])
        rank = min(len(recent), math.ceil(0.8 * (len(recent) + 1)))
        radius = recent[rank - 1]
        bounds.append((max(0.0, float(pred - radius)), float(pred + radius)))
        errors.append(abs(actual - pred))
    return np.array(bounds)


def spatial(cells, cut, end, detail=None):
    keys = sorted(cells)
    values = np.stack([cells[k] for k in keys])
    known = np.flatnonzero(values[:, :cut].sum(axis=1) > 0)
    if not len(known):
        raise ValueError("No active training cells.")
    a = values[known]
    prefix = np.cumsum(np.pad(a, ((0, 0), (1, 0))), axis=1)

    def features(i, j):
        t = np.arange(i, j)
        lon, lat = np.array([keys[k] for k in known]).T

        def avg(w):
            return (prefix[:, t] - prefix[:, t - w]) / w

        return np.stack(
            np.broadcast_arrays(
                a[:, t - 1],
                avg(7),
                avg(3),
                a[:, t - 7],
                avg(14),
                avg(28),
                lon[:, None],
                lat[:, None],
                np.sin(2 * np.pi * t / 365.25),
                np.cos(2 * np.pi * t / 365.25),
                t % 7,
            ),
            axis=-1,
        )

    train = features(WARM, cut)
    x = features(cut, end)
    model = XGBRegressor(
        n_estimators=85,
        max_depth=4,
        learning_rate=0.075,
        min_child_weight=10,
        reg_lambda=5,
        tree_method="hist",
        n_jobs=1,
        random_state=9,
    )
    model.fit(train.reshape(-1, train.shape[-1]), a[:, WARM:cut].ravel())
    estimate = np.maximum(0, model.predict(x.reshape(-1, x.shape[-1])).reshape(x.shape[:2]))
    last, week = x[:, :, 0], x[:, :, 1]
    recent = 0.5 * last + 0.3 * x[:, :, 2] + 0.2 * week
    predictions = dict(
        zip(SPATIAL, [week, last, recent, estimate, 0.55 * estimate + 0.45 * recent])
    )

    def top(v, ids):
        return [int(ids[k]) for k in np.argsort(-v, kind="stable")[:5] if v[k] > 1e-9]

    daily = []
    for j, t in enumerate(range(cut, end)):
        truth = top(values[:, t], np.arange(len(keys)))
        leaders = {k: top(pred[:, j], known) for k, pred in predictions.items()}
        recall = {
            k: len(set(indices) & set(truth)) / len(truth) if truth else None
            for k, indices in leaders.items()
        }
        day = dict(recall=recall)
        if detail:
            projected = dict(zip(known, predictions[detail][:, j]))

            def points(ids):
                return [
                    dict(
                        lon=keys[i][0],
                        lat=keys[i][1],
                        actual=float(values[i, t]),
                        estimate=float(projected[i]) if i in projected else None,
                    )
                    for i in ids
                ]

            day.update(predicted=points(leaders[detail]), observed=points(truth))
        daily.append(day)
    return daily


def recalls(days):
    out = {}
    for k in SPATIAL:
        valid = [d["recall"][k] for d in days if d["recall"][k] is not None]
        out[k] = float(np.mean(valid)) if valid else None
    return out


def run(records, start, quarter, progress=lambda s: None):
    dates, edges = calendar(start, quarter)
    y, n, cells = aggregate(records, dates)
    if np.count_nonzero(y[WARM : edges[0]]) < 30:
        raise ValueError("Need 30 active days before the first fold.")
    x = design(y, n, dates)
    cal, cut = edges[-2:]
    folds = []
    validation = []
    grids = []
    for i, (a, b) in enumerate(zip(edges[:4], edges[1:5])):
        progress(f"Validation fold {i+1} of 4 · " + dates[a].strftime("%B"))
        p = candidates(x, y, a, b, GRID)
        validation.append(p)
        grids.extend(spatial(cells, a, b))
        folds.append(
            dict(
                month=dates[a].strftime("%b %Y"),
                trainedThrough=str(dates[a - 1].date()),
                days=b - a,
                errors={k: mae(y[a:b], v) for k, v in p.items()},
            )
        )
    truth = y[edges[0] : cal]
    pooled = {k: np.concatenate([p[k] for p in validation]) for k in validation[0]}
    rf, xgb, weights = blend_search(truth, pooled)
    pooled["Ensemble"] = blend(pooled, weights)
    for i, row in enumerate(folds):
        row["errors"]["Ensemble"] = mae(y[edges[i] : edges[i + 1]], blend(validation[i], weights))
    errors = {k: mae(truth, v) for k, v in pooled.items()}
    selected = min(errors, key=errors.get)
    cv = recalls(grids)
    if cv[SPATIAL[0]] is None:
        raise ValueError("No active validation days for spatial tuning.")
    spatialPick = max(cv, key=cv.get)
    progress("Calibrating the 80% prediction interval")

    def final(a, b):
        p = candidates(x, y, a, b, [rf, xgb])
        p["Ensemble"] = blend(p, weights)
        return p

    calibration = final(cal, cut)[selected]
    progress("Scoring the separate test quarter")
    preds = final(cut, len(dates))
    target = y[cut:]
    bounds = intervals(np.abs(y[cal:cut] - calibration), target, preds[selected])
    held = spatial(cells, cut, len(dates), spatialPick)
    days = [
        dict(
            date=str(dates[t].date()),
            actual=float(y[t]),
            estimates={k: float(v[i]) for k, v in preds.items()},
            low=float(bounds[i, 0]),
            high=float(bounds[i, 1]),
            **held[i],
        )
        for i, t in enumerate(range(cut, len(dates)))
    ]
    return dict(
        start=start,
        quarter=quarter,
        selected=selected,
        rf=rf,
        xgb=xgb,
        weights=weights,
        folds=folds,
        validation=errors,
        calibration=dates[cal].strftime("%B %Y"),
        test={k: scores(target, v) for k, v in preds.items()},
        coverage=float(np.mean((target >= bounds[:, 0]) & (target <= bounds[:, 1]))),
        width=float(np.mean(bounds[:, 1] - bounds[:, 0])),
        spatialPick=spatialPick,
        spatialCV=cv,
        spatialTest=recalls(held),
        days=days,
    )
