# Does the model beat yesterday’s estimate?

[Project](../README.md) · [Evaluation design](guide.md#evaluation-design)

The target is the sum of apparent fishing event hours across the Sri Lankan EEZ for one UTC day. Individual vessels can be active at the same time, so a daily total can exceed 24 hours. The estimates describe historical event data and do not measure fish abundance.

## Historical run

The figures below were transcribed from the project owner's local Optimization dashboard. They use all flags and vessels, training history starting in January 2025 and the January–March 2026 test quarter. The full archive and its saved predictions are outside the repository. These numbers are reported observations from that run.

| Candidate | MAE in hours | RMSE in hours | R² |
| --- | ---: | ---: | ---: |
| Previous day | 118.58 | 143.85 | 0.588 |
| Seven-day mean | 153.89 | 187.87 | 0.296 |
| Random Forest change, depth 8 | 114.96 | 144.66 | 0.583 |
| XGBoost change, depth 2 | 111.64 | 137.39 | 0.624 |
| **Validation-selected ensemble** | **114.56** | **140.30** | **0.608** |

The ensemble combined the previous day and Random Forest change estimates with equal weights. It had the lowest pooled validation MAE, 181.09 hours. On 90 test days its improvement over the previous day was 4.02 hours, about 3.4% of baseline MAE. XGBoost had the lowest test MAE. Switching to it after inspecting this quarter would use the test results for selection.

Two limitations stand out.

- The nominal 80% interval covered 75.6% of test observations. Its mean width was 342.1 hours. The observed coverage fell 4.4 percentage points short of the target.
- Hotspots were evaluated separately on a 0.5° grid. The selected previous-day method recovered 44.7% of the observed top five cells on average. This measures ranking overlap and gives no estimate of fish catch.

## How to repeat the comparison

1. Use one dataset version and complete snapshots for January–December 2025 and January–March 2026. Keep a record of the dataset version and retrieval timestamps. Revisions may change results.
2. Open **Optimization**. Choose January 2025 for the training start and January–March 2026 for the test quarter.
3. Keep the evaluation design fixed. Validation moves forward one month at a time from August to November 2025. December initializes the interval calibration. Earlier observed test days become history for subsequent estimates.
4. Export the 90 daily estimates. Compare absolute errors on identical dates and record coverage, interval width and hotspot recall separately.

The previous day's finalized observation may become available with a delay. Historical performance does not establish real-time forecasting performance. Further tuning after inspecting this quarter requires a fresh evaluation period.

[Powered by Global Fishing Watch.](https://globalfishingwatch.org/) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
