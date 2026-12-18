"""Run from the repository root using python -m deploy.stack. No third-party host packages."""

import argparse
import base64
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = ROOT / ".oceanlens-private"
BACKUPS = ROOT / "backups"
COMPOSE = [
    "docker",
    "compose",
    "-p",
    "oceanlens",
    "--env-file",
    ".env.postgis",
    "-f",
    "compose.yaml",
    "-f",
    "compose.stack.yaml",
]
PSQL = [
    "exec",
    "-T",
    "db",
    "psql",
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-U",
    "oceanlens",
    "-d",
    "oceanlens",
]
SNAPSHOT = """SELECT m.month_start,m.dataset,m.expected,m.synced_at,e.event_id,e.started,e.ended,
 e.vessel_id,e.vessel_name,e.flag,e.location
 FROM ocean_month m LEFT JOIN ocean_event e USING(month_start)"""
EXPORT = f"COPY ({SNAPSHOT} ORDER BY m.month_start,e.event_id) TO STDOUT WITH (FORMAT binary)"
STAGE = f"CREATE TEMP TABLE incoming ON COMMIT DROP AS {SNAPSHOT} WITH NO DATA"
CHECK = """DO $check$
BEGIN
 IF EXISTS(SELECT 1 FROM incoming WHERE month_start IS NULL OR dataset IS NULL OR expected IS NULL
          OR expected<0 OR synced_at IS NULL OR (event_id IS NOT NULL AND
          (started IS NULL OR ended IS NULL OR ended<started OR location IS NULL))) OR
    EXISTS(SELECT month_start FROM incoming GROUP BY month_start
          HAVING count(DISTINCT (dataset,expected,synced_at))<>1 OR count(event_id)<>max(expected)
          OR count(DISTINCT event_id)<>max(expected) OR count(*)<>greatest(1,max(expected))) THEN
  RAISE EXCEPTION 'Invalid or incomplete archive';
 END IF;
END $check$"""
APPLY = """DO $apply$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM incoming) THEN RAISE EXCEPTION 'Empty archive'; END IF;
END $apply$;
LOCK TABLE ocean_month,ocean_event IN ACCESS EXCLUSIVE MODE;
DELETE FROM ocean_month;
INSERT INTO ocean_month SELECT DISTINCT month_start,dataset,expected,synced_at FROM incoming;
INSERT INTO ocean_event (month_start,event_id,started,ended,vessel_id,vessel_name,flag,location)
 SELECT month_start,event_id,started,ended,vessel_id,vessel_name,flag,location
 FROM incoming WHERE event_id IS NOT NULL;"""


def compose(*args, **kw):
    return subprocess.run(COMPOSE + list(args), cwd=ROOT, check=True, **kw)


