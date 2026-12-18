"""Sri Lanka EEZ monthly snapshots. No connection or API traffic at import."""

from datetime import datetime, timezone
from pathlib import Path
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
STACK_PASSWORD = None
DB_ENV = ROOT / ".env.postgis"
SCHEMA = Path(__file__).with_name("schema.sql")
INSERT = """
    INSERT INTO ocean_event
        (month_start,event_id,started,ended,vessel_id,vessel_name,flag,location)
    VALUES (%s,%s,%s,%s,%s,%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326))
"""


def connect():
    import psycopg

    password = STACK_PASSWORD or dotenv_values(DB_ENV).get("POSTGRES_PASSWORD")
    if not password:
        raise RuntimeError("Run Start-Database.cmd first.")
    return psycopg.connect(
        host="db" if STACK_PASSWORD else "127.0.0.1",
        port=5432 if STACK_PASSWORD else 55432,
        dbname="oceanlens",
        user="oceanlens_app" if STACK_PASSWORD else "oceanlens",
        password=password,
        connect_timeout=3,
        options="-c timezone=UTC -c statement_timeout=30000",
    )


def initialize(db):
    db.execute(SCHEMA.read_text(encoding="utf-8"))
    return db.execute("SELECT postgis_lib_version()").fetchone()[0]


def utc(day):
    return datetime.combine(day, datetime.min.time(), timezone.utc)


def record(start, end, event):
    a, b = (datetime.fromisoformat(event[key]) for key in ("start", "end"))
    if b < a or a >= utc(end) or b < utc(start):
        raise ValueError("Invalid event window")
    x, y = (float(event["position"][k]) for k in ("lon", "lat"))
    if not (-180 <= x <= 180 and -90 <= y <= 90 and event["id"]):
        raise ValueError("Invalid position or event ID")
    v = event.get("vessel") or {}
    return (start, event["id"], a, b, v.get("id"), v.get("name"), v.get("flag"), x, y)


def collect(fetch, start, end, progress=lambda *_: None):
    """Validate a single dataset version and a contiguous, complete set of distinct IDs."""
    rows = {}
    offset = 0
    target = None
    for _ in range(500):
        page = fetch(start, end, offset, 100)
        count = page["total"]
        dataset = page["metadata"]["datasets"][0]
        if not isinstance(count, int) or not 0 <= count <= 50000:
            raise ValueError("Unexpected total")
        if target is None:
            target = (count, dataset)
        if target != (count, dataset) or page["offset"] != offset:
            raise ValueError("Dataset or page changed during sync")
        entries = page["entries"]
        for e in entries:
            if e["id"] in rows:
                raise ValueError("Duplicate event across pages")
            rows[e["id"]] = record(start, end, e)
        progress(len(rows), count)
        if len(rows) == count:
            return dataset, list(rows.values())
        if not entries or len(rows) > count or page.get("nextOffset") != len(rows):
            raise ValueError("Incomplete event list")
        offset = page["nextOffset"]
    raise ValueError("Sync exceeds local page cap")


def replace_month(db, start, dataset, rows):
    # One transaction. Concurrent readers see either the previous month or the entire new one.
    db.execute("DELETE FROM ocean_month WHERE month_start=%s", (start,))
    db.execute(
        "INSERT INTO ocean_month(month_start,dataset,expected) VALUES (%s,%s,%s)",
        (start, dataset, len(rows)),
    )
    if rows:
        with db.cursor() as cur:
            cur.executemany(INSERT, rows)


def month_stats(db, start, end):
    row = db.execute(
        """
        SELECT m.dataset, m.synced_at, m.expected, count(e.event_id),
               count(DISTINCT e.vessel_id),
               coalesce(sum(extract(epoch FROM
                   (least(e.ended,%s) - greatest(e.started,%s))))
                   FILTER (WHERE e.event_id IS NOT NULL),0)
        FROM ocean_month m LEFT JOIN ocean_event e USING(month_start)
        WHERE m.month_start=%s
        GROUP BY m.month_start,m.dataset,m.synced_at,m.expected
    """,
        (utc(end), utc(start), start),
    ).fetchone()
    if not row:
        return None
    dataset, stamp, expected, actual, vessels, seconds = row
    if actual != expected:
        raise RuntimeError("Incomplete snapshot")
    return dict(
        dataset=dataset,
        synced_at=stamp.isoformat(),
        events=actual,
        vessels=vessels,
        event_hours=round(float(seconds) / 3600, 3),
    )


def read_page(db, start, end, offset, limit):
    stats = month_stats(db, start, end)
    if stats is None:
        raise LookupError("No snapshot")
    rows = db.execute(
        """
        SELECT event_id,started,ended,vessel_id,vessel_name,flag,
               ST_X(location),ST_Y(location)
        FROM ocean_event WHERE month_start=%s
        ORDER BY started,event_id LIMIT %s OFFSET %s
    """,
        (start, limit, offset),
    ).fetchall()
    entries = [
        {
            "id": i,
            "start": a.isoformat(),
            "end": b.isoformat(),
            "vessel": {"id": v, "name": name, "flag": flag},
            "position": {"lon": x, "lat": y},
        }
        for i, a, b, v, name, flag, x, y in rows
    ]
    n = offset + len(rows)
    return {
        "metadata": {"datasets": [stats["dataset"]]},
        "entries": entries,
        "total": stats["events"],
        "offset": offset,
        "nextOffset": n if n < stats["events"] else None,
        "month": stats,
    }


def snapshot(start, end, offset, limit):
    with connect() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        return read_page(db, start, end, offset, limit)


def window(month, year=2025):
    from datetime import date

    if not 1 <= month <= 12:
        raise ValueError("Choose a valid month")
    return date(year, month, 1), date(year + month // 12, month % 12 + 1, 1)


def calendar_stats(year=2025):
    """Keep missing months distinct from genuine zero counts. Single read snapshot."""
    with connect() as db:
        records = db.execute(
            """
            WITH periods AS (
                SELECT month_start, dataset, expected, synced_at,
                    month_start::timestamptz AS left_edge,
                    (month_start + interval '1 month')::timestamptz AS right_edge
                FROM ocean_month
                WHERE month_start >= %s AND month_start < %s
            )
            SELECT m.month_start, m.dataset, m.expected, m.synced_at, count(e.event_id),
                count(e.event_id) FILTER (WHERE e.ended > m.left_edge AND e.ended > e.started),
                count(DISTINCT nullif(e.vessel_id,'')) FILTER (WHERE e.ended > m.left_edge AND e.ended > e.started),
                coalesce(sum(extract(epoch FROM least(e.ended,m.right_edge)-greatest(e.started,m.left_edge)))
                     FILTER (WHERE e.event_id IS NOT NULL AND e.ended > m.left_edge AND e.ended > e.started),0)
            FROM periods m LEFT JOIN ocean_event e USING(month_start)
            GROUP BY m.month_start,m.dataset,m.expected,m.synced_at
            ORDER BY m.month_start
        """,
            (window(1, year)[0], window(12, year)[1]),
        ).fetchall()
    return [
        dict(
            month=start.month,
            dataset=dataset,
            synced_at=stamp.isoformat(),
            events=events,
            vessels=vessels,
            hours=float(seconds) / 3600,
            stored=actual,
        )
        for start, dataset, expected, stamp, actual, events, vessels, seconds in records
        if actual == expected
    ]
