"""Container access control and minimal, query-free request logs."""

import base64
import hashlib
import hmac
import logging
import os
import time
from pathlib import Path

from dotenv import dotenv_values
from fastapi import Request
from fastapi.responses import JSONResponse, Response
from . import database

LOG = logging.getLogger("uvicorn.error")


def password_ok(header, digest):
    if len(digest) != 64 or len(header) > 512:
        return False
    try:
        scheme, encoded = header.split(" ", 1)
        raw = base64.b64decode(encoded, validate=True)
        name, secret = raw.split(b":", 1)
    except (ValueError, TypeError):
        return False
    return (
        scheme.lower() == "basic"
        and name == b"oceanlens"
        and hmac.compare_digest(hashlib.sha256(secret).hexdigest(), digest)
    )


def configure():
    root = Path("/run/oceanlens")
    keys = dotenv_values(root / "runtime.env", interpolate=False)
    if not keys.get("APP_PASSWORD") or len(keys.get("LOGIN_HASH") or "") != 64:
        raise RuntimeError("Missing runtime secrets. Run Start-Stack.cmd.")
    database.STACK_PASSWORD = keys["APP_PASSWORD"]
    os.environ["GFW_API_TOKEN"] = (
        dotenv_values(root / "provider.env", interpolate=False).get("GFW_API_TOKEN") or ""
    )
    return keys["LOGIN_HASH"]


async def gate(request: Request, call_next):
    started = time.monotonic()
    path = request.url.path
    if path not in ("/health", "/ready") and not password_ok(
        request.headers.get("authorization", ""), request.app.state.login_hash
    ):
        return JSONResponse(
            {"detail": "Sign in with the local dashboard account."},
            401,
            headers={"WWW-Authenticate": 'Basic realm="OceanLens"'},
        )
    if request.headers.get("sec-fetch-site") == "cross-site":
        return JSONResponse({"detail": "Cross-site request denied."}, 403)
    if request.method not in ("GET", "HEAD"):
        origin = request.headers.get("origin")
        if origin and origin != ("http://" + request.headers.get("host", "")):
            return JSONResponse({"detail": "Use the local OceanLens address."}, 403)
    if request.app.state.read_only and (
        request.method not in ("GET", "HEAD")
        or (path.rstrip("/") == "/api/events" and request.query_params.get("source") == "live")
    ):
        return JSONResponse({"detail": "This stack is in read-only mode."}, 403)
    if path == "/session":
        return Response(status_code=204)
    response = await call_next(request)
    route = getattr(request.scope.get("route"), "path", "unmatched")
    LOG.info(
        "method=%s route=%s status=%d duration_ms=%.1f",
        request.method,
        route,
        response.status_code,
        1000 * (time.monotonic() - started),
    )
    return response


def ready():
    try:
        with database.connect() as conn:
            conn.execute(
                "SELECT postgis_lib_version(),(SELECT 1 FROM ocean_month LIMIT 1),(SELECT 1 FROM ocean_event LIMIT 1)"
            ).fetchone()
        return {"status": "ready", "database": "ok"}
    except Exception:
        return JSONResponse({"status": "unavailable", "database": "unavailable"}, 503)
