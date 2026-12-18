"""Local optimization jobs and independent caches for four archive/test combinations."""

from threading import Lock, Thread
from typing import Literal
from pathlib import Path
import tempfile
import json
import hashlib
from datetime import date, datetime, timezone
from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel
from . import database as db

ROOT = db.ROOT / ".oceanlens-ml"
router = APIRouter(prefix="/api/optimization")
lock = Lock()
job = {"state": "idle", "message": ""}


class Plan(BaseModel):
    start: Literal[2024, 2025] = 2025
    quarter: Literal[2025, 2026] = 2025


def cache(plan):
    return ROOT / f"optimization-{plan.start}-{plan.quarter}.json"


def signature(plan):
    months = []
    for year in range(plan.start, plan.quarter + 1):
        end = 3 if year == 2026 else 12
        saved = [m for m in db.calendar_stats(year) if m["month"] <= end]
        if sorted(m["month"] for m in saved) != list(range(1, end + 1)):
            raise ValueError(f"Complete the {year} archive in Sync data first.")
        months.extend(saved)
    if len({m["dataset"] for m in months}) != 1:
        raise ValueError("The selected months must share one dataset version. Check the sync list.")
    h = hashlib.sha256(json.dumps(months, sort_keys=True).encode())
    for name in ("tuning.py", "ml.py"):
        h.update(Path(__file__).with_name(name).read_bytes())
    return h.hexdigest(), months[0]["dataset"]


def records(plan):
    with db.connect() as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        return conn.execute(
            """SELECT event_id,started,ended,ST_X(location),ST_Y(location)
        FROM ocean_event WHERE month_start >= %s AND month_start < %s ORDER BY month_start,event_id""",
            (date(plan.start, 1, 1), date(2026, 4 if plan.quarter == 2026 else 1, 1)),
        ).fetchall()


def update(state, message):
    with lock:
        job.update(state=state, message=message)


def work(plan):
    try:
        from .tuning import run

        token, dataset = signature(plan)
        result = run(records(plan), plan.start, plan.quarter, lambda msg: update("running", msg))
        if token != signature(plan)[0]:
            raise ValueError("The saved months changed. Wait for sync and run again.")
        result.update(
            signature=token, dataset=dataset, trained=datetime.now(timezone.utc).isoformat()
        )
        content = json.dumps(result, allow_nan=False, separators=(",", ":"))
        ROOT.mkdir(exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=ROOT, mode="w", encoding="utf8", delete=False) as out:
            out.write(content)
        Path(out.name).replace(cache(plan))
        update("idle", "")
    except ValueError as exc:
        update("error", str(exc)[:190])
    except (ImportError, OSError):
        update("error", "Check write access and run Install-ML.cmd before restarting the server.")
    except Exception as e:
        update(
            "error",
            f"Optimization failed ({type(e).__name__}). Check Docker, saved months and ML dependencies.",
        )


@router.get("")
def status(
    start: int = Query(2025, ge=2024, le=2025), quarter: int = Query(2025, ge=2025, le=2026)
):
    plan = Plan(start=start, quarter=quarter)
    with lock:
        state = job.copy()
    if state["state"] == "running":
        return state
    if state["state"] == "error" and (state.get("start"), state.get("quarter")) == (start, quarter):
        return state
    if cache(plan).exists():
        try:
            data = json.loads(cache(plan).read_text(encoding="utf8"))
            if data["signature"] == signature(plan)[0]:
                return dict(state="ready", message="", result=data)
        except (KeyError, TypeError, OSError, ValueError):
            pass
        except Exception:
            raise HTTPException(503, "Check Docker and the database connection.") from None
        return dict(
            state="idle", message="Archive or code changed. Run optimization for updated results."
        )
    return dict(state="idle", message="")


@router.post("/run", status_code=202)
def start_run(plan: Plan, x_oceanlens: Literal["optimize"] = Header()):
    with lock:
        if job["state"] == "running":
            raise HTTPException(409, "Optimization already in progress.")
        job.update(
            state="running", message="Reading saved months", start=plan.start, quarter=plan.quarter
        )
        Thread(target=work, args=(plan,), daemon=True, name="OceanLens-validation").start()
        return job.copy()
