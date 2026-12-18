# OceanLens user and operations guide

[Project overview](../README.md) · [API guide](api.md) · [Security](../SECURITY.md)

## Local stack on Windows

Use a clean checkout for the sample. For an existing installation, keep its original
folder, local credentials, Docker context and named volume together. Work from
one copy at a time. The bundled dashboard is precompiled, so the local Docker
build installs the Python packages and copies the dashboard into Nginx.
Rebuild the frontend after editing its source.

1. Double-click **Start-Stack.cmd**. This uses Python 3.11+ on the host and Docker
   Compose v2. The container images target Linux x86-64. The first build downloads
   dependencies, including the CPU machine learning packages. No host npm install
   or Install-ML.cmd is needed for this stack. Allow the build to finish.
2. When ready, Windows opens the browser and the private login file
   `.oceanlens-private/login.txt`. Enter the username and password in the browser
   prompt. Never share that file or include it in a screenshot. The default URL
   is http://127.0.0.1:8090/ . If occupied, check CMD for the chosen port (8090–8109).
   The services run in the background after the CMD window closes.
3. Run **Stack-Status.cmd**. Look for ready status and saved month counts. An
   installation with all of 2025 and January through March 2026 saved
   should show 12 and 3 respectively. No GFW download is started on launch.
   If the counts are unexpected, check the project folder, Docker context and
   volume before using Sync data. If a cached ML result needs rebuilding, check
   the selected dates and run the corresponding model again.

The launcher uses project oceanlens, service db, volume oceanlens_ocean_data and
loopback database port 55432. Before initializing the app role on the first
upgrade with existing tables, it saves a verified backup under backups. A missing
.env.postgis alongside an existing volume stops startup. Restore the matching
private file. Generating a new password cannot unlock an old database.

