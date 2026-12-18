"""A single local, read-only training job. Persist metrics and predictions, never pickles."""

import hashlib
import json
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock, Thread
from typing import Literal
from fastapi import APIRouter, Header, HTTPException
from . import database as db

HERE = Path(__file__).parent
WEATHER = HERE / "data/marine-2025.json"
CACHE = db.ROOT / ".oceanlens-ml" / "backtest.json"
router = APIRouter(prefix="/api/ml")
lock = Lock()
job = {"state": "idle", "message": ""}


def signature():
    months = db.calendar_stats()
    if sorted(m["month"] for m in months) != list(range(1, 13)):
        raise ValueError("Sync all 12 complete months of 2025 before training.")
    datasets = {m["dataset"] for m in months}
    if len(datasets) != 1:
        raise ValueError("Refresh the months to use one fishing dataset version.")
    h = hashlib.sha256((HERE / "ml.py").read_bytes())
    h.update(WEATHER.read_bytes())
    h.update(json.dumps(months, sort_keys=True).encode())
    return h.hexdigest(), months[0]["dataset"]


def records():
    with db.connect() as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        rows = conn.execute("""SELECT event_id,started,ended,ST_X(location),ST_Y(location)
          FROM ocean_event WHERE month_start>=DATE '2025-01-01' AND month_start<DATE '2026-01-01'
          ORDER BY month_start,event_id""").fetchall()
    return rows


def update(state, message):
    with lock:
        job.update(state=state, message=message)


def run():
    try:
        from .ml import train

        token, dataset = signature()
        snapshot = json.loads(WEATHER.read_bytes())
        result = train(records(), snapshot, lambda msg: update("running", msg))
        if signature()[0] != token:
            raise ValueError(
                "Saved data changed during training. Train again after sync completes."
            )
        result.update(
            dataset=dataset, trained=datetime.now(timezone.utc).isoformat(), signature=token
        )
        content = json.dumps(result, allow_nan=False, separators=(",", ":"))
        CACHE.parent.mkdir(exist_ok=True)
        with tempfile.NamedTemporaryFile(
            dir=CACHE.parent, delete=False, mode="w", encoding="utf8"
        ) as out:
            out.write(content)
        Path(out.name).replace(CACHE)
        update("idle", "")
    except (ImportError, OSError) as e:
        print("Model setup:", type(e).__name__, flush=True)
        update(
            "error",
            "Check the ML installation and write access to this folder. Run Install-ML.cmd and restart the server.",
        )
    except ValueError as e:
        update("error", str(e)[:180])
    except Exception as e:
        print("Model job:", type(e).__name__, flush=True)
        update(
            "error",
            "Training failed ("
            + type(e).__name__
            + "). Check Docker, the monthly snapshots and ML setup.",
        )


@router.get("")
def status():
    """Read the status and a current, validated local report if available."""
    with lock:
        state = job.copy()
    if state["state"] != "idle":
        return state
    if not CACHE.exists():
        return state
    try:
        result = json.loads(CACHE.read_text(encoding="utf8"))
        if result["signature"] == signature()[0]:
            return dict(state="ready", message="", result=result)
    except (KeyError, TypeError, ValueError, OSError):
        pass
    except Exception:
        return dict(state="error", message="Check Docker and restart Start-Database.cmd.")
    return dict(
        state="idle",
        message="The saved data or model code changed. Train again for current results.",
    )


@router.post("/train", status_code=202)
def start(x_oceanlens: Literal["train"] = Header()):
    """Run a bounded local training job on complete snapshots only."""
    with lock:
        if job["state"] == "running":
            raise HTTPException(409, "Training is already running.")
        job.update(state="running", message="Reading local snapshots")
        Thread(target=run, name="OceanLens-ML", daemon=True).start()
        return job.copy()
