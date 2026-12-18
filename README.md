# OceanLens

**Historical fishing activity and marine weather in Sri Lanka’s exclusive economic zone**

[Try the sample](#try-the-sample) · [Architecture](#architecture) · [API guide](docs/api.md) · [Model evaluation](docs/evaluation.md) · [Operations](docs/guide.md) · [Security](SECURITY.md)

OceanLens lets you select an area on a map, see which vessels account for the most apparent fishing hours there, and compare daily activity with offshore weather. The same local database supports a separate question. How much better can a model estimate tomorrow’s total activity than simply reusing today’s value?

![OceanLens showing ten sample events on a map around Sri Lanka, daily activity and vessel rankings](docs/media/overview.png)

*The bundled sample contains the first 10 of 2,543 matching events in January 2025. Its 31.73 hours cover only those records. Days without sample records have unknown activity.* [Powered by Global Fishing Watch.](https://globalfishingwatch.org/) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)

## Try the sample

With Python 3.11 or 3.12 installed, double-click **Start.cmd** on Windows. It creates a virtual environment, installs dependencies and opens the local dashboard. Internet access is needed for the initial package installation. The sample runs without a provider token, Docker or a database.

On macOS or Linux, run these commands from the repository root.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m backend.serve
```

Open the address printed by the launcher with `/#sample` appended, usually [127.0.0.1:8003/#sample](http://127.0.0.1:8003/#sample). Keep this unauthenticated development server on your computer. Press Ctrl+C to stop it.

1. In **Activity map**, switch between point locations and hotspots. Draw a selection to filter the event list.
2. Open **Event explorer** and inspect an event that began in December. The January total includes only its overlap with January UTC.
3. In **Marine weather**, choose an offshore location and compare daily variables. Each location represents a model grid point. The sample has too little fishing coverage to infer a weather effect.

<details>
<summary>View the Matara south weather comparison</summary>

![Marine weather view with an offshore grid and a wave-height chart](docs/media/weather.png)

Weather estimates from [Open-Meteo](https://open-meteo.com/), aggregated to daily values under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Powered by Global Fishing Watch.](https://globalfishingwatch.org/)

</details>

## Architecture

![Local browser to Nginx and FastAPI, with optional provider calls, PostGIS, bundled files and local model reports](docs/architecture.svg)

| Layer | Implementation |
| --- | --- |
| Dashboard | React, TypeScript, Vite and MapLibre GL JS. The browser filters events, draws charts and generates CSV and PDF exports. |
| API | FastAPI validates time windows and paginated responses. One worker coordinates sync and model jobs. |
| Storage | PostgreSQL 16 and PostGIS store monthly snapshots and indexed event points. A refresh commits one complete month at a time. |
| Analysis | Python, pandas, scikit-learn and XGBoost support one-day estimates, comparison with baselines and hotspot evaluation. |
| Delivery | Docker Compose, Nginx and GitHub Actions. The stack serves prebuilt assets and keeps provider credentials on the server. |

### Run the database stack

Use Python 3.11+ and Docker Compose v2 with Linux x86-64 containers. Run **Start-Stack.cmd** on Windows or `python -m deploy.stack start` from the project root. Open the printed loopback address, normally [127.0.0.1:8090](http://127.0.0.1:8090). Find the generated local credentials in `.oceanlens-private/login.txt`.

A fresh stack has no saved months. Choose **Saved sample** to explore the interface. **Database** mode reads snapshots from your Docker volume. Full-year analytics and ML require complete saved months. Before using **Sync data** or live queries, check [account eligibility and data use](SECURITY.md#provider-access). The application makes no fishing API request on stack startup.

Run **Stack-Status.cmd** for readiness and month counts. See the [operations guide](docs/guide.md) for backup, recovery and controlled image delivery. The dashboard uses local HTTP. Do not expose it to the internet.

## What the models learned

In one historical evaluation over the 90 days of January–March 2026, the validation-selected ensemble reduced daily mean absolute error from **118.58 to 114.56 event hours** against the previous-day baseline. Its 80% intervals covered only 75.6% of observed totals. The [evaluation notes](docs/evaluation.md) explain the comparison, including a candidate with lower test error and the limits of the data.

Those figures come from a separate local archive. The repository includes the small January sample and weather snapshot. Reproducing the full evaluation requires authorized access to the relevant historical months.

## Development

Run the following commands from the repository root in an activated Python 3.12 environment with Node 24 available. The Linux dependency list targets x86-64. Windows developers can install `requirements-ml.txt` instead.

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

Vite writes to `backend/web`. Include that build when changing the frontend. The local Dockerfile uses the bundle directly. After staging changes, run `python -m tools.release_check` to check the Git index for common credentials and private files. The [workflow](.github/workflows/oceanlens.yml) also defines a Docker integration test on a disposable GitHub runner. Image publication requires an explicit manual run on main.

## Data and credits

[Powered by Global Fishing Watch.](https://globalfishingwatch.org/) The included January 2025 sample trims the first page of `public-global-fishing-events:v5.0` and includes the Sri Lankan EEZ boundary from `public-eez-areas` (8346). The data carry [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) conditions. Event locations are estimates. They cannot establish vessel routes, catches or legal violations.

[Open-Meteo](https://open-meteo.com/) provided marine and historical weather estimates. The project aggregates these to daily values for 16 sites. [Weather methods and credits](docs/guide.md#weather-sources-and-optional-rebuild) include Copernicus and ERA5 sources. The base map uses NASA Blue Marble imagery via GIBS and Natural Earth coastlines. See [map sources](docs/guide.md#map-imagery) and [third-party notices](THIRD-PARTY.txt).

An independent, non-commercial educational project by **S. Pathum Madhusanka**. Third-party licensing applies to the respective materials. This repository does not grant a separate open-source license for original code.

### Maritime Boundary Attribution

Sri Lanka EEZ (MRGID 8346) data sourced through Global Fishing Watch,
originally provided by the Flanders Marine Institute (VLIZ).

[Marine Regions](https://www.marineregions.org/eezdetails.php?mrgid=8346)
· [License and terms](https://www.marineregions.org/disclaimer.php)
