"""Run with python -m backend.launch from the project folder."""

import argparse
import secrets
import subprocess
import sys
import time
from fastapi import HTTPException
from . import database as store
from .main import JAN, SAMPLE, fetch_page


def prepare():
    if not store.DB_ENV.exists():
        with store.DB_ENV.open("x", encoding="ascii") as out:
            out.write("POSTGRES_USER=oceanlens\nPOSTGRES_DB=oceanlens\n")
            out.write("POSTGRES_PASSWORD=" + secrets.token_hex(24) + "\n")
    subprocess.run(
        [
            "docker",
            "compose",
            "-p",
            "oceanlens",
            "--env-file",
            ".env.postgis",
            "-f",
            "compose.yaml",
            "up",
            "-d",
            "db",
        ],
        cwd=store.ROOT,
        check=True,
    )
    import psycopg

    for attempt in range(45):
        try:
            with store.connect() as db:
                version = store.initialize(db)
            print("PostGIS", version, "ready at 127.0.0.1:55432")
            return
        except psycopg.OperationalError:
            if attempt == 44:
                raise RuntimeError(
                    "Check Docker logs, port 55432 and the original .env.postgis file."
                ) from None
            time.sleep(2)


def verify():
    # Test physical writes, repeated replacement, GIS projection and analytics, then rollback.
    with store.connect() as db:
        with db.transaction(force_rollback=True):
            sample = [store.record(*JAN, e) for e in SAMPLE["entries"]]
            for _ in range(2):
                store.replace_month(db, JAN[0], "self-test", sample)
            page = store.read_page(db, *JAN, 0, 10)
            assert page["total"] == 10 and page["month"]["vessels"] == 10
            assert page["month"]["event_hours"] == 31.731
            assert page["entries"][0]["position"] == SAMPLE["entries"][0]["position"]
    print("Database self-test passed. Test writes rolled back.")


def sync(force):
    with store.connect() as db:
        stats = store.month_stats(db, *JAN)
    if stats and not force:
        print("Using saved January snapshot:", stats["events"], "events.")
        return

    def progress(done, total):
        print("January 2025:", done, "/", total, flush=True)
        if done < total:
            time.sleep(0.4)

    try:
        dataset, rows = store.collect(fetch_page, *JAN, progress=progress)
        with store.connect() as db:
            store.replace_month(db, JAN[0], dataset, rows)
            stats = store.month_stats(db, *JAN)
        print("Stored", stats["events"], "events from", dataset)
    except Exception as exc:
        if isinstance(exc, HTTPException):
            print(exc.detail)
        elif isinstance(exc, ValueError):
            print("Data validation failed. Check the response and retry later.")
        else:
            print("Sync error:", type(exc).__name__)
        if stats:
            print("Keeping the previous complete snapshot.")
        else:
            raise RuntimeError(
                "No snapshot yet. Check your GFW token and connection, then retry."
            ) from None


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--refresh", action="store_true")
    p.add_argument("--check-only", action="store_true")
    args = p.parse_args()
    prepare()
    verify()
    if args.check_only:
        return
    sync(args.refresh)
    from .serve import serve

    serve()


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, FileNotFoundError) as exc:
        print("Setup stopped:", exc)
        sys.exit(1)
    except Exception as exc:
        print("Setup stopped:", type(exc).__name__, getattr(exc, "sqlstate", ""))
        print("Check Docker Desktop, the database log, and the README.")
        sys.exit(1)
