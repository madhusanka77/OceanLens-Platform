![OceanLens • Fishing activity and marine weather in Sri Lanka’s EEZ. The map shows 16 offshore weather locations, with Matara south highlighted.](docs/media/oceanlens.svg)

[![CI status](https://github.com/madhusanka77/OceanLens-Platform/actions/workflows/oceanlens.yml/badge.svg?branch=main)](https://github.com/madhusanka77/OceanLens-Platform/actions/workflows/oceanlens.yml) **[Live Demo](https://ocean-lens-platform.vercel.app/)** · [Run locally](#run-the-demo-locally) · [Forecast results](#forecast-results) · [Architecture](#architecture) · [API](docs/api.md) · [User guide](docs/guide.md)

**OceanLens** maps apparent fishing activity in Sri Lanka’s exclusive economic zone (EEZ). Select an area to see which vessels recorded the most apparent fishing hours, compare daily activity with wave height and wind, or test how well yesterday’s activity predicts today’s total.

| [Fishing overview](docs/media/overview.png) | [Marine weather](docs/media/weather.png) |
|:---:|:---:|
| [![Ten sample events on the activity map, daily fishing hours and vessel rankings](docs/media/overview.png)](docs/media/overview.png) | [![Wave height at Matara south alongside nearby fishing hours](docs/media/weather.png)](docs/media/weather.png) |

[Powered by Global Fishing Watch.](https://globalfishingwatch.org/) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) · Weather from [Open-Meteo](https://open-meteo.com/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Try the demo

[Open OceanLens in your browser](https://ocean-lens-platform.vercel.app/) to explore 10 sample fishing events from January 2025 and marine weather estimates for 16 offshore locations. The read-only demo needs no sign-in or installation.

### Explore January 2025

1. **Overview** shows 10 events and **31.73 event hours**. These are the first 10 of 2,543 matching events. Days without sample records have unknown activity.
2. **Event explorer** shows an event that started on December 31. Only the hours after midnight UTC count toward January. Use **Select area** on the activity map to narrow the list.
3. **Marine weather** → **Matara south** → **Wave height** shows a January average of **1.52 m**. Change the fishing radius to see which events fall nearby. The small sample cannot establish a weather effect.

For monthly trends, seasonal comparisons and model training, [run the database stack](#run-the-database-stack) and load complete months.

### Run the demo locally

The demo runs locally with **Python 3.11 or 3.12**. It includes the compiled dashboard, a fishing sample and daily weather estimates for 16 offshore locations in 2025. You only need an internet connection to download the project and install dependencies. The demo runs without Docker, Node.js or an API key.

[Download the ZIP](https://github.com/madhusanka77/OceanLens-Platform/archive/refs/heads/main.zip) and extract it, or clone the repository.

```sh
git clone https://github.com/madhusanka77/OceanLens-Platform.git
cd OceanLens-Platform
```

**Windows** · Double-click `Start.cmd` in the project folder. It creates a virtual environment, installs the dependencies and opens the dashboard.

<details>
<summary><strong>macOS and Linux</strong> · Run from the project folder</summary>

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m backend.serve
```

</details>

Open the sample URL printed in the terminal, usually [127.0.0.1:8003/#sample](http://127.0.0.1:8003/#sample). This development server has no login. Keep it on your computer and press **Ctrl+C** to stop it.

## Forecast results

How much does a model improve on simply repeating yesterday’s total? In a **90-day historical test** from January through March 2026, the validation-selected ensemble reduced mean absolute error by **4.02 event hours per day (3.4%)**.

| One-day estimate | Mean absolute error | Root mean squared error |
| --- | ---: | ---: |
| Previous day | 118.58 h | 143.85 h |
| **Selected ensemble** | **114.56 h** | **140.30 h** |
| XGBoost, depth 2, predicting change | 111.64 h | 137.39 h |

The ensemble averaged the previous day’s total and a Random Forest estimate. XGBoost scored better on the test quarter, but model selection had already finished. The ensemble’s 80% prediction intervals covered **75.6%** of observed days.

These results come from a separate local archive. Reproducing them requires authorized historical data for January 2025 through March 2026. The test measures apparent fishing hours across vessels. It cannot predict fish abundance or catch.

[Evaluation method and limitations](docs/evaluation.md) · [Walk-forward validation](docs/guide.md#evaluation-design) · [Hotspot analysis](docs/guide.md#optimization)

## Architecture

![The browser connects through Nginx to FastAPI, which reads local data, manages PostGIS snapshots and runs model jobs.](docs/architecture.svg)

| Component | Role |
| --- | --- |
| [React, TypeScript and MapLibre GL JS](frontend/src) | Explore points, clusters, heatmaps and hotspots. Export filtered data as CSV or a PDF report. |
| [FastAPI](backend/main.py) | Validate date ranges, paginate events and coordinate data sync and model jobs. |
| [PostgreSQL 16 and PostGIS](backend/schema.sql) | Index event locations and replace one complete monthly snapshot per transaction. |
| [pandas, scikit-learn and XGBoost](backend/tuning.py) | Compare one-day estimates with baselines and evaluate the top five offshore cells. |
| [Docker Compose and Nginx](compose.stack.yaml) | Serve the compiled dashboard locally and keep provider credentials on the server. |

### Run the database stack

Use Python 3.11+ and Docker Compose v2 with Linux x86-64 containers. On Windows, run `Start-Stack.cmd`. On other systems, run `python -m deploy.stack start` from the project root.

Open the printed address, normally [127.0.0.1:8090](http://127.0.0.1:8090). The launcher stores local credentials in `.oceanlens-private/login.txt`. Keep that file private. The stack uses local HTTP and should stay on your computer.

A new database starts empty. Choose **Saved sample** for a preview. Starting the stack makes no fishing API requests. Review [provider access](SECURITY.md#provider-access) first. For an existing installation, keep its original project folder, credentials and Docker volume together.

[Setup guide](docs/guide.md#local-stack-on-windows) · [Backups and recovery](docs/guide.md#operation-and-recovery) · [Security](SECURITY.md)

### Host a read-only demo on Vercel

Import this repository with the root directory set to `./`. The settings in [vercel.json](vercel.json) build the dashboard from the January sample and the marine archive. Leave environment variables empty. The public site has no database, sync jobs or model training. Use the local stack for those features.

To preview the same build, run `npm ci` and `npm run build:demo` in `frontend`, then run `python -m http.server 4173 --bind 127.0.0.1 --directory dist`. Open [the preview](http://127.0.0.1:4173/).

## Development

Use an activated Python 3.12 environment and Node.js 24. From the repository root, install the Linux x86-64 dependencies below. On Windows, use `python -m pip install -r requirements-ml.txt` for the first command.

```sh
python -m pip install -r deploy/requirements-linux.txt
cd frontend
npm ci
npm test
npm run build
cd ..
python -m unittest -q
python -m tools.export_api --check
```

Vite writes to `backend/web`. Include the rebuilt bundle when editing the frontend because Docker uses it directly. After staging changes, run `python -m tools.release_check` to scan the Git index for common credentials and private files.

[GitHub Actions](.github/workflows/oceanlens.yml) tests the dashboard, API and models, then starts a disposable Docker stack to check authentication, database permissions and backup restoration. Publishing images requires a manual run on `main`.

## Data and credits

- **Fishing events** · [Powered by Global Fishing Watch.](https://globalfishingwatch.org/) The sample contains selected fields from the first page of `public-global-fishing-events:v5.0` under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Event positions are estimates. They cannot establish vessel routes, catches or violations.
- **Maritime boundary** · The Sri Lankan EEZ comes through Global Fishing Watch’s `public-eez-areas` dataset. The original source is the Flanders Marine Institute (VLIZ), [Marine Regions, MRGID 8346](https://www.marineregions.org/eezdetails.php?mrgid=8346). [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Terms of use](https://www.marineregions.org/disclaimer.php).
- **Marine weather** · OceanLens aggregates [Open-Meteo](https://open-meteo.com/) estimates to daily values under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [weather methods and credits](docs/guide.md#weather-sources-and-optional-rebuild) for the Copernicus and ERA5 sources.
- **Maps** · The header plots the [16 configured locations](backend/data/locations.json) over simplified Natural Earth coastlines. The dashboard uses NASA Blue Marble imagery via GIBS and Natural Earth coastlines. [Map sources](docs/guide.md#map-imagery) · [Third-party notices](THIRD-PARTY.txt).

An independent, non-commercial educational project by [S. Pathum Madhusanka](https://github.com/madhusanka77). Third-party licenses apply to their respective materials. This repository does not grant a separate open-source license for the original code.
