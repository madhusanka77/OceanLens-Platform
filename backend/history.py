"""One local sync at a time. All HTTP calls use the server's private GFW token."""

from threading import Event, Lock, Thread
from typing import Annotated, Literal
from fastapi import HTTPException, APIRouter, Header
from pydantic import BaseModel, Field, StrictInt
from . import database as db


class SyncPlan(BaseModel):
    year: Literal[2024, 2025, 2026] = 2025
    months: list[Annotated[StrictInt, Field(ge=1, le=12)]] = Field(min_length=1, max_length=12)
    refresh: bool = False


class Cancelled(Exception):
    pass


class SyncJob:
    def __init__(self):
        self.lock = Lock()
        self.stop = Event()
        self.state = {"status": "idle", "completed": [], "skipped": [], "months": [], "message": ""}

    def read(self):
        with self.lock:
            return dict(self.state)

    def update(self, **fields):
        with self.lock:
            self.state.update(fields)

    def begin(self, plan, fetch):
        months = sorted(set(plan.months))
        if plan.year == 2026 and max(months) > 3:
            raise HTTPException(422, "The additional test period covers January to March 2026.")
        with self.lock:
            if self.state["status"] == "running":
                raise HTTPException(409, "A sync is already running.")
            self.stop.clear()
            self.state = dict(
                status="running",
                year=plan.year,
                months=months,
                month=None,
                done=0,
                total=0,
                completed=[],
                skipped=[],
                message="Checking local snapshots…",
            )
            worker = Thread(
                target=self.run, args=(months, plan.refresh, fetch, plan.year), daemon=True
            )
            worker.start()
            return dict(self.state)

    def cancel(self):
        with self.lock:
            if self.state["status"] == "running":
                self.stop.set()
                self.state["message"] = "Stopping after the current request…"
            return dict(self.state)

    def run(self, months, refresh, fetch, year=2025):
        completed = []
        skipped = []

        def check():
            if self.stop.is_set():
                raise Cancelled

        def progress(done, total):
            self.update(done=done, total=total)
            if done < total:
                self.stop.wait(0.4)
            check()

        def request(*args):
            check()
            return fetch(*args)

        try:
            saved = {m["month"] for m in db.calendar_stats(year)}
            for month in months:
                check()
                if not refresh and month in saved:
                    skipped.append(month)
                    self.update(skipped=skipped.copy())
                    continue
                self.update(month=month, done=0, total=0, message="Downloading events…")
                window = db.window(month, year)
                dataset, rows = db.collect(request, *window, progress=progress)
                check()
                self.update(message="Saving the complete month…")
                with db.connect() as conn:
                    check()
                    db.replace_month(conn, window[0], dataset, rows)
                    db.month_stats(conn, *window)
                    check()
                completed.append(month)
                self.update(completed=completed.copy())
            self.update(
                status="complete",
                message=f"Sync complete. Saved {len(completed)} "
                + ("month." if len(completed) == 1 else "months."),
            )
        except Cancelled:
            self.update(status="stopped", message="Stopped. Finished months are saved.")
        except HTTPException as exc:
            message = {
                429: "GFW rate limit reached. Resume later.",
                503: "Check GFW_API_TOKEN in .env and restart.",
            }.get(exc.status_code, str(exc.detail))
            self.update(status="error", message=message)
        except (KeyError, IndexError, ValueError, AttributeError, TypeError):
            self.update(
                status="error",
                message="GFW returned incomplete or inconsistent data. Retry this month later.",
            )
        except Exception:
            self.update(
                status="error",
                message="Sync interrupted. Check Docker and your connection, then retry.",
            )


def endpoints(fetch):
    router = APIRouter()
    job = SyncJob()

    @router.get("/api/months")
    def months(year: int = 2025):
        if year not in (2024, 2025, 2026):
            raise HTTPException(422, "Choose a supported year.")
        """Complete local snapshots only. No upstream requests."""
        try:
            return db.calendar_stats(year)
        except Exception:
            raise HTTPException(503, "Start Docker Desktop and run Start-Database.cmd.") from None

    @router.get("/api/sync")
    def status():
        return job.read()

    @router.post("/api/sync", status_code=202)
    def start(plan: SyncPlan, x_oceanlens: Literal["sync"] = Header()):
        """Sync selected archive months. The custom header prevents cross-site form submissions."""
        return job.begin(plan, fetch)

    @router.post("/api/sync/stop")
    def stop(x_oceanlens: Literal["sync"] = Header()):
        return job.cancel()

    return router
