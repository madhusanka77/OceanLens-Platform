"""Rebuild the optional OceanLens 2025 model snapshot from Open-Meteo.
Usage: python -m backend.weather. No API key or GFW requests.
"""

from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
import time
import httpx

ROOT = Path(__file__).parent / "data"
DEST = ROOT / "marine-2025.json"
PLACES = json.loads((ROOT / "locations.json").read_text(encoding="utf-8"))
START = datetime(2025, 1, 1)
CLOCK = [(START + timedelta(hours=h)).isoformat(timespec="minutes") for h in range(365 * 24)]
SOURCES = {
    "marine": (
        "https://marine-api.open-meteo.com/v1/marine",
        {
            "sea_surface_temperature": "°C",
            "wave_height": "m",
            "ocean_current_velocity": "km/h",
            "ocean_current_direction": "°",
        },
    ),
    "wind": (
        "https://archive-api.open-meteo.com/v1/archive",
        {"wind_speed_10m": "km/h", "wind_direction_10m": "°"},
    ),
}


def parameters(points, source):
    return dict(
        latitude=",".join(str(p[1]) for p in points),
        longitude=",".join(str(p[2]) for p in points),
        start_date="2025-01-01",
        end_date="2025-12-31",
        timezone="GMT",
        cell_selection="sea",
        hourly=",".join(SOURCES[source][1]),
        **({"models": "era5"} if source == "wind" else {})
    )


def daily_mean(values):
    valid = [n for n in values if n is not None]
    return round(sum(valid) / len(valid), 4) if len(valid) >= 18 else None


def vector(speeds, angles):
    # Unit vectors are measured clockwise from north. Retain components for period averages.
    pairs = [
        (v, math.radians(a)) for v, a in zip(speeds, angles) if v is not None and a is not None
    ]
    if len(pairs) < 18:
        return [None, None]
    return [
        round(sum(v * func(a) for v, a in pairs) / len(pairs), 5) for func in [math.sin, math.cos]
    ]


def validate(response, point, source):
    hourly = response["hourly"]
    if response["utc_offset_seconds"] != 0 or hourly["time"] != CLOCK:
        raise ValueError("Invalid UTC series")
    if not (
        abs(response["latitude"] - point[1]) < 0.55 and abs(response["longitude"] - point[2]) < 0.55
    ):
        raise ValueError("Unexpected grid location")
    for key, unit in SOURCES[source][1].items():
        vals = hourly[key]
        if response["hourly_units"][key] != unit or len(vals) != len(CLOCK):
            raise ValueError("Unexpected units or series length: " + key)
        if any(not math.isfinite(v) for v in vals if v is not None):
            raise ValueError("Non-finite data")
        if sum(v is not None for v in vals) < len(vals) * 0.8:
            raise ValueError("Insufficient coverage: " + key)
    return hourly


def reduce_site(place, sea, wind):
    fields = {**validate(sea, place, "marine"), **validate(wind, place, "wind")}
    rows = []
    for i in range(0, len(CLOCK), 24):
        t, h, c, d, w, a = [fields[k][i : i + 24] for _, units in SOURCES.values() for k in units]
        rows.append([daily_mean(x) for x in [t, h, w, c]] + vector(w, a) + vector(c, d))
    return dict(
        name=place[0],
        lat=place[1],
        lon=place[2],
        marineGrid=[sea["latitude"], sea["longitude"]],
        windGrid=[wind["latitude"], wind["longitude"]],
        days=rows,
    )


def build(fetch):
    sites = []
    for i in range(0, len(PLACES), 4):
        batch = PLACES[i : i + 4]
        marine, wind = [fetch(k, batch, i // 4) for k in SOURCES]
        for place, s, w in zip(batch, marine, wind, strict=True):
            sites.append(reduce_site(place, s, w))
    return dict(
        start="2025-01-01",
        end="2025-12-31",
        timezone="UTC",
        retrieved=datetime.now(timezone.utc).date().isoformat(),
        attribution="Open-Meteo • Marine best match and ERA5 • CC BY 4.0. Daily aggregates by OceanLens.",
        source_urls=[spec[0] for spec in SOURCES.values()],
        fields=[
            "sst_c",
            "waves_m",
            "wind_kmh",
            "current_kmh",
            "wind_from_east",
            "wind_from_north",
            "current_to_east",
            "current_to_north",
        ],
        sites=sites,
    )


def save(snapshot):
    tmp = DEST.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(snapshot, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
        encoding="utf-8",
    )
    tmp.replace(DEST)


def main():
    with httpx.Client(timeout=90) as client:

        def fetch(source, batch, number):
            if number or source == "wind":
                time.sleep(16)
            print("Reading", source, "batch", number + 1, flush=True)
            r = client.get(SOURCES[source][0], params=parameters(batch, source))
            r.raise_for_status()
            return r.json()

        save(build(fetch))
    print("Updated", DEST.name)


if __name__ == "__main__":
    main()