def sql(query):
    return (
        compose(*PSQL, "-At", input=query.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        .stdout.decode()
        .strip()
    )


def exclusive(path, text):
    with path.open("x", encoding="utf8", newline="\n") as f:
        f.write(text)


def setup():
    PRIVATE.mkdir(mode=0o700, exist_ok=True)
    (ROOT / ".oceanlens-ml").mkdir(exist_ok=True)
    env = ROOT / ".env.postgis"
    if not env.exists():
        volumes = subprocess.check_output(
            ["docker", "volume", "ls", "--format", "{{.Name}}"], text=True
        )
        if "oceanlens_ocean_data" in volumes.splitlines():
            raise RuntimeError(
                "Restore the original .env.postgis in this folder. A saved Docker volume already exists."
            )
        exclusive(
            env,
            "POSTGRES_USER=oceanlens\nPOSTGRES_DB=oceanlens\nPOSTGRES_PASSWORD="
            + secrets.token_hex(24)
            + "\n",
        )
    if not (ROOT / ".env").exists():
        exclusive(ROOT / ".env", "GFW_API_TOKEN=\n")
    login = PRIVATE / "login.txt"
    if not login.exists() and (PRIVATE / "runtime.env").exists():
        raise RuntimeError("Missing local login. Restore the .oceanlens-private folder.")
    if not login.exists():
        exclusive(login, "Username: oceanlens\nPassword: " + secrets.token_urlsafe(24) + "\n")
    pw = read_password()
    runtime = PRIVATE / "runtime.env"
    if not runtime.exists():
        exclusive(
            runtime,
            "APP_PASSWORD="
            + secrets.token_hex(32)
            + "\nLOGIN_HASH="
            + hashlib.sha256(pw.encode()).hexdigest()
            + "\n",
        )
        if os.name != "nt" and os.getuid() == 0:
            runtime.chmod(0o644)
    content = runtime.read_text()
    key = re.search(r"^APP_PASSWORD=([a-f0-9]{64})$", content, re.M)
    if not key or ("LOGIN_HASH=" + hashlib.sha256(pw.encode()).hexdigest()) not in content:
        raise RuntimeError(
            "Missing or mismatched login and runtime files. Restore the .oceanlens-private folder."
        )
    return key[1]


def read_password():
    line = (PRIVATE / "login.txt").read_text().splitlines()[-1]
    if not re.fullmatch(r"Password: [a-zA-Z0-9_-]{32}", line):
        raise RuntimeError("Invalid local login file.")
    return line.split()[-1]


def initialize(key):
    if not re.fullmatch("[a-f0-9]{64}", key):
        raise ValueError("Invalid runtime secret")
    schema = (ROOT / "backend/schema.sql").read_text()
    sql(
        schema
        + """
    DO $role$
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='oceanlens_app') THEN
          CREATE ROLE oceanlens_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
        END IF;
        IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='oceanlens_app' AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication)) THEN
           RAISE EXCEPTION 'Unexpected privileged account';
        END IF;
    END $role$;
    ALTER ROLE oceanlens_app PASSWORD '"""
        + key
        + """';
    GRANT USAGE ON SCHEMA public TO oceanlens_app;
    GRANT SELECT, INSERT, DELETE ON ocean_month, ocean_event TO oceanlens_app;
    """
    )


def checksum(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def check_archive(path, apply=False):
    sha = path.with_suffix(".sha256")
    if path.suffix != ".olcopy" or not sha.is_file() or checksum(path) != sha.read_text().strip():
        raise RuntimeError("Checksum failed. Keep the original .olcopy and .sha256 together.")
    cmds = [
        *PSQL,
        "-1",
        "-c",
        STAGE,
        "-c",
        "COPY incoming FROM STDIN WITH (FORMAT binary)",
        "-c",
        CHECK,
        "-c",
        "SELECT count(DISTINCT month_start) AS months, count(event_id) AS event_rows FROM incoming",
    ]
    if apply:
        cmds += ["-c", APPLY]
    with path.open("rb") as stream:
        compose(*cmds, stdin=stream)


def backup():
    BACKUPS.mkdir(mode=0o700, exist_ok=True)
    path = BACKUPS / (
        "oceanlens-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ") + ".olcopy"
    )
    part = path.with_suffix(".partial")
    try:
        with part.open("xb") as out:
            compose(*PSQL, "-c", EXPORT, stdout=out)
        with part.open("rb") as f:
            if f.read(11) != b"PGCOPY\n\xff\r\n\0":
                raise RuntimeError("Invalid PostgreSQL backup stream.")
        part.replace(path)
        exclusive(path.with_suffix(".sha256"), checksum(path) + "\n")
        check_archive(path)
    except Exception:
        for file in (part, path, path.with_suffix(".sha256")):
            file.unlink(missing_ok=True)
        raise
    print("Verified snapshot:", path, flush=True)
    return path


def available(port):
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            return False
        return True


def configure_port():
    if os.name != "nt" and os.getuid() != 0:
        os.environ["OCEANLENS_UID"] = str(os.getuid())
        os.environ["OCEANLENS_GID"] = str(os.getgid())
    f = PRIVATE / "port.txt"
    value = os.getenv("OCEANLENS_PORT") or (f.read_text().strip() if f.is_file() else "8090")
    if not value.isdecimal() or not 1024 <= int(value) <= 65535:
        raise RuntimeError("Choose a local port between 1024 and 65535.")
    os.environ["OCEANLENS_PORT"] = value
    return int(value)


class LocalOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Unexpected redirect from local dashboard.")


def web_binding():
    result = subprocess.run(
        COMPOSE + ["port", "web", "8080"],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    return result.stdout.strip() if result.returncode == 0 else ""


def request(port, path, auth=True):
    headers = {}
    if auth:
        encoded = base64.b64encode(("oceanlens:" + read_password()).encode()).decode()
        headers["Authorization"] = "Basic " + encoded
    url = "http://127.0.0.1:" + str(port) + path
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), LocalOnly())
    with opener.open(urllib.request.Request(url, headers=headers), timeout=6) as r:
        return r.read()


