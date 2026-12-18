# OceanLens HTTP API

[Project](../README.md) · [Local stack OpenAPI contract](openapi.json) · [Access controls](../SECURITY.md)

Use the URL printed by the launcher. The default Docker address is `http://127.0.0.1:8090`. Nginx forwards API traffic to one FastAPI worker. Sign in to the local dashboard and open **API docs** for the interactive explorer at `/docs`. The machine-readable endpoint is `/openapi.json`. The generated contract in this directory adds the stack's Basic authentication and public probe exceptions to the route definitions.

The stack uses the credentials in `.oceanlens-private/login.txt`. The local username is `oceanlens`. The browser supplies the password after the first prompt. Use the password prompt in curl to avoid entering credentials in command history. The provider token stays in the backend. The development launcher serves the sample on port 8003 or its printed fallback and has no authentication.

## Read the sample

From Windows CMD with the Docker stack running, run these requests separately.

```bat
curl.exe -fsS http://127.0.0.1:8090/ready
curl.exe -fsS -u oceanlens "http://127.0.0.1:8090/api/dashboard?source=sample"
curl.exe -fsS -u oceanlens "http://127.0.0.1:8090/api/months?year=2025"
```

The second response contains these fields alongside the actual events.

```json
{
  "source": "sample",
  "total_matching_events": 2543,
  "returned": 10,
  "page_vessels": 10,
  "page_event_hours": 31.731,
  "partial": true
}
```

The first page accounts for 31.731 hours inside January. The upstream total counts all matches for the month. Sample rows alone cannot reproduce monthly totals.

## Routes

| Request | Inputs and result |
| --- | --- |
| `GET /health` | Public process probe with version and a boolean indicating whether a token is configured. |
| `GET /ready` | Public PostGIS and table check. Returns 503 when storage is unavailable, including a sample-only setup without a database. |
| `GET /api/region` | GeoJSON for the Sri Lankan EEZ, region 8346. |
| `GET /api/events` | One page. Defaults to the bundled sample. Optional `source=database` or `source=live`. See pagination below. |
| `GET /api/dashboard` | `source=database` by default. Reads a complete saved 2025 month, `month=1` through `12`. The sample supports January only. |
| `GET /api/months` | Complete snapshots for `year=2024`, `2025` (default) or `2026`. Missing months are omitted. |
| `GET /api/marine` | Daily 2025 marine and atmospheric values for 16 offshore sites. The response lists column order in `fields`. |
| `GET /api/sync` | Poll the sync job's `status`, completed and skipped months, and progress. |
| `POST /api/sync` | Header `X-OceanLens: sync`. JSON example `{"year":2025,"months":[1,2],"refresh":false}`. Returns 202. |
| `POST /api/sync/stop` | Header `X-OceanLens: sync`. Signals the worker to stop. Completed months stay saved. |
| `GET /api/ml` | Read job `state` and the current report if its data and code signature matches. |
| `POST /api/ml/train` | Header `X-OceanLens: train`. Requires all months of 2025 to train. Returns 202. |
| `GET /api/optimization` | Read the selected report. Query parameters `start` and `quarter` are years, both default to 2025. |
| `POST /api/optimization/run` | Header `X-OceanLens: optimize`. JSON example `{"start":2025,"quarter":2026}`. Returns 202. |

### Dates, pagination and jobs

Use ISO calendar dates in UTC. The start is inclusive and the end exclusive. An events query accepts 1–31 days, a nonnegative offset and a limit of 1–100. The sample fixes these to January 2025, offset 0 and limit 10. Database mode accepts one complete calendar month of 2025. Live mode sends a provider request. Use the returned `next_offset` until it is null. A position estimates the location of an event. Hours measure overlap with the time window.

For POST requests with a body set `Content-Type: application/json`. Sync supports 2024 and 2025 plus January–March 2026. Refreshing replaces selected months after each one validates. Use only an authorized provider account. Optimization accepts a start year of 2024 or 2025. Test quarter 2025 means October–December 2025 and 2026 means January–March 2026. Every required training and test month must share one dataset version.

A 202 response acknowledges a job. Check the corresponding GET endpoint every few seconds for completion or an error. Sync reports `complete`, `stopped` or `error`. Model jobs report `ready` or `error`. Process restarts can interrupt active jobs. Committed data and saved reports persist.

| HTTP status | What to check |
| --- | --- |
| 401 or 403 | Local login, request origin or read-only mode. |
| 404 | The requested snapshot may be missing. Check saved months. |
| 409 | A job of this type is already running. |
| 422 | Check dates, parameters, request body and the operation header. |
| 429 | Pause and inspect local limits or upstream quota. |
| 502 or 503 | Inspect readiness, provider connectivity and configuration. |

[Powered by Global Fishing Watch.](https://globalfishingwatch.org/) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) · [Sources and processing](guide.md#source-and-interpretation)
