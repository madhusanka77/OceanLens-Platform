"""Generate the contract for the authenticated Docker stack from the FastAPI routes."""

from copy import deepcopy
from pathlib import Path
import json
import sys
from backend.main import app

OUTPUT = Path(__file__).resolve().parents[1] / "docs" / "openapi.json"


def contract():
    spec = deepcopy(app.openapi())
    spec["info"]["title"] = "OceanLens local stack"
    spec["servers"] = [{"url": "http://127.0.0.1:8090", "description": "Default loopback port"}]
    spec["components"]["securitySchemes"] = {"localLogin": {"type": "http", "scheme": "basic"}}
    spec["security"] = [{"localLogin": []}]
    for path in ("/health", "/ready"):
        spec["paths"][path]["get"]["security"] = []
    spec["paths"]["/ready"]["get"]["responses"]["503"] = {
        "description": "PostGIS or data tables unavailable"
    }
    return spec


if __name__ == "__main__":
    value = json.dumps(contract(), ensure_ascii=False, sort_keys=True, indent=2) + "\n"
    if "--check" in sys.argv:
        if json.loads(OUTPUT.read_text(encoding="utf8")) != json.loads(value):
            sys.exit(
                "Contract changed. Run python -m tools.export_api and review docs/openapi.json."
            )
        print("All documented API paths and authentication settings match.")
    else:
        OUTPUT.write_text(value, encoding="utf8", newline="\n")