For a new installation, start the stack and open /#sample for a preview. The
launcher creates a blank provider setting if needed. If you have confirmed eligibility and permission under the [provider terms](https://globalfishingwatch.org/our-apis/documentation/docs/license-rate-limits), put your personal token in
.env as shown in .env.example, then stop and start the stack before using Sync data.
Do not commit or send your token. Only download the months you need.

## Operation and recovery

| Windows file | Python command in the project folder | Purpose |
| --- | --- | --- |
| Start-Stack.cmd | python -m deploy.stack start | Build and start the stack |
| Stack-Status.cmd | python -m deploy.stack status | Check containers, health, readiness and saved months |
| Stack-Logs.cmd | python -m deploy.stack logs | Review the last 80 web and API log lines |
| Stop-Stack.cmd | python -m deploy.stack stop | Stop the dashboard and API while keeping PostGIS running |
| Backup-Database.cmd | python -m deploy.stack backup | Create and verify a snapshot |
| Verify-Backup.cmd | python -m deploy.stack verify | Check an existing archive in a temporary table |
| Restore-Database.cmd | python -m deploy.stack restore | Replace all saved months after explicit confirmation |

Run these commands in the same folder. For a full shutdown, run Stop-Stack.cmd
and then Stop-Database.cmd. Keep the database running for all backup operations.
If startup fails, check Docker Desktop, internet access, disk space, the Docker
context, and the original local files. Inspect the status and logs locally.
Avoid sharing full logs and rendered Compose configuration.

### Backups

Each snapshot contains the saved monthly metadata and event rows, including
spatial positions and empty months. Store each .olcopy and its matching .sha256
together in a private location off this machine. The files are unencrypted.
Credentials, model cache, software and database roles are separate. Take a
manual backup before a large refresh. Rehearse recovery on a separate disposable
Docker context or machine using matching PostgreSQL 16 and PostGIS 3.7 versions.

To restore, stop all sync and training work and close other local servers.
Start the stack if the database is down. Run Verify-Backup.cmd and drag a
trusted .olcopy into its prompt. Check the month and row totals. Run
Restore-Database.cmd and supply the same path. Type RESTORE only if you intend
to replace **all** saved months. The launcher stops the API and web service,
backs up the current state, checks the archive again and commits the replacement
in one transaction. It rejects empty restores. After success or failure run
Start-Stack.cmd and then Stack-Status.cmd. The checksum detects accidental
damage. Only use snapshots you trust.

### Access, health and logs

The stack is designed for one trusted local Windows account. Nginx serves the
compiled React dashboard and proxies requests to a single internal FastAPI
worker. The API connects as oceanlens_app with read, insert and delete privileges
on the two data tables. The provider and application secrets are mounted at
runtime. The database administrator password stays outside the web and API
images. Keep .env, .env.postgis, .oceanlens-private and backups private.

Only use the loopback address. This local setup uses HTTP Basic authentication
without TLS. Do not expose these ports through a public tunnel, LAN proxy or
router. For public hosting, add HTTPS and appropriate user access controls,
review data permissions, and isolate all operations that use API quota.
Use an up-to-date Docker Desktop. Close private browser windows after use
to clear cached login credentials.

- /health returns process status, version and a boolean for token presence.
  /ready checks the PostGIS connection and data tables. Both probes are
  reachable without a login. A 503 on /ready needs investigation.
- The API checks origin on writes and rejects cross-site requests. Nginx
  limits general traffic to 20 requests per second per address, training
  and optimization together to 8 per minute, sync starts to 6 per minute
  and classic events requests to 60 per minute, with short bursts allowed.
  A 429 means wait and retry. Upstream API limits apply separately.
- The API logs route patterns, response codes and timing. Nginx access logs
  omit URLs. Docker rotates web and API logs at 8 MB with three files each.
- To disable sync, training and live events in the API, set
  `set OCEANLENS_READ_ONLY=1` in CMD and run Start-Stack.cmd in that window.
  For normal mode use `set OCEANLENS_READ_ONLY=0` and start again. The existing
  UI may still show write buttons. The API returns 403 for blocked operations.
- To choose a port use `set OCEANLENS_PORT=8095` before startup. The chosen port
  is saved in .oceanlens-private/port.txt.

### GitHub Actions and delivery

The workflow in .github/workflows/oceanlens.yml tests the frontend, API and
models, builds both images and checks the protected dashboard, app role and
PostGIS backup round trip on a fresh hosted runner. CI uses synthetic test rows
and the included sample. No personal provider token is needed.

Pushes and pull requests only verify. To deliver images, use Run workflow on
main and explicitly select publish. Check repository and package visibility and
rights to distribute the bundled data first. The delivery job requires GHCR
package write access. It publishes the tested API and web images with the commit
SHA. No remote host is changed. To install, use the matching checkout, sign
in to GHCR if needed, and use the command printed in the job summary. The
launcher accepts a base reference of the form
`python -m deploy.stack start --release ghcr.io/owner/repository:COMMIT_SHA`
using a 40-character lowercase commit hash. Repeat with an earlier compatible
checkout and release for a software rollback. Keep a backup before changing
versions. A normal Start-Stack.cmd run builds from local source.

## Optional development mode

After Stop-Stack.cmd, Start-Database.cmd runs FastAPI on the host with the
previous Python environment, default port 8003 and automatic port fallback.
Start.cmd opens the bundled sample. These older launchers bypass the stack
login and Nginx limits. Keep them local and run only one mode at a time.
The instructions below about installing host ML packages, the 8003 server
and checking January on startup apply only to development mode.

## Optimization

Start with the existing database. Open Optimization and select Run optimization.
The default run reads January–December 2025. If those snapshots are present, no
download is required. The original ML lab and its report stay separate. Other
dashboard pages continue to use the 2025 calendar.

### Optional archive downloads

- To include one additional year of training, open Sync data, choose 2024 in
  Archive and select missing months. Start the sync. When all 12 months are
  saved, choose January 2024 under Training starts on the Optimization page.
- For a separate evaluation period, choose 2026 in Archive and sync January
  through March. Choose Jan – Mar 2026 under Test quarter. This also works with
  only 2025 as training history. The 2024 archive is optional.
- Extra downloads consume Global Fishing Watch API quota. Each archive
  uses the project's existing token and dataset endpoint. Stop sync and
  Select missing work per year. Each complete month is saved separately.
  No extra months are downloaded when you run the optimizer. Availability
  depends on the upstream service. Keep a consistent dataset version in
  every selected month. The new year selector is also available in Sync data
  on other pages. Check the year and selected months before refreshing.
- Training reads the requested interval from PostgreSQL. Results for each
  combination are saved separately under .oceanlens-ml. A change to any
  selected monthly snapshot or the model source invalidates its result.
  The optimizer uses historical fishing data and calendar features across
  all years. The marine snapshot covers only 2025 and stays in ML lab.

### How to read the results

1. Look at selected model MAE versus previous day MAE over the same test dates.
   Lower mean absolute error in hours is better. The previous day can win. The
   test table includes the tuned Random Forest and XGBoost models, an ensemble
   and both simple baselines. The highlighted row was selected before testing.
   The leaderboard alone cannot establish that a small gain will persist.
2. Move the slider or select a map date. The band is an empirical 80% prediction
   interval for the selected daily hours forecast. Coverage is the share of test
   days inside the band. Read it alongside mean width. It can miss the target.
3. Compare predicted and observed leaders on the map. Each method ranks 0.5°
   cells. Validation chooses the highest average recall. The tuned method is
   compared with yesterday, the past week, weighted recency, grid XGBoost
   and the blend described below. Colors are scaled within each list.
4. Export CSV includes one row per test day, all five hour estimates, the
   selected interval, observed hours, the chosen cell method and its recall
   alongside the weekly grid baseline. No credentials are included.

### Evaluation design

| Test dates | Validation months | Interval calibration | Test days |
| --- | --- | --- | --- |
| Oct – Dec 2025 | May – Aug 2025 | Sep 2025 | 92 |
| Jan – Mar 2026 | Aug – Nov 2025 | Dec 2025 | 90 |

The original ML lab already examined late 2025. Use that quarter for development
comparisons. For an independent check, decide on settings and evaluation rules
before using the Jan–Mar 2026 results. If you tune again using those results,
reserve a later period to evaluate the revised design.

- Each validation fit includes only dates before its month. The first 28 days
  provide warm-up history. Inputs include lagged hours and counts, rolling
  medians, variability, changes, an exponentially weighted mean and calendar
  cycles. The same day’s observed hours never enter its own forecast. Earlier
  observations in a validation or test window become history for later days.
- Six preset configurations vary tree depth, learning rate for XGBoost, and
  direct versus change-from-yesterday targets. Each family's lowest pooled
  validation MAE candidate enters the ensemble search with the previous day.
  Weights are nonnegative multiples of 25% summing to 100%, with at least two
  contributors. Lowest validation MAE across candidates, the ensemble and both
  baselines wins. Validation errors reflect tuning. The final comparison uses
  separate dates. Earlier events are retrospective and may have been revised.
- The calibration model is fitted through the final validation month. Calibration
  month absolute errors seed the band. Models are refitted once before testing.
  For each test day, use the sorted absolute errors from at most 60 preceding
  days at rank ceil(0.8 × (n+1)), limited to n. Clip the lower bound at zero.
  Add the current error only after forecasting that day. Serial dependence,
  refitting and changing conditions can affect coverage.
- The grid model uses local history, coordinates and calendar cycles. Weighted
  recency gives 50% to yesterday, 30% to the three-day mean and 20% to the
  weekly mean. Grid blend gives 55% to XGBoost and 45% to weighted recency.
  Only cells active in the fit period are candidates. Newly active cells are
  included in observed leaders. Days with no observed leaders are excluded.
- Local API routes are GET /api/months?year=2024, GET /api/optimization
  with start and quarter parameters, and POST /api/optimization/run with
  X-OceanLens set to optimize and integer start and quarter values in JSON.
  POST /api/sync accepts an optional year, defaulting to 2025. The existing
  schema stores months by date. No database migration is required.

## ML lab

1. Choose Database and open ML lab. If all 12 months of 2025 are already saved
   from the same dataset version, skip Sync data. The ten bundled rows cannot
   substitute for a complete calendar. The lab uses all flags, areas and vessels
   across the Sri Lanka EEZ, independently of other dashboard filters.
2. Click Train models. Keep Docker Desktop and the OceanLens terminal open.
   Training runs on the CPU and makes no external API calls. You can browse
   other pages during training. The combined event hours should agree with the
   unfiltered Analytics full year total within rounding.
3. Compare the September pick with the two simple baselines in the model table.
   Select a model to change the graph and error cards. Click the chart or move
   the slider to select a day. The hotspot map follows the same date.
4. Switch between Predicted and Observed to compare the five highest positive
   cells. Choose Random Forest or XGBoost under Feature importance to update
   both the input ranking and the weather comparison. Select an unusual day
   to inspect its forecast. Export test CSV includes all four predictions on
   each of the 92 test days, outlier scores and daily hotspot recall.
5. Use Retrain to recompute results. The local .oceanlens-ml/backtest.json cache
   contains aggregate results, never credentials or serialized executable models.
   Code, marine snapshot or monthly sync stamp changes invalidate the report.
   Do not share the cache inadvertently. It is excluded from Git.
6. If the first install fails, the core dashboard can still start. Stop the web
   server with Ctrl+C and run Install-ML.cmd in the project folder to retry.
   Then run Start-Database.cmd. Use 64-bit Python 3.11. If the console reports a
   missing runtime DLL, check the Microsoft Visual C++ x64 runtime installation.
   Start.cmd is intended for the sample and only installs base dependencies.

### What is being predicted

- Each target is a single UTC day's total apparent fishing event hours. Events
  are deduplicated by ID and clipped at UTC day boundaries. A long event can
  contribute to several days. Zero recorded hours do not prove inactivity.
- The first 14 days supply lag history. We train on Jan 15 – Aug 31, choose by
  lowest September mean absolute error (MAE), then refit through September.
  October 1 – December 31 is the final test. The four candidates are Random
  Forest, XGBoost, the previous day's value and the previous seven-day mean.
  A simple baseline can win. RMSE penalizes large misses more heavily. R² can
  be negative and is omitted when the observed target is constant.
- Each test date uses earlier observed days, including earlier test observations,
  without fitting to test outcomes. The target date contributes calendar inputs
  only. It is a retrospective one-step evaluation on archived records. GFW event
  intervals may be finalized later, and reanalysis weather can be revised. A live
  service could have less information. The exercise does not forecast current
  conditions, predict fish catches or establish a repeatable long-term cycle.
- Model inputs include one- and seven-day lags, rolling means and variability,
  prior event count, weekday and annual sine/cosine. Marine features are prior-day
  averages across the available 16 model sites. Missing values use the training
  median for that fit. A wholly absent training column falls back to zero.
  Each model is also fitted without weather. The MAE difference measures predictive
  contribution under this experiment. Permutation importance averages the increase
  in test MAE across five independent shuffles per input. Correlated features can
  obscure importance and neither comparison can establish a causal relationship.
- A separate XGBoost regressor pools 0.5° cells with positive activity before
  October. It uses their coordinates, calendar values and lagged local hours.
  Top-five recall is the fraction of the day's observed leaders present in the
  predicted list. New cells still count toward the observed list. The reference
  ranks those same training cells by prior seven-day mean. Days with no observed
  leaders are omitted from both average recall scores. The map uses estimated
  event positions. It is unsuitable for navigation or locating individual vessels.
- Isolation Forest compares each observed test day with Jan 15 – Sep 30. It uses
  event hours, events, hours per event and deviation from the previous week.
  The threshold is calibrated to approximately 5% of training days. The fraction
  flagged on test days can differ. Flags are descriptive and cannot infer wrongdoing.

### Local ML API and tests

GET /api/ml reports the state and current results. POST /api/ml/train requires
the X-OceanLens header with value train. Training uses one background worker per
local server. It reads a single consistent event snapshot and checks for changed
monthly summaries before saving. The prior report is replaced atomically only
after a successful run. No schema changes or new secrets are required.

Run the following from Windows CMD in the project directory after installation.

    .venv\Scripts\python.exe -m unittest -v
    cd frontend
    npm ci
    npm test

Test fixtures use artificial activity. The ZIP contains no pre-trained scores.
The local machine computes them from its own database.

## Vessel profiles and analytics

1. Open Analytics. Select Full year to use the saved 2025 snapshots. The shortcut
   appears only when all 12 months from one data version are available and the
   whole year is not selected yet. Current search, area and flag filters still apply.
2. In Vessel rankings choose Hours, Events or Active days. Select a vessel here,
   in Vessels, in the Overview ranking or from event details to open its profile.
   Profiles group by Global Fishing Watch vessel ID, retaining the selected filters.
   Active days count distinct UTC dates touched by at least one matching event.
   Missing vessel IDs are excluded from rankings but included in overall activity.
3. In a profile, explore estimated event points, daily activity, monthly hours and
   the sortable event log. Expand the map for a larger view. The vessel chip on
   that map restricts results to the selected ID. Use Vessels for the directory.
4. Compare up to eight cells with the largest absolute changes in hours or events.
   Choose two months and use the swap button to reverse direction. The two columns
   show totals over the intersection of each month with the date range. Durations
   can differ. For one month the range is split into halves, with any extra day
   assigned to the first half. One day alone has no comparison. Click a cell to
   view its intersection with the current area over the entire chosen date range.
5. Seasonal rates use hours divided by selected calendar days, including days
   without matching activity. Dashes mean no days selected for that group. The
   northeast monsoon group combines Jan–Feb and Dec of 2025, two separate periods.
   This one-year analysis cannot establish recurring patterns or weather effects.
   Season definitions follow Sri Lanka's National Adaptation Plan, PDF page 27.
   https://env.gov.lk/web/images/pdf/divisions/climate_change_division/publications/new/3_nap_for_sri_lanka_2016_2025.pdf#page=27
6. Download PDF creates a two-page summary in your browser for the filtered data.
   The PDF includes the selected comparison, seasonal rates, monthly history and
   either up to seven ranked vessels or up to ten recent profile events. Use CSV
   for all matching records. The PDF uses Helvetica, so unsupported characters
   appear as question marks and long labels may be shortened. Review before sharing.
   Saved sample mode marks partial results and omits seasonal and hotspot comparisons.

## Marine weather

If your dashboard already shows 12/12 saved, skip the fishing sync. Open Marine
weather, select the dates and choose an offshore sampling point. For a first
comparison, select Full year, then select Wave height and a fishing radius of
100 km at Matara south. The Daily CSV button exports the full selected date range.
Changing the map day leaves the chart and export date range intact.

- The four cards control the map layer and the chart line. Locations are named
  sampling points inside the Sri Lanka EEZ. Map labels use the requested coordinates.
  Open Coverage, providers and calculation for actual returned model grid coordinates.
  The map colors span the current minimum and maximum across all 16 points.
- The map defaults to the period mean. Select a chart date, table row or slider
  position for one UTC day. Arrows show motion. Wind bearings describe where wind
  comes from, and currents show where water moves toward. Circular directions use
  mean velocity components. A resultant below 0.05 km/h has no displayed bearing.
- The circle uses great-circle distance from the requested point (Earth radius
  6,371 km). Fishing events must pass the existing search, flag, vessel, area and
  date filters and have an estimated position within the selected radius.
  Each event contributes only its overlap with the UTC interval. Positions are
  estimates. They cannot determine how long a vessel actually spent in the circle.
- The line uses the weather axis on the left. Bars use the fishing axis on the right.
  Pearson r is descriptive and requires at least seven paired days with variation.
  Missing weather days drop out of r. A day with zero matching saved events counts
  as zero. Unobserved fishing activity is possible. The partial sample disables r.
  Seasonality and AIS coverage may influence both series. Do not infer causality.
- The supplied snapshot contains 365 days for each of 16 points in 2025. Waves,
  surface current and 10 m wind have 365 valid daily means at each point. Sea
  surface temperature has 352. The hourly gap runs from 29 January at 06:00 UTC
  through 11 February at 05:00 UTC. A daily mean needs at least 18 valid hourly
  values, so 29 January through 10 February have blank temperature values.
  Each valid day has equal weight in a period mean. There is no interpolation.
- The archive contains historical model estimates for education and analysis.
  Do not use it for navigation, operational decisions or current sea conditions.

## Weather sources and optional rebuild

GET /api/marine serves the included daily snapshot. The normal dashboard needs no
additional key, database migration or weather request. Sync data downloads fishing
events only. To regenerate weather data from the project root in Windows CMD, run
the following optional command with internet access and the installed environment.

    .venv\Scripts\python.exe -m backend.weather

The importer requests only the public points in backend/data/locations.json. It
sends no vessel data or credentials. Four groups of four locations are used for each
service. The prior file is replaced only after all grids, timestamps, units and
coverage pass validation. Reload the browser after rebuilding. The providers can
revise historical data, so coverage and values may change.

- [Open-Meteo Marine API](https://open-meteo.com/en/docs/marine-weather-api)
  best match supplies sea surface temperature, significant wave height and
  current velocity and direction. Model sources include Météo-France, E.U.
  Copernicus Marine Service, ECMWF, DWD and NOAA NCEP. Generated using E.U.
  Copernicus Marine Service Information [waves](https://doi.org/10.48670/moi-00017)
  and [ocean physics](https://doi.org/10.48670/moi-00016).
- [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api)
  supplies 10 m wind speed and direction. Generated using Copernicus Climate Change
  Service information. Hersbach et al., ERA5 hourly data on single levels from
  1940 to present, ECMWF [data set](https://doi.org/10.24381/cds.adbb2d47).
- OceanLens calculated daily aggregates and direction vectors from hourly data.
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Review the [Open-Meteo terms](https://open-meteo.com/en/terms) for free
  non-commercial API access. Global Fishing Watch data retain their separate
  CC BY-NC 4.0 terms and attribution on combined exports.

## First run with historical data

Confirm your [account eligibility and data permissions](../SECURITY.md) first. Each live request uses your quota.

1. Select Database, then Sync data. With January already saved, the remaining 11 months
   are selected automatically. Click Sync selected (11). To try February alone, use
   Clear and select Feb before starting. Leave the CMD server and Docker running.
2. You may close the progress dialog while syncing. Use Sync data to check progress
   or stop. Each month is saved in its own transaction after checking pagination, event
   IDs, dataset version and coordinates. After an interruption, choose Select missing
   to retry only months still missing. A partially downloaded month starts over.
3. Click Monthly trends to compare any two saved months. Select a chart metric, swap
   the two months, or open a month by clicking its bar or row. The chart and its CSV
   describe full months across all flags and vessels in the Sri Lanka EEZ. Overview
   filters do not apply to this page. Selecting a month opens an unfiltered overview.
4. On Overview, open the date control to select a month, set two inclusive dates,
   or select Full year and Apply dates. Each day must have a saved monthly snapshot.
   First sync any missing months. If different versions are reported, refresh all
   months in the range using the same upstream version. A coverage gap blocks totals.
5. In Sync data, deliberately selecting previously saved months enables Refresh selection.
   This re-downloads the selected months. If validation or a request fails, the current
   month's previous complete snapshot stays intact. Other committed months stay saved.
   A rate-limit response stops the job. Wait for your GFW quota to reset before retrying.
   Only one job runs in the local server at a time. Do not run multiple workers.

## Calculations and coverage
- Each monthly count includes events with positive overlap during that month. The
  monthly duration is the sum of those overlaps in hours. A vessel counts once per
  distinct known GFW ID in the period. An event spanning midnight on January 31
  may count in both months. The combined overview merges matching event IDs before
  clipping hours to the requested interval, so adding monthly counts can overstate
  whole-year event or vessel counts. Inconsistent event times or vessel IDs block merging.
- The comparison cards use the selected second month relative to the first. The table
  compares each row to the immediately preceding calendar month. Percentage change is
  100 times the difference divided by the baseline. An increase from zero has no finite
  percentage. The table leaves missing, undefined and mixed-version changes blank (—).
  The top chart compares raw totals. Month lengths and AIS coverage can differ.
- Only the ten original January sample rows are bundled. No additional GFW events,
  test data, private credentials or database image are shipped. Sync uses the token
  already stored in .env on your computer. Only the backend contacts GFW.
- The dashboard uses PostgreSQL as a persistent cache of complete months. The browser
  reuses monthly results when their saved timestamp, dataset and row count match.
  At most two local month reads run in parallel. Larger responses can use gzip.
  The trends page loads small SQL summaries, without downloading the whole year.

## Reading the dashboard
- /api/dashboard?source=database&month=1 reads one calendar month, with a limit of
  50,000 rows. Incomplete responses fail explicitly. The reload button rereads local data.
- All analytics use the filtered rows. The date range includes both days in UTC within
  2025. Hours are calculated from clipped timestamps before rounding. A record
  spanning two days counts once in the total and on both daily activity bins.
- The four sparklines show daily values. The map covers all matching records, while the
  table is paginated. Click a point or row for details. Drag to pan. The heatmap
  uses a relative screen-space kernel over estimated positions. It is not fishing effort
  per unit area. The sample has partial coverage and cannot be used to infer monthly activity.
- CSV exports the full filtered event list, with UTC timestamps, clipped hours, and credit.
  Use non-commercially and review dataset-specific permissions before sharing.
- The classic map and Live API are still accessible through Data notes or /classic.

## Explore the map
- Open Activity map to use a wider view. Use the four-corner button to enter fullscreen
  and Escape or the exit button to return. Use the crosshair to reset the camera.
- Click Dark to switch to Satellite. Both styles use local imagery. You need no extra
  API key or map tile service. The satellite background is from August 2004. It provides
  geographic context only. It does not show the sea conditions on the dates of the events.
- In Points, select a dot for the event and vessel details. In Clusters, select a
  numbered marker to zoom in. Clusters change with the zoom level.
- Heatmap shows the relative concentration of event positions. Zoom and filters affect
  its appearance. Use Hotspots for numeric comparisons. Each square covers 0.5 degrees
  of latitude by 0.5 degrees of longitude. The five highest totals appear beside the map.
  Rank by Events or Hours. Coordinates in the list mark grid centers. Click a square or
  list entry to select that cell and return to Points.
- Click Select area and drag a rectangle. This replaces any existing area filter.
  The dashboard, charts, vessel rankings, tables and CSV use the same selection.
  The filter includes points on the south and west edges and excludes those on the
  north and east edges. Clear removes the restriction. Panning alone keeps the filter.
- Each event contributes its time within the selected dates to its estimated position.
  Coordinates do not show the vessel's route. The totals cannot establish the time
  physically spent inside a box. The cells also have slightly different physical areas.
- MapLibre GL JS uses WebGL 2. A basic map is available if the browser cannot start WebGL.
  If needed, enable hardware acceleration in the browser and restart it.

## Editing the frontend

The compiled frontend is included under backend/web. To rebuild, run these commands with Node 24.

```sh
    cd frontend
    npm ci
    npm test
    npm run build
```

For development use npm run dev with FastAPI on port 8003. Production assets are
served locally. See THIRD-PARTY.txt for the bundled libraries and Natural Earth coastlines.
From the project root run python -m unittest -v for backend tests.

## Development mode storage and refresh
- Local project oceanlens, database on 127.0.0.1:55432, app on 127.0.0.1:8003 by default.
  Reuse this folder so the generated .env.postgis password stays paired with the volume.
  Keep both .env files private. No GFW token is passed into the database container.
- Every database launch runs a transaction that tests writes and PostGIS coordinates
  using the 10 bundled events and rolls the test changes back. Then it imports only
  January if missing. Saved months are kept until manually refreshed. Stop the server and run
  Start-Database.cmd --refresh to force a January download. An interrupted sync preserves
  the previous complete month. A failed first sync requires a retry.
- Ctrl+C stops the web server. Stop-Database.cmd stops only the OceanLens database.
  The data remains on its Docker volume. Do not remove the volume or use down -v.
- With Windows CMD open in the project folder:
    Start-Database.cmd --check-only
    docker compose -p oceanlens --env-file .env.postgis -f compose.yaml ps
    docker compose -p oceanlens --env-file .env.postgis -f compose.yaml logs --tail 25 db
    .venv\Scripts\python.exe -m unittest -v
  --check-only starts the DB and runs the rollback test without a GFW request.
  Unit tests simulate the network and database connections. Never paste passwords or tokens.
- If port 55432 is busy, choose another unused port in compose.yaml and backend/database.py.
  If the activation command fails, check Docker Desktop and your internet connection.
  If a previous version is running, close that CMD server before starting another.
  Keep the app local. It has no public user authentication.

## Endpoints
- GET /api/months returns complete 2025 month summaries in chronological order.
- GET /api/dashboard?source=database&month=2 returns February events. Use month=1 to 12.
- GET /api/sync returns job status, progress and completed months.
- POST /api/sync with JSON body {"months":[2,3],"refresh":false} starts a job.
  Send the header X-OceanLens with value sync for both POST actions. This is a
  local browser guard. Keep the app bound to loopback.
- POST /api/sync/stop requests cancellation at a safe boundary.
- /api/events?source=database&offset=0&limit=10 returns saved rows and month totals.
- /api/events?source=live&start=2025-01-01&end=2025-02-01&offset=0&limit=10
  explicitly queries the GFW service. The main dashboard covers 2025. The classic interface stays on January.
- /api/events defaults to the saved 10-event sample. /api/region serves the sample boundary.
- /health reports token configuration only. /docs provides the API explorer.

## Source and interpretation
[Powered by Global Fishing Watch.](https://globalfishingwatch.org/) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
Uses public-global-fishing-events and public-eez-areas 8346. The bundled v5.0 snapshot
is a trimmed first page with the boundary. The DB stores normalized event fields. Event IDs are unique per month. Hours are clipped
to the half-open UTC date range and summed per event. The sum does not adjust for spatial boundaries
or for different events overlapping in time. Counts of vessels use distinct non-null
GFW vessel IDs. Estimated positions are not tracks or evidence of wrongdoing.
Keep attribution and review [API terms](https://globalfishingwatch.org/our-apis/documentation/docs/license-rate-limits)
and dataset restrictions before publishing.

## Map imagery
NASA Earth Observatory, MODIS Blue Marble, August 2004, with shaded relief and
bathymetry, provided through [NASA GIBS](https://www.earthdata.nasa.gov/gibs).
The local images are two JPEG extracts of the BlueMarble_ShadedRelief_Bathymetry layer
in EPSG:3857, spanning 67–81°E and 81–95°E, both from 1°S to 16°N.
The dark style reduces saturation and adds coastlines from Natural Earth.
Source endpoint https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi
