"""End-to-end checks for a fresh, disposable GitHub-hosted runner only."""

import json
import os
import re
from urllib.error import HTTPError
from . import stack as s


def main():
    if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("OCEANLENS_RUNNER") != "github-hosted":
        raise SystemExit("Use the workflow on an ephemeral GitHub-hosted runner.")
    port = s.configure_port()
    if s.web_binding() != f"127.0.0.1:{port}" or s.sql("SELECT count(*) FROM ocean_month;") != "0":
        raise SystemExit("Requires an isolated stack with a fresh database.")

    def get(path):
        return json.loads(s.request(port, path))

    def denied(path):
        try:
            s.request(port, path, auth=False)
        except HTTPError as exc:
            assert exc.code == 401 and "Basic" in exc.headers.get("WWW-Authenticate", "")
        else:
            raise AssertionError("Unauthenticated request succeeded")

    denied("/")
    denied("/api/months")
    assert get("/ready")["status"] == "ready"
    assert get("/health")["version"] == "0.10.0"
    assert not get("/health")["token_configured"]
    page = s.request(port, "/").decode()
    script = re.search(r'src="(/assets/[^"]+\.js)"', page)[1]
    denied(script)
    assert len(s.request(port, script)) > 1000
    assert get("/api/dashboard?source=sample")["returned"] == 10
    assert len(get("/api/marine")["sites"]) == 16
    assert get("/api/months") == []
    s.compose(
        "exec",
        "-T",
        "api",
        "python",
        "-c",
        "from backend import main,launch; launch.verify(); "
        "from pathlib import Path; p=Path('/app/.oceanlens-ml/.ci-check'); "
        "p.write_text('ok'); p.unlink()",
    )
    s.sql("""INSERT INTO ocean_month VALUES
        ('2025-01-01','ci',1,now()),('2025-02-01','ci',0,now());
        INSERT INTO ocean_event(month_start,event_id,started,ended,vessel_id,location)
        VALUES('2025-01-01','ci-row','2025-01-02 00:00Z','2025-01-02 01:00Z',
        'ci-id',ST_SetSRID(ST_MakePoint(80.25,5.75),4326));""")
    assert get("/api/dashboard?month=1")["page_event_hours"] == 1
    path = s.backup()
    s.sql("DELETE FROM ocean_month WHERE dataset='ci';")
    assert get("/api/months") == []
    s.check_archive(path, apply=True)
    assert [m["events"] for m in get("/api/months")] == [1, 0]
    assert s.sql("SELECT ST_AsText(location) FROM ocean_event;") == "POINT(80.25 5.75)"
    assert s.sql("SELECT has_table_privilege('oceanlens_app','ocean_month','TRUNCATE');") == "f"
    print("Protected dashboard, restricted API role, PostGIS and restore checks passed.")


if __name__ == "__main__":
    main()
