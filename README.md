# Traffic speed forecasting on Los Angeles freeways

Forecasting speed **5, 15, 30 and 60 minutes ahead** at all 207 loop detectors of the METR-LA network, using only the last hour of readings.

- **Phase 1** uses classical machine learning on each sensor on its own: persistence, historical average, Random Forest and XGBoost.
- **Phase 2** uses graph deep learning that reads the whole road network: GRU, GAT and DCRNN, plus matched graph controls.
- **Signal test:** the forecasts then drive a simulated traffic signal, to see whether better forecasts change anything downstream.

![Python 3.12](https://img.shields.io/badge/python-3.12-3776ab) ![PyTorch](https://img.shields.io/badge/PyTorch-MPS%20%7C%20CUDA-ee4c2c) ![XGBoost](https://img.shields.io/badge/XGBoost-hist-1d2bd8) ![Unit tests](https://img.shields.io/badge/unit%20tests-189-137a3e)

**Live site:** [codernsingh.github.io/Traffic-flow](https://codernsingh.github.io/Traffic-flow/) · **Video walkthrough:** [youtu.be/D0b2-9eVAi8](https://youtu.be/D0b2-9eVAi8)

<p align="center">
  <img src="docs/images/map-traffic.png" alt="Interactive map: evening-rush congestion heatmap over the 207 METR-LA sensors" width="100%">
</p>
<p align="center"><sub>The interactive demo (<a href="demo/">demo/</a>): average conditions at 17:15 across the network. Red shading marks sensors running well below their free-flow speed.</sub></p>

## Results at a glance

| | Persistence | Best Phase 1<br>XGBoost + HA | Best Phase 2<br>DCRNN |
|---|---:|---:|---:|
| MAE at 15 min (mph) | 3.50 | 2.84 | **2.80** |
| MAE at 60 min (mph) | 5.38 | **3.69** | 3.73 ± 0.04 |
| MAE at 60 min, rush hours | 8.14 | 5.56 | **5.51** |
| Jam onsets caught 60 min ahead | 0% | 34% | **41%** |

- **The historical-average prior is the biggest Phase 1 win.** XGBoost + HA cuts 60-minute error by **31%** against persistence.
- **DCRNN has the lowest error at 5, 15 and 30 minutes.** It is significantly better than XGBoost + HA at 15 and 30.
- **At 60 minutes the two are statistically tied on error**, but DCRNN catches more jam onsets: 41% against 34%.
- **The road graph is what helps.** Removing the real graph from DCRNN costs **0.65 mph** at 60 minutes, 95% CI [0.51, 0.79].

<p align="center">
  <img src="figures/phase2/fig_horizon_mae.png" alt="Test MAE by horizon for Phase 1 and Phase 2 models" width="70%">
</p>

## Video walkthrough

<p align="center">
  <a href="https://youtu.be/D0b2-9eVAi8"><img src="https://img.youtube.com/vi/D0b2-9eVAi8/hqdefault.jpg" alt="Project walkthrough video on YouTube" width="60%"></a>
</p>

---

## Contents

1. [Data](#1-data)
2. [Pipeline](#2-pipeline)
3. [Phase 1: classical machine learning](#3-phase-1-classical-machine-learning)
4. [Phase 2: graph deep learning](#4-phase-2-graph-deep-learning)
5. [Signal-control simulation](#5-signal-control-simulation)
6. [Interactive demo](#6-interactive-demo)
7. [How to run](#7-how-to-run)
8. [Repository layout](#8-repository-layout)
9. [Limits](#9-limits)
10. [About this project](#10-about-this-project)

---

## 1. Data

**METR-LA** is loop-detector speed data from Los Angeles County freeways (Caltrans PeMS), as published with DCRNN (Li et al., ICLR 2018).

| Item | Value |
|---|---|
| Sensors | 207 loop detectors |
| Interval | 5 minutes |
| Period | 1 Mar 2012 to 27 Jun 2012, 34,272 time steps |
| Readings | 7.09 M sensor readings |
| Outages | **8.1%** of readings are exactly 0. They are treated as missing, never as stopped traffic |

The network slows from about 63 mph at night to under 50 mph in the evening peak. Every sensor has some outages: the share of missing readings per sensor ranges from 6% to 20%.

<table>
<tr>
<td width="50%"><img src="figures/average_speed_by_hour.png" alt="Average speed by hour"></td>
<td width="50%"><img src="figures/missingness_over_time.png" alt="Missing readings over time"></td>
</tr>
<tr>
<td align="center"><sub>Mean speed by hour of day</sub></td>
<td align="center"><sub>Missing readings over time</sub></td>
</tr>
</table>

**Data checks.**
- The raw file is SHA-256 checksummed.
- No duplicate or missing timestamps, and no negative or NaN values.
- 575,302 zero readings are masked, following the DCRNN benchmark convention.
- Flatlines, low-variance sensors and sudden jumps are flagged.
- Notebooks: [01_data_understanding](notebooks/01_data_understanding.ipynb), [02_data_quality](notebooks/02_data_quality.ipynb).

---

## 2. Pipeline

```mermaid
flowchart LR
    A[Raw METR-LA<br/>207 sensors × 34,272 steps] --> B[Quality audit<br/>zeros = outages]
    B --> C[Chronological split<br/>70 / 10 / 20]
    C --> D[Phase 1 features<br/>32 causal + HA prior]
    C --> E[Phase 2 tensors<br/>12-step windows, road graph]
    D --> F[Persistence · HA<br/>Random Forest · XGBoost]
    E --> G[GRU · GAT · DCRNN<br/>+ identity / shuffled controls]
    F --> H[Shared evaluator<br/>same masked targets]
    G --> H
    H --> I[Block bootstrap<br/>hypotheses H0–H5]
    H --> J[Signal-control<br/>simulation]
```

**Split.**

| Part | Share | Dates | Used for |
|---|---|---|---|
| Train | 70% | 1 Mar to 23 May 2012 | fitting |
| Validation | 10% | 23 May to 4 Jun 2012 | early stopping and model selection |
| Test | 20% | 4 Jun to 27 Jun 2012 | scored once at the end |

**Leakage rules.**
- A sample is kept only if all four of its targets (+5, +15, +30, +60 min) fall inside the same split.
- Missing targets are never filled in.
- Features look backward only.

---

## 3. Phase 1: classical machine learning

Each sensor is forecast from its own past only.

| Model | Idea |
|---|---|
| Persistence | Future speed = speed now. Hard to beat at 5 min. |
| Historical average (HA) | The sensor's usual speed for this weekday and time slot. |
| Random Forest 32 | 100 trees on 32 causal features. |
| XGBoost 32 | Gradient boosting on the same 32 features, MAE objective, early stopping. |
| **XGBoost + HA 36** | XGBoost plus 4 historical-average features, such as how far the current speed is from normal for this time. |

**Features (32).**

| Group | Count | What it holds |
|---|---:|---|
| Lags | 12 | Speed now, 5 min ago, … 55 min ago |
| Rolling | 8 | Mean, std, min and max over the last 15, 30 or 60 min |
| Trend | 3 | Change over the last 5, 15 and 30 min |
| Time | 7 | Hour and weekday (sin/cos), weekend, morning and evening peak flags |
| Missingness | 2 | Current reading missing, missing count in the last hour |

**Test MAE (mph):**

| Model | 5 min | 15 min | 30 min | 60 min |
|---|---:|---:|---:|---:|
| Persistence | 2.81 | 3.50 | 4.21 | 5.38 |
| Historical average | 4.19 | 4.19 | 4.19 | 4.19 |
| Random Forest 32 | 2.45 | 3.17 | 3.87 | 4.85 |
| XGBoost 32 | 2.36 | 2.97 | 3.56 | 4.39 |
| **XGBoost + HA 36** | **2.31** | **2.84** | **3.28** | **3.69** |

<details>
<summary>Full table with RMSE and MAPE</summary>

| Horizon | Model | MAE | RMSE | MAPE % | Valid targets |
| --- | --- | --- | --- | --- | --- |
| 5min | Persistence | 2.814 | 4.627 | 6.49 | 1,245,052 |
| 5min | Historical average | 4.188 | 7.855 | 13.04 | 1,245,052 |
| 5min | Random Forest 32 | 2.452 | 4.156 | 6.02 | 1,245,052 |
| 5min | XGBoost 32 | 2.362 | 4.151 | 5.76 | 1,245,052 |
| 5min | XGBoost plus HA 36 | 2.312 | 4.065 | 5.66 | 1,245,052 |
| 15min | Persistence | 3.499 | 6.418 | 8.61 | 1,245,040 |
| 15min | Historical average | 4.188 | 7.855 | 13.04 | 1,245,040 |
| 15min | Random Forest 32 | 3.167 | 5.763 | 8.56 | 1,245,040 |
| 15min | XGBoost 32 | 2.970 | 5.806 | 7.92 | 1,245,040 |
| 15min | XGBoost plus HA 36 | 2.844 | 5.540 | 7.63 | 1,245,040 |
| 30min | Persistence | 4.206 | 8.052 | 10.86 | 1,245,022 |
| 30min | Historical average | 4.188 | 7.855 | 13.04 | 1,245,022 |
| 30min | Random Forest 32 | 3.871 | 7.002 | 11.10 | 1,245,022 |
| 30min | XGBoost 32 | 3.564 | 7.129 | 10.27 | 1,245,022 |
| 30min | XGBoost plus HA 36 | 3.275 | 6.546 | 9.49 | 1,245,022 |
| 60min | Persistence | 5.380 | 10.344 | 14.53 | 1,244,986 |
| 60min | Historical average | 4.189 | 7.855 | 13.04 | 1,244,986 |
| 60min | Random Forest 32 | 4.854 | 8.410 | 14.48 | 1,244,986 |
| 60min | XGBoost 32 | 4.393 | 8.720 | 13.74 | 1,244,986 |
| 60min | XGBoost plus HA 36 | 3.688 | 7.470 | 11.34 | 1,244,986 |

</details>

<table>
<tr>
<td width="55%"><img src="figures/person_e_feature_importance_comparison.png" alt="Feature importance, Random Forest vs XGBoost"></td>
<td width="45%"><img src="figures/person_e_rf_ablation_progression.png" alt="Random Forest feature ablation"></td>
</tr>
<tr>
<td align="center"><sub>What the tree models rely on, 5 and 60 min</sub></td>
<td align="center"><sub>Random Forest ablation: adding time-of-day features gives the biggest jump (5.38 → 4.90 at 60 min)</sub></td>
</tr>
</table>

**Findings.**
1. XGBoost + HA is the best Phase 1 model at every horizon.
2. Error rises steadily with the horizon for every model.
3. XGBoost beats Random Forest on the same 32 features.
4. Rush hour is hardest: at 15 minutes, evening-peak error is 75% higher than off-peak.
5. All Phase 1 wins hold in the paired bootstrap; every confidence interval excludes zero.
6. Every Phase 1 model is blind to upstream traffic, so errors grow at long horizons. That gap motivates Phase 2.

Details: [reports/person_c_report.md](reports/person_c_report.md) (baselines and XGBoost), [reports/person_d_report.md](reports/person_d_report.md) (Random Forest), [reports/person_e_report.md](reports/person_e_report.md) (evaluation and maps), [notebook 03](notebooks/03_model_evaluation_and_congestion_maps.ipynb).

---

## 4. Phase 2: graph deep learning

A slowdown at one detector usually reaches the next one along the freeway minutes later. Phase 2 models read one-hour windows from **all 207 sensors at once** and pass information along the 1,515 directed links of the DCRNN road-distance graph.

| Model | What it is | Params |
|---|---|---:|
| GRU Local | GRU encoder per sensor, no graph. Separates "deep learning" from "graph". | 18,436 |
| GAT | Multi-head masked graph attention over road neighbours, then a temporal encoder | 22,788 |
| **DCRNN** | GRU cells whose matrix multiplies are K=2 forward and reverse random-walk diffusions on the graph, in a seq2seq encoder–decoder | 131,009 |
| GAT identity / DCRNN identity | Same architecture, graph replaced by self-loops only (control) | same |
| GAT shuffled | Same number of links per node, wrong destinations (control) | 22,788 |

Training: Apple M3 (MPS), 11.2 h in total, seeds 42/43/44. Picked configs are in [configs/phase2/final/](configs/phase2/final/) and checkpoints in [models/phase2/](models/phase2/).

**Test MAE (mph).** Mean ± sd over seeds; GAT shuffled and DCRNN identity have one seed.

| Model | 5 min | 15 min | 30 min | 60 min |
|---|---:|---:|---:|---:|
| Persistence (baseline) | 2.814 | 3.499 | 4.206 | 5.380 |
| XGBoost 32 (Phase 1) | 2.362 | 2.970 | 3.564 | 4.393 |
| XGBoost + HA 36 (Phase 1 best) | 2.312 | 2.844 | 3.275 | **3.688** |
| GRU Local (no graph) | 2.369 | 2.975 | 3.560 | 4.379 ± 0.006 |
| GAT identity (control) | 2.367 | 2.971 | 3.554 | 4.364 ± 0.003 |
| GAT shuffled (control) | 2.365 | 2.963 | 3.536 | 4.324 |
| DCRNN identity (control) | 2.375 | 2.977 | 3.564 | 4.385 |
| GAT | 2.331 | 2.905 | 3.443 | 4.175 ± 0.007 |
| **DCRNN** | **2.305** | **2.799** | **3.220** | 3.734 ± 0.036 |

<table>
<tr>
<td width="50%"><img src="figures/phase2/fig_graph_ablation.png" alt="Paired bootstrap of graph vs control models"></td>
<td width="50%"><img src="figures/phase2/fig_peak_offpeak.png" alt="Peak vs off-peak error at 60 min"></td>
</tr>
<tr>
<td align="center"><sub>Paired day-block bootstrap: positive means the first model has lower error</sub></td>
<td align="center"><sub>60-min error in rush hours vs off-peak</sub></td>
</tr>
</table>

**Paired day-block bootstrap at 60 minutes.** A positive number means the first model has lower MAE. Brackets give the 95% interval.

| Comparison | MAE reduction |
|---|---|
| DCRNN vs DCRNN identity | +0.650 [+0.507, +0.785] |
| GAT vs GRU Local | +0.205 [+0.168, +0.238] |
| GAT vs GAT identity | +0.189 [+0.154, +0.221] |
| GAT vs GAT shuffled | +0.149 [+0.124, +0.174] |
| GAT shuffled vs GAT identity | +0.040 [+0.026, +0.054] |
| DCRNN vs XGBoost + HA | −0.046 [−0.100, +0.004] (tied; DCRNN better at 15 and 30 min) |
| GAT vs XGBoost + HA | −0.487 [−0.580, −0.388] |

**Pre-registered hypotheses.** Verdicts are computed by code from the intervals.

| ID | Hypothesis | Verdict |
|---|---|---|
| H0 | GAT and DCRNN do not differ from XGBoost + HA | contradicted: GAT worse at all horizons; DCRNN better at 15 and 30 min, tied at 5 and 60 |
| H1 | GAT beats GRU Local at 30 and 60 min | supported |
| H2 | GAT beats GAT identity, **and** GAT shuffled is no better than identity | contradicted: part a holds, but the shuffled graph also helped slightly |
| H3 | The graph gain is larger in rush hours than off-peak | supported |
| H4 | The graph gain grows with the horizon | supported |
| H5 | The gain is larger at well-connected sensors and at jam onsets | descriptive: Spearman 0.28 with degree; gain at onsets 2.2 vs 0.1 mph elsewhere |

**Jam onsets.** An onset is a sensor that is free-flowing now and congested 60 minutes later, where congested means below 0.6 × its training 85th-percentile speed.
- DCRNN catches **41.0%** of onsets, XGBoost + HA 34.1%, GAT 17.6%.
- GRU Local catches 11.9%, and persistence catches none by construction.

**Case study: sensor 717468 on Monday 11 June 2012.**

<p align="center"><img src="figures/phase2/fig_case_study.png" alt="Sensor 717468 case study" width="100%"></p>

**Where the errors are.** The maps below cover the evening peak at the 60-min horizon. Blue in the bottom-right panel means DCRNN beats XGBoost + HA at that sensor.

<p align="center"><img src="figures/phase2/fig_map_evening_60min.png" alt="Evening peak error maps" width="85%"></p>

Fact sheets: [GAT](reports/phase2/fact_sheet_gat.md), [DCRNN and controls](reports/phase2/fact_sheet_dcrnn_controls.md), [evaluation](reports/phase2/fact_sheet_evaluation.md). Error-analysis notebook: [phase2_error_analysis.ipynb](notebooks/phase2_error_analysis.ipynb).

---

## 5. Signal-control simulation

Each model's real test forecasts drove a queue simulator of one signalised approach. The setup:
- the 30 most congested sensors;
- 18 test weekdays, 06:00 to 21:00;
- 3,780 runs.

| Policy | Mean delay per vehicle | Spillback |
|---|---:|---:|
| Fixed timing | 2,179.2 s | 72.8% of cycles |
| Reactive (current speed) | 27.4 s | 0% |
| Forecast: GRU Local | 27.0 s | 0% |
| Forecast: GAT | 26.9 s | 0% |
| Forecast: XGBoost + HA | 26.7 s | 0% |
| Forecast: DCRNN | 26.7 s | 0% |
| Perfect foresight (oracle) | 26.3 s | 0% |

**Adapting the signal at all is the large effect.** Which forecast drives it changes delay by under 1 s per vehicle. This is a software simulation; arrivals are generated from speed by an assumed rule, so it is not a field result.

<p align="center"><img src="figures/phase2/fig_signal_real_forecasts.png" alt="Signal simulation with real forecasts" width="70%"></p>

---

## 6. Interactive demo

[demo/](demo/) is a static site with no build step: plain HTML, CSS and JavaScript, using MapLibre GL and Chart.js.

- **Map views:** every sensor at its real location on a Los Angeles basemap, with four views:
  - *Traffic*: an animated 24-hour congestion heatmap;
  - *Error*: per-sensor test MAE for any of the 11 models and horizons;
  - *Compare*: which of two models wins at each sensor;
  - *Gaps*: where the sensor outages are.
- **Extras:** optional 3D columns and road-graph overlay. Clicking a sensor shows its daily profile and each model's error.
- **Rest of the page:** the project video, a 207-sensor × 24-hour speed grid, Phase 1 and Phase 2 results, a sensor-by-sensor DCRNN vs XGBoost scatter, graph gain against connectivity, hypotheses, the case study, a sortable leaderboard, congestion precision vs recall and the signal simulation.

<table>
<tr>
<td width="50%"><img src="docs/images/map-error-3d.png" alt="3D per-sensor error view with sensor detail panel"></td>
<td width="50%"><img src="docs/images/map-compare.png" alt="DCRNN vs XGBoost + HA comparison with road graph"></td>
</tr>
<tr>
<td align="center"><sub>Per-sensor DCRNN error as 3D columns, with the detail panel for sensor 717468</sub></td>
<td align="center"><sub>DCRNN vs XGBoost + HA at 60 min; blue = DCRNN better. Road-graph links shown.</sub></td>
</tr>
</table>

```bash
cd demo && python -m http.server 8000     # open http://localhost:8000
python demo/build_site.py                 # regenerate demo/assets/site-data.js from data/metadata
```

The site is deployed to GitHub Pages by [.github/workflows/pages.yml](.github/workflows/pages.yml) on every push to `main` that touches `demo/`.

---

## 7. How to run

**Phase 1** (Python 3.12):

```bash
pip install -r requirements-phase1-executed.txt

python -m src.data.dataset_builder                                  # features + splits
NUMBA_NUM_THREADS=4 python scripts/run_person_c.py --predict-only   # score saved XGBoost models
python scripts/run_person_d.py --save-models                        # train Random Forests
python scripts/predict_person_d.py                                  # Random Forest predictions
python scripts/run_person_e.py                                      # evaluation, maps, report
python scripts/verify_phase1.py                                     # check everything matches
python -m unittest discover -s tests -v                             # tests
```

Or run all of Phase 1 with `python scripts/complete_phase1.py`. Processed data, predictions and large model files are not in git; the commands above regenerate them. `run_person_d.py --resume --save-models` continues an interrupted Random Forest run.

**Phase 2:**

```bash
pip install -r requirements-phase2.txt

python -m src.phase2.cli smoke --runs configs/phase2/runs_gat.yaml      # quick wiring check
python -m src.phase2.cli all   --runs configs/phase2/runs_gat.yaml      # search -> pick -> final
                                                                        # (also runs_dcrnn / runs_gru_local)
python scripts/phase2_eval_all.py                                       # score all models
python scripts/phase2_run_signal_sim.py                                 # signal simulation + figures
python scripts/build_phase2_error_analysis_notebook.py --execute       # error-analysis notebook

python -m unittest discover -s tests -p "test_phase2_*.py" -v           # Phase 2 tests
python scripts/phase2_check_phase1_frozen.py                            # Phase 1 untouched?
```

Training runs locally with `--device mps` or `cuda`; timings are in [reproduction.md](reports/phase2/reproduction.md). [notebooks/phase2_colab_train.ipynb](notebooks/phase2_colab_train.ipynb) trains on Colab and resumes after a disconnect.

**Security notes.**
- Checkpoints load with `torch.load(weights_only=True)`.
- `adj_mx.pkl` is read with a restricted unpickler that only rebuilds arrays.
- The Colab notebook takes a GitHub token only from Colab secrets, via environment variables.
- Tests: [tests/test_phase2_security.py](tests/test_phase2_security.py).

---

## 8. Repository layout

```
configs/            feature, data-quality and Phase 2 run configs
data/raw/           sensor ids, locations, provenance manifest (large raw files not in git)
data/metadata/      every metric, per-sensor and per-region table the reports and demo read
demo/               interactive website (static)
docs/images/        README screenshots
figures/            Phase 1 and Phase 2 charts and maps
models/             saved XGBoost boosters and Phase 2 checkpoints
notebooks/          data understanding, data quality, evaluation, Phase 2 error analysis, Colab training
reports/            per-stage reports, Phase 2 fact sheets and plan
scripts/            runners, evaluation, verification and builders
src/data/           loading, quality checks, EDA, features, splitting
src/models/         baselines, XGBoost, Random Forest, metrics, evaluation
src/phase2/         data pipeline, graph, trainer, GAT, DCRNN, controls, evaluation, signal simulation
tests/              189 unit tests across both phases
```

---

## 9. Limits

- The data is from 2012 and covers one city and one season, with a single chronological test period.
- Speed units (likely mph) and the timezone are not officially documented.
- Regions are coordinate clusters, not verified freeway IDs.
- GAT finals stopped at the 60-epoch limit, and DCRNN at its wall-clock cap after 14 epochs while still improving. Both may be under-trained.
- XGBoost + HA gets historical-average features the deep models do not, so comparing against it does not isolate the graph. The identity and shuffled controls do.
- Attention weights show what GAT used, not proof of how traffic spreads.
- The signal results are simulated. Bootstrap intervals are not adjusted for multiple comparisons.

---

## 10. About this project

Built October to November 2026 as a university team project, and published here in December 2026.

**My part:**
- Phase 1: the persistence and historical-average baselines, and XGBoost + HA.
- Phase 2: DCRNN and the no-graph GRU control.

Dataset and road graph: METR-LA from [DCRNN](https://github.com/liyaguang/DCRNN) (Li, Yu, Shahabi, Liu, *Diffusion Convolutional Recurrent Neural Network: Data-Driven Traffic Forecasting*, ICLR 2018).