def wait_db():
    for _ in range(60):
        try:
            # Docker's temporary initialization server accepts local socket queries.
            # Wait for the final TCP listener before making schema changes.
            compose(
                "exec", "-T", "db", "pg_isready", "-q", "-h", "127.0.0.1",
                "-U", "oceanlens", "-d", "oceanlens", "-t", "2",
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            if sql("SELECT 1;") == "1":
                return
        except subprocess.CalledProcessError:
            pass
        time.sleep(2)
    raise RuntimeError(
        "PostGIS is unavailable. Check Docker Desktop and the original .env.postgis file."
    )


def start(port, ci=False, release=None):
    key = setup()
    print("Checking Docker, the existing OceanLens volume and local configuration...", flush=True)
    # Do not send credentials to an unrelated service on an occupied port.
    if not available(port) and web_binding() != "127.0.0.1:" + str(port):
        if os.getenv("OCEANLENS_FIXED_PORT") == "1":
            raise RuntimeError("Requested port is busy.")
        port = next((v for v in range(8090, 8110) if available(v)), None)
        if not port:
            raise RuntimeError("Set OCEANLENS_PORT to a free port.")
    os.environ["OCEANLENS_PORT"] = str(port)
    if release:
        if not re.fullmatch(r"ghcr\.io/[a-z0-9_.-]+/[a-z0-9_.-]+:[0-9a-f]{40}", release):
            raise RuntimeError("Use the release reference from the CI summary.")
        prefix, tag = release.split(":")
        for service in ["api", "web"]:
            os.environ["OCEANLENS_" + service.upper() + "_IMAGE"] = (
                prefix + "-" + service + ":" + tag
            )
    compose("config", "--quiet")
    compose("up", "-d", "db")
    wait_db()
    first = PRIVATE / "first-backup.done"
    if sql("SELECT to_regclass('public.ocean_month') IS NOT NULL;") == "t" and (
        release or not first.exists()
    ):
        backup()
        first.touch()
    try:
        initialize(key)
    except subprocess.CalledProcessError as exc:
        # PostgreSQL can echo SQL containing the new role password.
        raise RuntimeError(
            f"Database schema or role setup failed (exit {exc.returncode}). "
            "SQL output withheld to protect credentials."
        ) from None
    print("Preparing API and web images. First build requires internet.", flush=True)
    if release:
        compose("pull", "api", "web")
    else:
        compose("build", "api", "web")
    compose("up", "-d", "--no-build", "api", "web")
    if web_binding() != "127.0.0.1:" + str(port):
        raise RuntimeError("Unable to verify the dashboard port.")
    (PRIVATE / "port.txt").write_text(str(port))
    for _ in range(50):
        try:
            if json.loads(request(port, "/ready", auth=False))[
                "status"
            ] == "ready" and b'id="root"' in request(port, "/"):
                break
        except (OSError, ValueError):
            pass
        time.sleep(2)
    else:
        raise RuntimeError(
            "Web readiness failed. Run Stack-Status.cmd and check docker compose logs."
        )
    url = "http://127.0.0.1:" + str(port) + "/"
    print("OceanLens ready:", url, "\nLocal login file:", PRIVATE / "login.txt")
    if not ci and os.name == "nt":
        os.startfile(str(PRIVATE / "login.txt"))
        webbrowser.open_new_tab(url)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "action", choices=["start", "stop", "status", "logs", "backup", "verify", "restore"]
    )
    parser.add_argument("file", nargs="?")
    parser.add_argument("--release")
    parser.add_argument("--ci", action="store_true")
    args = parser.parse_args()
    port = configure_port()
    if args.action == "start":
        return start(port, args.ci, args.release)
    if args.action == "stop":
        return compose("stop", "web", "api")
    if args.action == "logs":
        return compose("logs", "--tail", "80", "web", "api")
    if args.action == "status":
        compose("ps")
        if web_binding() != "127.0.0.1:" + str(port):
            raise RuntimeError("Run Start-Stack.cmd to start the local dashboard.")
        for path in [
            "/health",
            "/ready",
            "/api/months",
            "/api/months?year=2026",
            "/api/months?year=2024",
        ]:
            data = json.loads(request(port, path))
            print(path, len(data) if isinstance(data, list) else data)
        return
    if args.action == "backup":
        return backup()
    name = args.file or input("Drag a trusted .olcopy snapshot here, then press Enter: ")
    path = Path(name.strip().strip('"')).resolve()
    check_archive(path)
    if args.action == "verify":
        return
    if input("This replaces ALL saved months. Type RESTORE to apply: ") != "RESTORE":
        print("No changes made.")
        return
    compose("stop", "web", "api")
    backup()
    check_archive(path, apply=True)
    print("Restore committed. Run Start-Stack.cmd.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        print(
            "Command failed. Check Docker, the database service, and local files. Exit code",
            exc.returncode,
        )
        sys.exit(1)
    except (OSError, RuntimeError, ValueError, EOFError) as exc:
        print("Stopped:", exc)
        sys.exit(1)
