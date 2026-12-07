# LA Traffic Forecasting: interactive demo

> **Live site:** [https://traffic-flow-two.vercel.app/](https://traffic-flow-two.vercel.app/)

A one-page site for recruiters and reviewers, ordered as **Phase 1 (classical ML) → Phase 2 (graph deep learning)**:

- **Network explorer** (MapLibre GL on a CARTO / OpenStreetMap basemap of Los Angeles): all 207 METR-LA sensors at their real coordinates.
  - *Traffic*: an animated 24-hour congestion heatmap from per-sensor hourly mean speeds.
  - *Model error*: per-sensor test MAE for any of the 11 models, at any horizon, for all hours or rush hours only.
  - *Compare*: which of two models wins at each sensor.
  - *Data gaps*: where sensor outages are.
  - Optional 3D columns and the DCRNN road graph. Click a sensor for its 24-hour profile and per-model errors.
- Data overview, the Phase 1 models and feature importance, Phase 2 graph models and controls, hypotheses H0–H5, the sensor 717468 case study, a sortable leaderboard, regional errors and the signal simulation.

No build step and no framework. It is plain HTML, CSS and JavaScript, with MapLibre GL and Chart.js loaded from a CDN.

```
demo/
  index.html            the page
  assets/site.css       styles
  assets/site.js        map explorer + charts
  assets/site-data.js   generated: every number the page shows
  build_site.py         regenerates assets/site-data.js from data/metadata
  assets/legacy-data.js graph, case study and model metadata (input to build_site.py)
  build_demo.py         regenerates assets/legacy-data.js (needs data/raw/adj_mx.pkl)
  vercel.json           static hosting config
```

## Run locally

```bash
cd demo && python -m http.server 8000     # then open http://localhost:8000
```

Opening `index.html` directly from disk also works.

## Deploy

**Vercel (dashboard).** Import the GitHub repo, set **Root Directory** to `demo`, set Framework Preset to **Other**, and leave the build command empty. Every push to `main` redeploys.

**Vercel (CLI).** `npx vercel deploy demo --prod`

**Netlify.** Drag the `demo` folder onto app.netlify.com/drop, or set the base directory to `demo` with no build command.

**GitHub Pages.** Settings → Pages → deploy from `main`, folder `/ (root)`. The demo is then served at `https://<user>.github.io/<repo>/demo/`.

## Update the numbers

```bash
python demo/build_site.py
```

This reads `data/metadata/` (metrics, per-sensor errors, regions, events, split, EDA summary, signal simulation) plus the graph, case study and model metadata in `assets/legacy-data.js`, and writes `assets/site-data.js`. All charts, tables and map values come from that file. A few sentences of commentary in `index.html` quote headline numbers. Update them too if the results change.

## Notes on the map

- Sensor positions are the published METR-LA coordinates (DCRNN repository).
- The *Traffic* mode shows per-sensor **hourly means** over the whole period, not one live day.
- Road-graph links are drawn as straight lines between sensors, not along the road geometry.
- The basemap needs an internet connection (CARTO tiles). Attribution is shown on the map.
