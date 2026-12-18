"""Local API for exploring one page of apparent fishing events at a time."""

from datetime import date, datetime, timezone
import json
import os
from pathlib import Path
from typing import Literal

import httpx
from dotenv import load_dotenv
from . import database, history, lab, experiments, operations
from fastapi.middleware.gzip import GZipMiddleware
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.trustedhost import TrustedHostMiddleware

HERE = Path(__file__).resolve().parent
STACK = os.getenv("OCEANLENS_STACK") == "1"
if not STACK:
    load_dotenv(HERE.parent / ".env")
app = FastAPI(
    title="OceanLens",
    version="0.10.0",
    description="Sri Lanka EEZ • [Powered by Global Fishing Watch](https://globalfishingwatch.org/)",
)

SAMPLE = json.loads((HERE / "data/sample.json").read_text(encoding="utf-8"))
REGION = {"dataset": "public-eez-areas", "id": 8346}
URL = "https://gateway.api.globalfishingwatch.org/v3/events"
JAN = date(2025, 1, 1), date(2025, 2, 1)


app.add_middleware(GZipMiddleware, minimum_size=2000, compresslevel=4)
if STACK:
    app.state.login_hash = operations.configure()
    app.state.read_only = os.getenv("OCEANLENS_READ_ONLY") == "1"
    app.middleware("http")(operations.gate)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1"] if STACK else ["localhost", "127.0.0.1", "testserver"],
)
app.get("/ready")(operations.ready)
app.mount("/assets", StaticFiles(directory=HERE / "web/assets"), name="assets")


@app.get("/", include_in_schema=False)
def dashboard():
    return FileResponse(HERE / "web/index.html", headers={"Cache-Control": "no-store"})


@app.get("/classic", include_in_schema=False)
def home():
    return FileResponse(HERE / "index.html")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "version": app.version,
        "token_configured": bool(os.getenv("GFW_API_TOKEN", "").strip()),
    }


@app.get("/api/region")
def region():
    """EEZ polygon from the January sample, for display only."""
    return SAMPLE["metadata"]["geometry"]


def fetch_page(start, end, offset, limit):
    token = os.getenv("GFW_API_TOKEN", "").strip()
    if not token:
        raise HTTPException(503, "Set GFW_API_TOKEN in .env and restart the server.")
    try:
        response = httpx.post(
            URL,
            params={"offset": offset, "limit": limit},
            headers={"Authorization": f"Bearer {token}"},
            json={
                "datasets": ["public-global-fishing-events:latest"],
                "startDate": start.isoformat(),
                "endDate": end.isoformat(),
                "region": REGION,
            },
            timeout=35,
        )
    except httpx.RequestError:
        raise HTTPException(502, "Could not reach Global Fishing Watch.") from None
    # GFW can return a complete events page with HTTP 201 for POST queries.
    if not response.is_success:
        code = response.status_code
        raise HTTPException(429 if code == 429 else 502, f"GFW returned HTTP {code}.")
    return response.json()


def summarize(page, start, end, source):
    # Clip time to the requested UTC window. This does not spatially clip tracks.
    lower, upper = (datetime.combine(d, datetime.min.time(), timezone.utc) for d in (start, end))
    rows = []
    seconds = 0
    for event in page["entries"]:
        a, b = (datetime.fromisoformat(event[k]) for k in ("start", "end"))
        overlap = max(0, (min(upper, b) - max(lower, a)).total_seconds())
        seconds += overlap
        vessel = event.get("vessel") or {}
        rows.append(
            {
                "id": event["id"],
                "vessel_id": vessel.get("id"),
                "name": vessel.get("name") or "Unknown",
                "flag": vessel.get("flag"),
                "start": event["start"],
                "end": event["end"],
                "position": event["position"],
                "hours_in_window": round(overlap / 3600, 3),
            }
        )
    return {
        "source": source,
        "region": REGION,
        "start": start,
        "end_exclusive": end,
        "dataset": page["metadata"]["datasets"][0],
        "total_matching_events": page["total"],
        "offset": page["offset"],
        "next_offset": page.get("nextOffset"),
        "returned": len(rows),
        "page_vessels": len({r["vessel_id"] for r in rows if r["vessel_id"]}),
        "page_event_hours": round(seconds / 3600, 3),
        "events": rows,
        "attribution": "Powered by Global Fishing Watch. https://globalfishingwatch.org/",
        "license": "https://creativecommons.org/licenses/by-nc/4.0/",
    }


@app.get("/api/events")
def events(
    source: Literal["sample", "live", "database"] = "sample",
    start: date = JAN[0],
    end: date = JAN[1],
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
):
    """UTC dates, end exclusive. The bundled sample has only January's first 10 records.
    Use source=live and the returned next_offset to request additional pages.
    """
    if not 1 <= (end - start).days <= 31:
        raise HTTPException(422, "Choose a range from 1 to 31 days.")
    if source == "sample" and ((start, end) != JAN or offset != 0 or limit != 10):
        raise HTTPException(422, "Use live mode for custom dates or pagination.")
    if source == "database":
        if (start, end) != database.window(start.month):
            raise HTTPException(422, "Choose a complete calendar month in 2025.")
        try:
            page = database.snapshot(start, end, offset, limit)
        except LookupError:
            raise HTTPException(404, "Month unavailable. Open Sync data to download it.") from None
        except Exception:
            raise HTTPException(
                503, "Database unavailable. Check Docker and Start-Database.cmd."
            ) from None
        return {**summarize(page, start, end, source), "month": page["month"]}
    try:
        page = SAMPLE if source == "sample" else fetch_page(start, end, offset, limit)
        return summarize(page, start, end, source)
    except (ValueError, TypeError, KeyError, IndexError, AttributeError):
        raise HTTPException(502, "Unexpected event response format.") from None


@app.get("/api/dashboard")
def overview(
    source: Literal["database", "sample"] = "database", month: int = Query(1, ge=1, le=12)
):
    """One consistent local snapshot. No upstream calls or credentials in this response."""
    window = database.window(month)
    if source == "sample":
        if month != 1:
            raise HTTPException(422, "The sample covers January only.")
        page = SAMPLE
    else:
        try:
            page = database.snapshot(*window, 0, 50000)
        except LookupError:
            raise HTTPException(404, "Month unavailable. Open Sync data to download it.") from None
        except Exception:
            raise HTTPException(503, "Start Docker Desktop and run Start-Database.cmd.") from None
        if len(page["entries"]) != page["total"]:
            raise HTTPException(503, "Incomplete snapshot. Check database synchronization.")
    result = summarize(page, *window, source)
    result["synced_at"] = page.get("month", {}).get("synced_at")
    result["partial"] = source == "sample"
    return result


app.include_router(history.endpoints(lambda *args: fetch_page(*args)))


@app.get("/api/marine", response_class=FileResponse)
def marine_data():
    """2025 UTC daily model estimates for 16 offshore locations. Units are listed in fields."""
    path = HERE / "data/marine-2025.json"
    if not path.exists():
        raise HTTPException(
            503,
            "Missing weather data. Restore the Phase 10 snapshot or run python -m backend.weather.",
        )
    return FileResponse(path, media_type="application/json", headers={"Cache-Control": "no-cache"})


app.include_router(lab.router)

app.include_router(experiments.router)
