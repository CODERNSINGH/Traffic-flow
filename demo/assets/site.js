/* LA Traffic Forecasting: map explorer + charts. Data: window.D (assets/site-data.js). */
(() => {
'use strict';
const D = window.D;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const N = D.ids.length;
const HZ = ['5min', '15min', '30min', '60min'];
const HZL = ['5 min', '15 min', '30 min', '60 min'];
const CASE_ID = D.case.sensor;

const NAME = {
  persistence: 'Persistence', historical_average: 'Historical average', random_forest_32: 'Random Forest',
  xgboost_32: 'XGBoost (32 feat.)', xgboost_ha: 'XGBoost + HA', gru_local: 'GRU (no graph)',
  gat_identity: 'GAT · identity', gat_shuffled: 'GAT · shuffled', gat: 'GAT', dcrnn_identity: 'DCRNN · identity', dcrnn: 'DCRNN',
};
const PH = { persistence: 'bl', historical_average: 'bl', random_forest_32: 'p1', xgboost_32: 'p1', xgboost_ha: 'p1' };
const phaseOf = m => PH[m] || 'p2';
const PHL = { bl: 'Baseline', p1: 'Phase 1', p2: 'Phase 2' };
const COL = {
  persistence: '#8a847c', historical_average: '#bdb7ae', random_forest_32: '#e8935c', xgboost_32: '#f0b98a',
  xgboost_ha: '#c2410c', gru_local: '#9b8fd6', gat_identity: '#a9b3ec', gat_shuffled: '#c7cdf3', gat: '#5b6cf0',
  dcrnn_identity: '#8f9ade', dcrnn: '#1d2bd8',
};
const MODELS = Object.keys(NAME);
const fmt = (v, d = 2) => (v == null || isNaN(v) ? '–' : Number(v).toFixed(d));
const comma = v => Number(v).toLocaleString('en-US');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const quantile = (arr, q) => { const a = arr.filter(v => v != null).sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.floor(q * (a.length - 1))))]; };
const M = (per, m, h) => D.metrics[per] && D.metrics[per][m] && D.metrics[per][m][h];

/* ---------- colour scales ---------- */
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
function ramp(stops) { // stops: [[t, '#hex'], ...] t ascending
  const s = stops.map(([t, c]) => [t, hex2rgb(c)]);
  return t => {
    if (t <= s[0][0]) return rgb2hex(s[0][1]);
    for (let i = 1; i < s.length; i++) if (t <= s[i][0]) {
      const [t0, c0] = s[i - 1], [t1, c1] = s[i], k = (t - t0) / (t1 - t0);
      return rgb2hex(c0.map((v, j) => v + (c1[j] - v) * k));
    }
    return rgb2hex(s[s.length - 1][1]);
  };
}
const SPEED_STOPS = [[22, '#8e0b2e'], [35, '#d7261e'], [45, '#f07c1a'], [53, '#f2c12e'], [60, '#7cbf3a'], [66, '#1f9d55']];
const speedCol = ramp(SPEED_STOPS);
const ERR_STOPS = [[0, '#1f9d55'], [.35, '#b9cf3a'], [.6, '#f2a12e'], [.82, '#d7261e'], [1, '#8e0b2e']];
const errCol = ramp(ERR_STOPS);
const DIV_STOPS = [[-1, '#c2410c'], [-.35, '#e8a27e'], [0, '#d9d5cf'], [.35, '#8f9ae8'], [1, '#1d2bd8']];
const divCol = ramp(DIV_STOPS);
const GAP_STOPS = [[0, '#cfd4f7'], [.3, '#7c88e8'], [.6, '#4b2bb5'], [1, '#14110f']];
const gapCol = ramp(GAP_STOPS);
const gradCss = (stops, lo, hi) => 'linear-gradient(90deg,' + stops.map(([t, c]) => `${c} ${((t - lo) / (hi - lo) * 100).toFixed(1)}%`).join(',') + ')';

/* ---------- derived per-sensor data ---------- */
const FF = D.hs.map(a => Math.max(...a));              // free-flow proxy: best hourly mean
const caseIdx = D.ids.indexOf(CASE_ID);
function speedAt(i, h) {
  const a = Math.floor(h) % 24, b = (a + 1) % 24, t = h - Math.floor(h);
  return D.hs[i][a] * (1 - t) + D.hs[i][b] * t;
}
const netAt = h => { const a = Math.floor(h) % 24, b = (a + 1) % 24, t = h - Math.floor(h); return D.hourly[a] * (1 - t) + D.hourly[b] * t; };
const hhmm = h => { const m = Math.round(h * 60) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

/* ---------- state ---------- */
const S = { mode: 'live', hour: 8, playing: false, h: '60min', per: 'all', model: 'dcrnn', A: 'dcrnn', B: 'xgboost_ha', sel: -1,
  heat: true, dots: true, bars: false, graph: false };

/* ================= KPIs ================= */
(function kpis() {
  const x = M('all', 'xgboost_ha', '60min').mae, p = M('all', 'persistence', '60min').mae;
  const on = D.events.dcrnn['60min'].onset;
  const items = [
    [D.eda.sensors, '', 'freeway loop detectors'],
    [comma(D.eda.timestamps), '', 'five-minute steps, Mar to Jun 2012'],
    [(D.eda.cells / 1e6).toFixed(1), 'M', 'sensor readings audited'],
    [MODELS.length, '', 'models on one test set'],
    [fmt(x, 2), 'mph', `best 60-min error (XGBoost + HA), ${Math.round((1 - x / p) * 100)}% below persistence`],
    [fmt(on, 0), '%', 'of jam onsets caught 60 min ahead (DCRNN)', 'hl'],
  ];
  $('#kpis').innerHTML = items.map(([v, u, l, c]) => `<div class="kpi ${c || ''}"><div class="v">${v}<small>${u}</small></div><div class="l">${l}</div></div>`).join('');
  $('#onsetD').textContent = fmt(on, 0) + '%';
  $('#onsetX').textContent = fmt(D.events.xgboost_ha['60min'].onset, 0) + '%';
})();

/* ================= MAP ================= */
const lons = D.lon, lats = D.lat;
const bounds = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
const isMobile = matchMedia('(max-width: 820px)').matches;
let map = null, mapReady = false;

function pointFC() {
  return { type: 'FeatureCollection', features: D.ids.map((id, i) => ({
    type: 'Feature', id: i, geometry: { type: 'Point', coordinates: [lons[i], lats[i]] }, properties: { i, col: '#888', w: 0, r: 1 } })) };
}
function barFC() {
  const d = 0.0016, dy = d * 0.83;
  return { type: 'FeatureCollection', features: D.ids.map((id, i) => {
    const x = lons[i], y = lats[i];
    return { type: 'Feature', id: i, geometry: { type: 'Polygon', coordinates: [[[x - d, y - dy], [x + d, y - dy], [x + d, y + dy], [x - d, y + dy], [x - d, y - dy]]] }, properties: { i, col: '#888', hgt: 0 } };
  }) };
}
function edgeFC() {
  return { type: 'FeatureCollection', features: D.edges.map(([a, b, w]) => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: [[lons[a], lats[a]], [lons[b], lats[b]]] }, properties: { a, b, w } })) };
}
const PTS = pointFC(), BARS = barFC();

/* values per mode */
function errArr(m) { return D.sensorMae[S.per][m][S.h]; }
function errDomain() {
  const all = MODELS.flatMap(m => D.sensorMae[S.per][m][S.h]);
  return [quantile(all, 0.04), quantile(all, 0.96)];
}
function compute() {
  const out = new Array(N);
  if (S.mode === 'live') {
    for (let i = 0; i < N; i++) {
      const v = speedAt(i, S.hour), c = clamp((FF[i] - v) / FF[i] / 0.42, 0, 1);
      out[i] = { v, col: speedCol(v), w: Math.pow(c, 1.3), hgt: 60 + c * 3600, label: `${fmt(v, 1)} mph` };
    }
  } else if (S.mode === 'error') {
    const a = errArr(S.model), [lo, hi] = errDomain();
    for (let i = 0; i < N; i++) {
      const v = a[i], t = v == null ? 0 : clamp((v - lo) / (hi - lo), 0, 1);
      out[i] = { v, col: v == null ? '#333c48' : errCol(t), w: t * t, hgt: 60 + t * 3600, label: `MAE ${fmt(v)} mph` };
    }
  } else if (S.mode === 'compare') {
    const a = errArr(S.A), b = errArr(S.B);
    const diffs = a.map((v, i) => (v == null || b[i] == null ? null : b[i] - v));
    const dom = Math.max(0.05, quantile(diffs.map(Math.abs), 0.95));
    for (let i = 0; i < N; i++) {
      const v = diffs[i], t = v == null ? 0 : clamp(v / dom, -1, 1);
      out[i] = { v, col: v == null ? '#333c48' : divCol(t), w: Math.max(0, t), hgt: 60 + Math.abs(t) * 3600,
        label: v == null ? '–' : `${v >= 0 ? NAME[S.A] + ' better by' : NAME[S.B] + ' better by'} ${fmt(Math.abs(v))} mph` };
    }
    out.dom = dom;
  } else {
    const mx = quantile(D.zeroPct, 0.98);
    for (let i = 0; i < N; i++) {
      const v = D.zeroPct[i], t = clamp(v / mx, 0, 1);
      out[i] = { v, col: gapCol(t), w: t, hgt: 60 + t * 3600, label: `${fmt(v, 1)}% readings missing` };
    }
    out.mx = mx;
  }
  return out;
}

let VAL = compute();
function paint() {
  VAL = compute();
  if (mapReady) {
    PTS.features.forEach((f, i) => { f.properties.col = VAL[i].col; f.properties.w = VAL[i].w; });
    BARS.features.forEach((f, i) => { f.properties.col = VAL[i].col; f.properties.hgt = VAL[i].hgt; });
    map.getSource('pts').setData(PTS);
    if (S.bars) map.getSource('bars').setData(BARS);
  }
  stats(); legend();
  if (S.sel >= 0) info(S.sel, true);
}

const HEAT_COLORS = {
  live: ['rgba(0,0,0,0)', 'rgba(242,193,46,0.35)', 'rgba(240,124,26,0.55)', 'rgba(215,38,30,0.7)', 'rgba(142,11,46,0.85)'],
  error: ['rgba(0,0,0,0)', 'rgba(242,193,46,0.3)', 'rgba(240,124,26,0.5)', 'rgba(215,38,30,0.65)', 'rgba(142,11,46,0.8)'],
  compare: ['rgba(0,0,0,0)', 'rgba(29,43,216,0.12)', 'rgba(29,43,216,0.25)', 'rgba(29,43,216,0.4)', 'rgba(29,43,216,0.55)'],
  quality: ['rgba(0,0,0,0)', 'rgba(124,136,232,0.25)', 'rgba(75,43,181,0.4)', 'rgba(75,43,181,0.55)', 'rgba(20,17,15,0.65)'],
};
function heatColorExpr(mode) {
  const c = HEAT_COLORS[mode];
  return ['interpolate', ['linear'], ['heatmap-density'], 0, c[0], 0.2, c[1], 0.45, c[2], 0.7, c[3], 1, c[4]];
}

function initMap() {
  if (!window.maplibregl) { $('#map').innerHTML = '<p style="padding:30px;color:#716c66">Map library failed to load. Check your connection.</p>'; return; }
  map = new maplibregl.Map({
    container: 'map',
    style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    bounds, fitBoundsOptions: { padding: isMobile ? 30 : { top: 50, bottom: 50, left: 360, right: 60 } },
    attributionControl: { compact: true }, cooperativeGestures: isMobile, maxPitch: 70,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-left');
  map.on('load', () => {
    const firstSymbol = (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
    map.addSource('pts', { type: 'geojson', data: PTS });
    map.addSource('bars', { type: 'geojson', data: BARS });
    map.addSource('edges', { type: 'geojson', data: edgeFC() });

    map.addLayer({ id: 'edges', type: 'line', source: 'edges', layout: { visibility: 'none', 'line-cap': 'round' },
      paint: { 'line-color': '#1d2bd8', 'line-width': ['interpolate', ['linear'], ['get', 'w'], 0.1, 0.6, 1, 2.4], 'line-opacity': ['interpolate', ['linear'], ['get', 'w'], 0.1, 0.18, 1, 0.75] } }, firstSymbol);
    map.addLayer({ id: 'edges-sel', type: 'line', source: 'edges', filter: ['==', ['get', 'a'], -1], layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#c2410c', 'line-width': ['interpolate', ['linear'], ['get', 'w'], 0.1, 1.2, 1, 3.6], 'line-opacity': 0.9 } }, firstSymbol);
    map.addLayer({ id: 'heat', type: 'heatmap', source: 'pts',
      paint: {
        'heatmap-weight': ['get', 'w'],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 8, 1.1, 12, 2.2],
        'heatmap-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 8, 14, 10, 30, 12, 70, 14, 160],
        'heatmap-opacity': 0.9,
        'heatmap-color': heatColorExpr('live'),
      } }, firstSymbol);
    map.addLayer({ id: 'bars', type: 'fill-extrusion', source: 'bars', layout: { visibility: 'none' },
      paint: { 'fill-extrusion-color': ['get', 'col'], 'fill-extrusion-height': ['get', 'hgt'], 'fill-extrusion-opacity': 0.92 } });
    map.addLayer({ id: 'pts-halo', type: 'circle', source: 'pts', filter: ['==', ['get', 'i'], caseIdx],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 9, 13, 18], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#14110f', 'circle-stroke-width': 1.4, 'circle-stroke-opacity': 0.7 } });
    map.addLayer({ id: 'pts', type: 'circle', source: 'pts',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3.2, 10, 4.8, 13, 9],
        'circle-color': ['get', 'col'],
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2,
      } });
    map.addLayer({ id: 'sel', type: 'circle', source: 'pts', filter: ['==', ['get', 'i'], -1],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 8, 13, 16], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1d2bd8', 'circle-stroke-width': 3 } });

    const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'tip' });
    const onHover = e => {
      map.getCanvas().style.cursor = 'pointer';
      const i = e.features[0].properties.i;
      pop.setLngLat([lons[i], lats[i]]).setHTML(`<b>${D.ids[i]}</b> · ${VAL[i].label}`).addTo(map);
    };
    const offHover = () => { map.getCanvas().style.cursor = ''; pop.remove(); };
    ['pts', 'bars'].forEach(l => {
      map.on('mousemove', l, onHover); map.on('mouseleave', l, offHover);
      map.on('click', l, e => { select(e.features[0].properties.i); });
    });
    mapReady = true;
    paint();
    if (S.sel >= 0) select(S.sel);
  });
}

function select(i) {
  S.sel = i;
  if (mapReady) {
    map.setFilter('sel', ['==', ['get', 'i'], i]);
    map.setFilter('edges-sel', ['any', ['==', ['get', 'a'], i], ['==', ['get', 'b'], i]]);
  }
  info(i);
}
window.trafficDemo = { select: i => select(i) };
function deselect() {
  S.sel = -1; $('#info').classList.remove('show');
  if (mapReady) { map.setFilter('sel', ['==', ['get', 'i'], -1]); map.setFilter('edges-sel', ['==', ['get', 'a'], -1]); }
}

function spark(i) {
  const W = 268, H = 74, a = D.hs[i], lo = Math.min(20, ...a) - 2, hi = 72;
  const x = h => 4 + h / 23 * (W - 8), y = v => H - 14 - (v - lo) / (hi - lo) * (H - 20);
  const pts = a.map((v, h) => `${x(h).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const net = D.hourly.map((v, h) => `${x(h).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const hx = x(Math.min(23, S.hour));
  const dots = a.map((v, h) => `<circle cx="${x(h).toFixed(1)}" cy="${y(v).toFixed(1)}" r="1.9" fill="${speedCol(v)}"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block">
    <polyline points="${net}" fill="none" stroke="#b5b0a8" stroke-width="1" stroke-dasharray="3 3"/>
    <polyline points="${pts}" fill="none" stroke="#14110f" stroke-width="1.6"/>${dots}
    ${S.mode === 'live' ? `<line x1="${hx}" x2="${hx}" y1="4" y2="${H - 12}" stroke="#1d2bd8" stroke-width="1.4"/>` : ''}
    <text x="4" y="${H - 1}" fill="#716c66" font-size="10" font-family="Inter">00</text>
    <text x="${x(12) - 6}" y="${H - 1}" fill="#716c66" font-size="10" font-family="Inter">12</text>
    <text x="${W - 16}" y="${H - 1}" fill="#716c66" font-size="10" font-family="Inter">23</text></svg>`;
}

function info(i, quiet) {
  const a = D.hs[i], minV = Math.min(...a), minH = a.indexOf(minV);
  const show = ['persistence', 'xgboost_ha', 'gru_local', 'gat', 'dcrnn'];
  const vals = show.map(m => D.sensorMae[S.per][m][S.h][i]);
  const vmax = Math.max(...vals.filter(v => v != null), 1);
  const best = Math.min(...vals.filter(v => v != null));
  const nb = new Set(D.edges.filter(e => e[0] === i || e[1] === i).flatMap(e => [e[0], e[1]])); nb.delete(i);
  const el = $('#info');
  el.innerHTML = `<button class="x" aria-label="Close">×</button>
    <h4>Sensor ${D.ids[i]}</h4>
    <div class="sub">${D.region[i]} · ${lats[i].toFixed(4)}, ${lons[i].toFixed(4)}${D.ids[i] === CASE_ID ? ' · <b style="color:#1d2bd8">case-study sensor</b>' : ''}</div>
    <div class="mini">
      <div><b style="color:${speedCol(FF[i])}">${fmt(FF[i], 0)}</b><span>best hourly mph</span></div>
      <div><b style="color:${speedCol(minV)}">${fmt(minV, 0)}</b><span>slowest · ${String(minH).padStart(2, '0')}:00</span></div>
      <div><b>${nb.size}</b><span>graph neighbours</span></div>
    </div>
    <div class="lbl">24-hour mean speed <span style="text-transform:none;letter-spacing:0;font-weight:500">(dashed = network)</span></div>
    ${spark(i)}
    <div class="lbl" style="margin-top:12px">Test MAE at this sensor · ${S.h.replace('min', ' min')} · ${S.per === 'all' ? 'all hours' : 'rush hours'}</div>
    <div class="mbars">${show.map((m, k) => `<div class="mbar"><span>${NAME[m]}</span><i style="width:${(vals[k] || 0) / vmax * 100}%;background:${COL[m]}"></i><em style="${vals[k] === best ? 'color:#137a3e' : ''}">${fmt(vals[k])}</em></div>`).join('')}</div>
    <div class="sub" style="margin:10px 0 0">Missing readings: ${fmt(D.zeroPct[i], 1)}%</div>`;
  el.querySelector('.x').onclick = deselect;
  el.classList.add('show');
  if (!quiet && mapReady && map.getZoom() < 10.5) map.easeTo({ center: [lons[i], lats[i]], zoom: 11, duration: 900 });
}

function legend() {
  let html = '';
  if (S.mode === 'live') {
    html = `<div class="bar" style="background:${gradCss(SPEED_STOPS, 22, 66)}"></div><div class="ticks"><span>22</span><span>35</span><span>45</span><span>55</span><span>66 mph</span></div>
      <div class="cap">Dot = mean speed at this hour. Heat = slowdown versus the sensor's own free-flow speed.</div>`;
  } else if (S.mode === 'error') {
    const [lo, hi] = errDomain();
    html = `<div class="bar" style="background:${gradCss(ERR_STOPS, 0, 1)}"></div><div class="ticks"><span>${fmt(lo, 1)}</span><span>${fmt((lo + hi) / 2, 1)}</span><span>${fmt(hi, 1)} mph</span></div>
      <div class="cap">Per-sensor mean absolute error on the test period. The scale is shared by all models, so switching models is a fair comparison.</div>`;
  } else if (S.mode === 'compare') {
    const d = VAL.dom || 1;
    html = `<div class="bar" style="background:${gradCss(DIV_STOPS, -1, 1)}"></div><div class="ticks"><span>B better ${fmt(d, 1)}</span><span>0</span><span>A better ${fmt(d, 1)}</span></div>
      <div class="cap">Blue = ${NAME[S.A]} has lower error at that sensor; orange = ${NAME[S.B]} does. Shading shows where A wins.</div>`;
  } else {
    html = `<div class="bar" style="background:${gradCss(GAP_STOPS, 0, 1)}"></div><div class="ticks"><span>0%</span><span>${fmt((VAL.mx || 20) / 2, 0)}%</span><span>${fmt(VAL.mx || 20, 0)}%+</span></div>
      <div class="cap">Share of each sensor's readings that were exactly 0 (sensor outage), masked from training and scoring.</div>`;
  }
  $('#legend').innerHTML = html;
}

function stats() {
  let h = '';
  if (S.mode === 'live') {
    const slow = VAL.filter(v => v.v < 45).length;
    const worst = VAL.reduce((b, v, i) => (v.v < VAL[b].v ? i : b), 0);
    h = `<div><b>${fmt(netAt(S.hour), 1)}</b><span>network mph</span></div><div><b>${slow}</b><span>sensors &lt; 45 mph</span></div><div><b>${D.ids[worst]}</b><span>slowest now</span></div>`;
    $('#clockT').textContent = hhmm(S.hour);
    $('#clockS').textContent = `Network average ${fmt(netAt(S.hour), 1)} mph`;
  } else if (S.mode === 'error') {
    const m = M(S.per, S.model, S.h);
    h = `<div><b>${fmt(m.mae)}</b><span>network MAE</span></div><div><b>${fmt(quantile(errArr(S.model), .5))}</b><span>median sensor</span></div><div><b>${fmt(Math.max(...errArr(S.model).filter(v => v != null)))}</b><span>hardest sensor</span></div>`;
  } else if (S.mode === 'compare') {
    const ds = VAL.map(v => v.v).filter(v => v != null);
    const win = ds.filter(v => v > 0).length;
    const ma = M(S.per, S.A, S.h).mae, mb = M(S.per, S.B, S.h).mae;
    h = `<div><b>${win}/${ds.length}</b><span>sensors A wins</span></div><div><b>${fmt(ma)} / ${fmt(mb)}</b><span>network MAE A / B</span></div>`;
  } else {
    h = `<div><b>${fmt(D.eda.zeroPct, 1)}%</b><span>readings missing</span></div><div><b>${D.zeroPct.filter(v => v > 15).length}</b><span>sensors &gt; 15% missing</span></div>`;
  }
  $('#mstat').innerHTML = h;
}

/* ---------- controls ---------- */
function pressSeg(seg, btn) { seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn)); }
function bindSeg(sel, fn) {
  const seg = $(sel);
  seg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; pressSeg(seg, b); fn(b.dataset); });
}
function setMode(m) {
  S.mode = m;
  $('#ctlLive').hidden = m !== 'live';
  $('#ctlError').hidden = m !== 'error';
  $('#ctlCompare').hidden = m !== 'compare';
  $('#ctlHorizon').hidden = !(m === 'error' || m === 'compare');
  if (m !== 'live') setPlaying(false);
  if (mapReady) map.setPaintProperty('heat', 'heatmap-color', heatColorExpr(m));
  paint();
}
bindSeg('#modeSeg', d => setMode(d.mode));
bindSeg('#hzSeg', d => { S.h = d.h; paint(); });
bindSeg('#perSeg', d => { S.per = d.p; paint(); });

const opts = (sel, cur) => MODELS.map(m => `<option value="${m}" ${m === cur ? 'selected' : ''}>${NAME[m]} (${PHL[phaseOf(m)]})</option>`).join('');
$('#errModel').innerHTML = opts('#errModel', S.model);
$('#cmpA').innerHTML = opts('#cmpA', S.A);
$('#cmpB').innerHTML = opts('#cmpB', S.B);
$('#errModel').onchange = e => { S.model = e.target.value; paint(); };
$('#cmpA').onchange = e => { S.A = e.target.value; paint(); };
$('#cmpB').onchange = e => { S.B = e.target.value; paint(); };

const range = $('#hourRange');
range.addEventListener('input', () => { S.hour = +range.value; setPlaying(false); paint(); });
function setPlaying(p) {
  S.playing = p;
  $('#playIcon').innerHTML = p ? '<path d="M2 1h3.5v12H2zM8.5 1H12v12H8.5z"/>' : '<path d="M2 1l11 6-11 6z"/>';
  if (p) { last = performance.now(); requestAnimationFrame(tick); }
}
$('#playBtn').onclick = () => { if (S.mode !== 'live') return; setPlaying(!S.playing); };
let last = performance.now(), acc = 0;
function tick(t) {
  if (!S.playing) return;
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  S.hour = (S.hour + dt * 1.4) % 24; range.value = S.hour;
  acc += dt;
  if (acc > 1 / 30) { acc = 0; paint(); }
  requestAnimationFrame(tick);
}

function layerVis(id, on) { if (mapReady) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }
$('#lyHeat').onchange = e => { S.heat = e.target.checked; layerVis('heat', S.heat); };
$('#lyDots').onchange = e => { S.dots = e.target.checked; layerVis('pts', S.dots); layerVis('pts-halo', S.dots); };
$('#lyGraph').onchange = e => { S.graph = e.target.checked; layerVis('edges', S.graph); };
$('#ly3d').onchange = e => {
  S.bars = e.target.checked; layerVis('bars', S.bars);
  if (mapReady) { map.getSource('bars').setData(BARS); paint(); map.easeTo({ pitch: S.bars ? 58 : 0, bearing: S.bars ? -18 : 0, duration: 1200 }); }
};

/* start the map only when near the viewport */
const mapObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { mapObs.disconnect(); initMap(); } }, { rootMargin: '400px' });
mapObs.observe($('#map'));
let autoplayed = false;
const playObs = new IntersectionObserver(es => {
  const vis = es.some(e => e.isIntersecting);
  if (vis && !autoplayed && S.mode === 'live') { autoplayed = true; S.hour = 5.5; setPlaying(true); }
}, { threshold: 0.45 });
playObs.observe($('#map'));
legend(); stats();

/* ================= VIDEO ================= */
$('#videoBtn').onclick = () => {
  $('#videoBox').innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/D0b2-9eVAi8?autoplay=1&rel=0" title="Project walkthrough video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>';
};
function goSensor(i) {
  if (S.mode !== 'live' && S.mode !== 'error') { pressSeg($('#modeSeg'), $('#modeSeg [data-mode=error]')); setMode('error'); }
  $('#map-sec').scrollIntoView({ behavior: 'smooth' });
  select(i);
}

/* ================= DAY GRID ================= */
(function dayGrid() {
  const box = $('#dayGrid'), cv = $('#dayCanvas'), tip = $('#dayTip');
  const dip = i => Math.min(...D.hs[i].slice(15, 20)) / FF[i];
  const order = D.ids.map((_, i) => i).sort((a, b) => dip(a) - dip(b));
  $('.grid-legend i').style.background = gradCss(SPEED_STOPS, 22, 66);
  const Mg = { l: 92, r: 6, t: 4, b: 24 };
  let geo = null;
  function draw() {
    const W = box.clientWidth, H = box.clientHeight, dpr = devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr;
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const cw = (W - Mg.l - Mg.r) / 24, rh = (H - Mg.t - Mg.b) / N;
    geo = { cw, rh };
    order.forEach((i, r) => { for (let h = 0; h < 24; h++) { c.fillStyle = speedCol(D.hs[i][h]); c.fillRect(Mg.l + h * cw, Mg.t + r * rh, Math.ceil(cw) + .5, Math.ceil(rh) + .5); } });
    c.fillStyle = '#716c66'; c.font = '12px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    const step = W < 560 ? 6 : 3;
    for (let h = 0; h < 24; h += step) c.fillText(String(h).padStart(2, '0') + ':00', Mg.l + (h + .5) * cw, H - 7);
    c.textAlign = 'right';
    c.fillText('Deepest', Mg.l - 8, Mg.t + 12); c.fillText('evening dip', Mg.l - 8, Mg.t + 27);
    c.fillText('Mildest', Mg.l - 8, H - Mg.b - 6);
  }
  const at = e => {
    const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    if (!geo) return null;
    const h = Math.floor((x - Mg.l) / geo.cw), r = Math.floor((y - Mg.t) / geo.rh);
    if (h < 0 || h > 23 || r < 0 || r >= N) return null;
    return { i: order[r], h, x, y };
  };
  cv.addEventListener('mousemove', e => {
    const p = at(e); if (!p) { tip.hidden = true; return; }
    tip.hidden = false; tip.style.left = p.x + 'px'; tip.style.top = p.y + 'px';
    tip.textContent = `Sensor ${D.ids[p.i]} · ${String(p.h).padStart(2, '0')}:00 · ${fmt(D.hs[p.i][p.h], 1)} mph`;
  });
  cv.addEventListener('mouseleave', () => { tip.hidden = true; });
  cv.addEventListener('click', e => { const p = at(e); if (p) goSensor(p.i); });
  const dayRO = new ResizeObserver(draw); dayRO.observe(box);
})();

/* ================= CHARTS ================= */
if (!window.Chart) return;
Chart.defaults.color = '#45413d';
Chart.defaults.borderColor = '#ece9e4';
Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
Chart.defaults.font.size = 13;
Chart.defaults.plugins.legend.labels.boxWidth = 12;
Chart.defaults.plugins.legend.labels.boxHeight = 12;
Chart.defaults.plugins.legend.labels.usePointStyle = true;
Chart.defaults.plugins.tooltip.backgroundColor = '#14110f';
Chart.defaults.plugins.tooltip.borderColor = '#14110f';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.padding = 10;
Chart.defaults.maintainAspectRatio = false;
Chart.defaults.animation.duration = 700;
const mph = { title: { display: true, text: 'MAE (mph)', color: '#716c66' } };
const charts = {};
const lazy = (id, make) => {
  const el = document.getElementById(id);
  const o = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { o.disconnect(); charts[id] = make(el); } }, { rootMargin: '200px' });
  o.observe(el);
};

/* --- data section --- */
lazy('chHourly', el => {
  const ctx = el.getContext('2d'), g = ctx.createLinearGradient(0, 0, 0, 300);
  g.addColorStop(0, 'rgba(29,43,216,.18)'); g.addColorStop(1, 'rgba(29,43,216,0)');
  return new Chart(el, { type: 'line', data: { labels: D.hourly.map((_, h) => String(h).padStart(2, '0') + ':00'),
    datasets: [{ label: 'Mean speed', data: D.hourly, borderColor: '#1d2bd8', backgroundColor: g, fill: true, tension: .35, pointRadius: 2.5, pointBackgroundColor: D.hourly.map(v => speedCol(v)), pointBorderWidth: 0, borderWidth: 2.2 }] },
    options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.parsed.y.toFixed(1)} mph` } } },
      scales: { y: { min: 45, max: 65, title: { display: true, text: 'mph', color: '#716c66' } }, x: { ticks: { maxTicksLimit: 12 } } } } });
});
lazy('chPeriods', el => new Chart(el, { type: 'bar', data: { labels: D.periods.map(p => p[0].replace('Weekday ', 'Wkday ')),
  datasets: [{ data: D.periods.map(p => p[1]), backgroundColor: D.periods.map(p => speedCol(p[1])), borderRadius: 6, barThickness: 22 }] },
  options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { min: 40, max: 65 }, y: { grid: { display: false } } } } }));
lazy('chZero', el => {
  const bins = [[0, 6], [6, 7], [7, 8], [8, 10], [10, 15], [15, 101]];
  const cnt = bins.map(([a, b]) => D.zeroPct.filter(v => v >= a && v < b).length);
  return new Chart(el, { type: 'bar', data: { labels: ['<6%', '6–7%', '7–8%', '8–10%', '10–15%', '>15%'],
    datasets: [{ data: cnt, backgroundColor: bins.map((_, i) => gapCol(i / 5)), borderRadius: 6 }] },
    options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.parsed.y} sensors` } } },
      scales: { y: { title: { display: true, text: 'sensors', color: '#716c66' } }, x: { title: { display: true, text: 'share of readings missing', color: '#716c66' }, grid: { display: false } } } } });
});
(function timeline() {
  const p = D.split, tot = p.train.n + p.validation.n + p.test.n;
  const seg = [['train', 'Train', '#14110f'], ['validation', 'Val', '#716c66'], ['test', 'Test', '#1d2bd8']];
  $('#timeline').innerHTML = seg.map(([k, l, c]) => `<div style="width:${p[k].n / tot * 100}%;background:${c}">${l} ${Math.round(p[k].n / tot * 100)}%</div>`).join('');
  $('#tlLegend').innerHTML = seg.map(([k, l]) => `<span>${l}: ${p[k].start} → ${p[k].end} · ${comma(p[k].n)} steps</span>`).join('');
})();

/* --- phase 1 --- */
const P1_INFO = {
  persistence: ['Baseline', 'Assume nothing changes: repeat the latest reading. Hard to beat at 5 minutes.'],
  historical_average: ['Baseline', 'The sensor\'s average speed for this weekday and time slot, learned from training data.'],
  random_forest_32: ['Tree ensemble', '100 trees on 32 causal features, with an ablation over feature groups.'],
  xgboost_32: ['Gradient boosting', 'XGBoost trained on the same 32 features with an MAE objective and early stopping.'],
  xgboost_ha: ['Boosting + prior', 'XGBoost with 4 extra historical-average features: what is normal right now, and how far off are we?'],
};
$('#p1Cards').innerHTML = Object.keys(P1_INFO).map(m => {
  const v = M('all', m, '60min').mae, best = m === 'xgboost_ha';
  return `<div class="model">
    <div class="tagline" style="color:${phaseOf(m) === 'p1' ? '#c2410c' : '#716c66'}">${P1_INFO[m][0]}${best ? '<span class="badge gold">Best in Phase 1</span>' : ''}</div><h4>${NAME[m]}</h4><p>${P1_INFO[m][1]}</p>
    <div class="m"><b style="color:${best ? '#c2410c' : '#14110f'}">${fmt(v)}</b><span>mph MAE at 60 min</span></div></div>`;
}).join('');

function hzLines(models, per, dashedFn) {
  return models.map(m => ({
    label: NAME[m], data: HZ.map(h => M(per, m, h).mae), borderColor: COL[m], backgroundColor: COL[m],
    borderWidth: m === 'dcrnn' || m === 'xgboost_ha' ? 3 : 2, borderDash: dashedFn && dashedFn(m) ? [6, 5] : [], tension: .25,
    pointRadius: 3.5, pointHoverRadius: 6,
  }));
}
const hzTip = { callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y.toFixed(3)} mph` } };
let p1Per = 'all';
lazy('chP1', el => new Chart(el, { type: 'line', data: { labels: HZL, datasets: hzLines(Object.keys(P1_INFO), p1Per) },
  options: { interaction: { mode: 'index', intersect: false }, plugins: { tooltip: hzTip }, scales: { y: mph } } }));
bindSeg('#p1PerSeg', d => { p1Per = d.p; const c = charts.chP1; if (!c) return; c.data.datasets = hzLines(Object.keys(P1_INFO), p1Per); c.update(); });

let impKey = 'xgb_ha';
const impData = k => { const a = D.p1.xgb_importance_60[k]; return { labels: a.map(x => x[0]), datasets: [{ data: a.map(x => x[1] * 100), backgroundColor: a.map(x => /ha_|anomaly/.test(x[0]) ? '#c2410c' : '#bdb7ae'), borderRadius: 5, barThickness: 14 }] }; };
lazy('chImp', el => new Chart(el, { type: 'bar', data: impData(impKey),
  options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.parsed.x.toFixed(1)}% of total gain` } } },
    scales: { x: { title: { display: true, text: '% of total gain (orange = historical-average features)', color: '#716c66' } }, y: { grid: { display: false }, ticks: { font: { size: 12 } } } } } }));
bindSeg('#impSeg', d => { impKey = d.k; const c = charts.chImp; if (!c) return; c.data = impData(impKey); c.update(); });

lazy('chAbl', el => {
  const lab = { A: 'A · lags only', B: 'B · + time of day / week', C: 'C · + rolling stats', D: 'D · all 32 features' };
  const cols = { A: '#bdb7ae', B: '#e8935c', C: '#c2410c', D: '#7a2a08' };
  return new Chart(el, { type: 'bar', data: { labels: HZL, datasets: 'ABCD'.split('').map(k => ({ label: lab[k], data: D.p1.rf_ablation[k], backgroundColor: cols[k], borderRadius: 4 })) },
    options: { plugins: { tooltip: hzTip }, scales: { y: { ...mph, min: 2 }, x: { grid: { display: false } } } } });
});

/* --- phase 2 --- */
const P2_INFO = [
  ['gru_local', 'Deep, no graph', 'A GRU encoder over each sensor\'s 12-step window. Same inputs as the graph models, minus the road network. Isolates "deep learning" from "graph".'],
  ['gat', 'Graph attention', 'Multi-head masked graph attention: each sensor learns how much to listen to each road neighbour, then a temporal encoder forecasts all horizons.'],
  ['dcrnn', 'Diffusion convolutional RNN', 'GRU cells whose matrix multiplies are replaced by K=2 forward and reverse random-walk diffusion on the road graph, in a seq2seq encoder–decoder.'],
];
$('#p2Cards').innerHTML = P2_INFO.map(([m, t, d]) => {
  const v = M('all', m, '60min'), c = D.metrics.cost[m], best = m === 'dcrnn';
  return `<div class="model">
    <div class="tagline" style="color:#1d2bd8">${t}${best ? '<span class="badge teal">Best in Phase 2</span>' : ''}</div><h4>${NAME[m]}</h4><p>${d}</p>
    <div class="m"><b style="color:${best ? '#1d2bd8' : '#14110f'}">${fmt(v.mae)}</b><span>± ${fmt(v.sd, 3)} mph MAE at 60 min, ${comma(c.params)} parameters, ${c.seeds} seeds</span></div></div>`;
}).join('');

let p2Per = 'all';
const p2Sets = per => [...hzLines(['persistence', 'xgboost_ha'], per, () => true), ...hzLines(['gru_local', 'gat', 'dcrnn'], per)];
lazy('chP2', el => new Chart(el, { type: 'line', data: { labels: HZL, datasets: p2Sets(p2Per) },
  options: { interaction: { mode: 'index', intersect: false }, plugins: { tooltip: hzTip }, scales: { y: mph } } }));
bindSeg('#p2PerSeg', d => { p2Per = d.p; const c = charts.chP2; if (!c) return; c.data.datasets = p2Sets(p2Per); c.update(); });

lazy('chCtrl', el => {
  const ms = ['gru_local', 'gat_identity', 'gat_shuffled', 'gat', 'dcrnn_identity', 'dcrnn'];
  const lab = ['GRU · no graph', 'GAT · identity', 'GAT · shuffled', 'GAT · real roads', 'DCRNN · identity', 'DCRNN · real roads'];
  const xha = M('all', 'xgboost_ha', '60min').mae;
  return new Chart(el, { type: 'bar', data: { labels: lab, datasets: [
    { label: '60-min MAE', data: ms.map(m => M('all', m, '60min').mae), backgroundColor: ms.map(m => COL[m]), borderRadius: 6, barThickness: 34 },
    { type: 'line', label: `XGBoost + HA (${fmt(xha)})`, data: ms.map(() => xha), borderColor: COL.xgboost_ha, borderDash: [6, 5], pointRadius: 0, borderWidth: 2 },
  ] }, options: { plugins: { tooltip: hzTip }, scales: { y: { ...mph, min: 3.4, max: 4.6 }, x: { grid: { display: false }, ticks: { font: { size: 11 } } } } } });
});

lazy('chOnset', el => {
  const rows = D.onset60;
  return new Chart(el, { type: 'bar', data: { labels: rows.map(r => NAME[r[0]] || r[0]),
    datasets: [{ label: 'Onset recall @ 60 min', data: rows.map(r => r[1]), backgroundColor: rows.map(r => COL[r[0]] || '#888'), borderRadius: 5, barThickness: 16 }] },
    options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` caught ${c.parsed.x.toFixed(1)}% of onsets · precision ${rows[c.dataIndex][2]}%` } } },
      scales: { x: { max: 50, title: { display: true, text: '% of jam onsets predicted 60 min ahead', color: '#716c66' } }, y: { grid: { display: false } } } } });
});

(function hyps() {
  const short = {
    H0: 'Graph models (GAT, DCRNN) do not differ from XGBoost + HA',
    H1: 'GAT beats the no-graph GRU at 30 and 60 min',
    H2: 'GAT beats GAT-identity, and a shuffled graph does not help',
    H3: 'The graph gain is larger in rush hours than off-peak',
    H4: 'The graph gain grows with the horizon',
    H5: 'The gain is larger at well-connected sensors and at jam onsets',
  };
  const detail = h => {
    const r60 = h.rows.find(r => r.horizon === '60min' && r.diff != null);
    if (h.id === 'H5') return 'Spearman ρ(degree, gain) = 0.284 · gain at onsets 2.22 vs 0.10 mph elsewhere (60 min)';
    if (h.id === 'H0') return 'DCRNN: tied at 5 and 60 min, better at 15 and 30 · GAT: worse at every horizon';
    if (h.id === 'H2') return 'Part a holds at every horizon; part b fails, since even a shuffled graph helps slightly (−0.04 mph at 60 min)';
    if (h.id === 'H4') return h.rows.map(r => `${r.horizon.split(' ')[0]}: +${fmt(r.diff, 3)}`).join(' · ');
    return r60 ? `60 min: Δ = ${fmt(r60.diff, 3)} mph, 95% CI [${fmt(r60.lo, 3)}, ${fmt(r60.hi, 3)}]` : '';
  };
  $('#hyps').innerHTML = D.hypotheses.sort((a, b) => a.id.localeCompare(b.id)).map(h => `<div class="hyp"><div class="id">${h.id}</div>
    <div><div class="st">${short[h.id] || h.statement}</div><div class="rw">${detail(h)}</div></div>
    <span class="verdict ${h.verdict}">${h.verdict.replace('_only', '').replace('_', ' ')}</span></div>`).join('');
})();

/* case study */
let caseH = '60min';
const shiftT = (t, mins) => { const [h, m] = t.split(':').map(Number); const x = (h * 60 + m + mins) % 1440; return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
function caseData(h) {
  const off = parseInt(h, 10), c = D.case;
  const ms = ['persistence', 'random_forest_32', 'xgboost_ha', 'gru_local', 'gat', 'dcrnn'];
  return { labels: c.t.map(t => shiftT(t, off)), datasets: [
    { label: 'Actual speed', data: c['y' + h], borderColor: '#14110f', borderWidth: 2.6, pointRadius: 0, tension: .2, order: 0 },
    ...ms.map(m => ({ label: NAME[m], data: c[`${m}_${h}`], borderColor: COL[m], borderWidth: m === 'dcrnn' || m === 'xgboost_ha' ? 2.4 : 1.6,
      pointRadius: 0, tension: .2, borderDash: phaseOf(m) === 'p2' ? [] : [5, 4], hidden: !['persistence', 'xgboost_ha', 'dcrnn'].includes(m) })),
  ] };
}
$('#caseSub').textContent = `Actual speed vs forecasts made 15 or 60 minutes earlier, ${D.case.date} (Monday). Dashed = Phase 1 / baseline, solid = Phase 2.`;
lazy('chCase', el => new Chart(el, { type: 'line', data: caseData(caseH),
  options: { interaction: { mode: 'index', intersect: false }, plugins: { tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y == null ? '–' : c.parsed.y.toFixed(1)} mph` } } },
    scales: { y: { title: { display: true, text: 'mph', color: '#716c66' } }, x: { ticks: { maxTicksLimit: 12 } } } } }));
bindSeg('#caseHz', d => { caseH = d.h; const c = charts.chCase; if (!c) return; const hid = c.data.datasets.map((_, i) => !c.isDatasetVisible(i)); c.data = caseData(caseH); c.data.datasets.forEach((ds, i) => { ds.hidden = hid[i]; }); c.update(); });

/* --- leaderboard --- */
const LB = { h: '60min', per: 'all', key: 'mae', asc: true };
function leaderboard() {
  const rows = MODELS.map(m => { const v = M(LB.per, m, LB.h), c = D.metrics.cost[m]; return { m, ...v, ph: phaseOf(m), params: c.params, train: c.train_s }; });
  const pers = rows.find(r => r.m === 'persistence').mae;
  rows.forEach(r => { r.gain = (1 - r.mae / pers) * 100; });
  rows.sort((a, b) => { const x = a[LB.key] ?? Infinity, y = b[LB.key] ?? Infinity; if (typeof x === 'string') return LB.asc ? x.localeCompare(y) : y.localeCompare(x); return LB.asc ? x - y : y - x; });
  const best = Math.min(...rows.map(r => r.mae)), maxMae = Math.max(...rows.map(r => r.mae));
  const cols = [['m', 'Model'], ['mae', 'MAE'], ['rmse', 'RMSE'], ['mape', 'MAPE %'], ['gain', 'vs persistence'], ['params', 'Params'], ['train', 'Train time']];
  $('#lb').innerHTML = `<thead><tr>${cols.map(([k, l]) => `<th data-k="${k}" class="${LB.key === k ? 'sorted' : ''}">${l}${LB.key === k ? (LB.asc ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr>
    <td><span class="cellbar" style="width:9px;height:9px;border-radius:50%;background:${COL[r.m]}"></span><span class="nm">${NAME[r.m]}</span><span class="ph ${r.ph}">${PHL[r.ph]}</span></td>
    <td class="${r.mae === best ? 'best' : ''}"><span class="cellbar" style="width:${(r.mae / maxMae * 60).toFixed(0)}px;background:${COL[r.m]}"></span>${fmt(r.mae, 3)}${r.sd ? `<span style="color:#716c66"> ±${fmt(r.sd, 3)}</span>` : ''}</td>
    <td>${fmt(r.rmse, 3)}</td><td>${fmt(r.mape, 1)}</td>
    <td style="color:${r.gain > 0 ? '#137a3e' : r.gain < 0 ? '#b42318' : '#716c66'}">${r.m === 'persistence' ? '–' : (r.gain > 0 ? '−' : '+') + fmt(Math.abs(r.gain), 1) + '%'}</td>
    <td>${r.params ? comma(r.params) : '–'}</td><td>${r.train ? Math.round(r.train / 60) + ' min' : '–'}</td></tr>`).join('')}</tbody>`;
  $$('#lb th').forEach(th => th.onclick = () => { const k = th.dataset.k; if (LB.key === k) LB.asc = !LB.asc; else { LB.key = k; LB.asc = k !== 'gain'; } leaderboard(); });
}
leaderboard();
bindSeg('#lbHz', d => { LB.h = d.h; leaderboard(); });
bindSeg('#lbPer', d => { LB.per = d.p; leaderboard(); });

lazy('chRegion', el => {
  const ms = ['persistence', 'xgboost_ha', 'gat', 'dcrnn'];
  return new Chart(el, { type: 'bar', data: { labels: D.regions.map(r => `${r.region} (${r.sensors ?? '?'})`),
    datasets: ms.map(m => ({ label: NAME[m], data: D.regions.map(r => r.mae[m]), backgroundColor: COL[m], borderRadius: 4 })) },
    options: { plugins: { tooltip: hzTip }, scales: { y: mph, x: { grid: { display: false } } } } });
});

/* --- signal --- */
(function signal() {
  const P = D.signal.policies;
  const order = [['fixed_pretimed', 'Fixed timing', '#b42318'], ['reactive_actuated', 'Reactive (current speed)', '#8a847c'], ['forecast_gru_local', 'Forecast · GRU', COL.gru_local],
    ['forecast_gat', 'Forecast · GAT', COL.gat], ['forecast_xgboost_ha', 'Forecast · XGBoost + HA', COL.xgboost_ha], ['forecast_dcrnn', 'Forecast · DCRNN', COL.dcrnn], ['forecast_perfect', 'Perfect foresight (oracle)', '#14110f']];
  const lmax = Math.log10(P.fixed_pretimed.mean_delay_s * 1.05);
  $('#policies').innerHTML = order.map(([k, l, c]) => { const v = P[k].mean_delay_s; return `<div class="policy"><span>${l}</span><div><div class="bar" style="width:${(Math.log10(v) / lmax * 100).toFixed(1)}%;background:${c}"></div></div><em>${comma(v.toFixed(1))} s</em></div>`; }).join('')
    + `<p style="font-size:12.5px;margin-top:12px">Spillback rate: fixed timing ${fmt(P.fixed_pretimed.spillback_rate_pct, 1)}% of cycles vs 0% for every adaptive policy.</p>`;
  $('#sigRuns').textContent = comma(D.signal.meta.runs);
  $('#sigDisc').innerHTML = '<b>Caveat.</b> ' + D.signal.meta.disclaimer;
})();

/* --- sensor scatter: DCRNN vs XGBoost + HA --- */
let scatH = '60min';
function scatCfg(h) {
  const a = D.sensorMae.all.xgboost_ha[h], b = D.sensorMae.all.dcrnn[h];
  const pts = a.map((x, i) => ({ x, y: b[i], i })).filter(p => p.x != null && p.y != null);
  const better = pts.filter(p => p.y < p.x), worse = pts.filter(p => p.y >= p.x);
  const lo = Math.floor(Math.min(...pts.map(p => Math.min(p.x, p.y)))), hi = Math.ceil(Math.max(...pts.map(p => Math.max(p.x, p.y))));
  return {
    data: { datasets: [
      { label: `DCRNN better (${better.length} sensors)`, data: better, backgroundColor: 'rgba(29,43,216,.65)', pointRadius: 3.5, pointHoverRadius: 6 },
      { label: `XGBoost + HA better (${worse.length})`, data: worse, backgroundColor: 'rgba(194,65,12,.65)', pointRadius: 3.5, pointHoverRadius: 6 },
      { type: 'line', label: 'Equal error', data: [{ x: lo, y: lo }, { x: hi, y: hi }], borderColor: '#9a948c', borderDash: [5, 4], pointRadius: 0, borderWidth: 1.2 },
    ] },
    scales: { x: { type: 'linear', min: lo, max: hi, title: { display: true, text: 'XGBoost + HA MAE (mph)', color: '#716c66' } },
      y: { min: lo, max: hi, title: { display: true, text: 'DCRNN MAE (mph)', color: '#716c66' } } },
  };
}
lazy('chScatter', el => { const c = scatCfg(scatH); return new Chart(el, { type: 'scatter', data: c.data,
  options: { scales: c.scales,
    plugins: { tooltip: { filter: t => t.raw.i != null, callbacks: { label: t => ` Sensor ${D.ids[t.raw.i]}: XGBoost + HA ${t.raw.x.toFixed(2)}, DCRNN ${t.raw.y.toFixed(2)} mph` } } },
    onClick: (e, els) => { const el0 = els[0]; if (!el0) return; const p = charts.chScatter.data.datasets[el0.datasetIndex].data[el0.index]; if (p.i != null) goSensor(p.i); } } }); });
bindSeg('#scatHz', d => { scatH = d.h; const ch = charts.chScatter; if (!ch) return; const c = scatCfg(scatH); ch.data = c.data; ch.options.scales = c.scales; ch.update(); });

/* --- graph gain vs connectivity --- */
lazy('chDeg', el => {
  const gi = D.sensorMae.all.gat_identity['60min'], g = D.sensorMae.all.gat['60min'];
  const pts = D.deg.map((d, i) => ({ x: d + ((i * 7919) % 100) / 250 - .2, y: gi[i] != null && g[i] != null ? gi[i] - g[i] : null, i, d })).filter(p => p.y != null);
  const maxD = Math.max(...D.deg);
  const edges = [0, 5, 10, 15, 20, maxD + 1];
  const bins = edges.slice(0, -1).map((a, k) => { const sel = pts.filter(p => p.d >= a && p.d < edges[k + 1]); return sel.length ? { x: sel.reduce((s, p) => s + p.d, 0) / sel.length, y: sel.reduce((s, p) => s + p.y, 0) / sel.length, n: sel.length } : null; }).filter(Boolean);
  return new Chart(el, { type: 'scatter', data: { datasets: [
    { label: 'Sensor', data: pts, backgroundColor: 'rgba(91,108,240,.45)', pointRadius: 3, pointHoverRadius: 6 },
    { type: 'line', label: 'Average by degree band', data: bins, borderColor: '#14110f', backgroundColor: '#14110f', borderWidth: 2, pointRadius: 4, tension: 0 },
  ] }, options: {
    scales: { x: { type: 'linear', title: { display: true, text: 'Road links at the sensor (in + out)', color: '#716c66' } },
      y: { title: { display: true, text: 'MAE removed by the real graph (mph)', color: '#716c66' } } },
    plugins: { tooltip: { callbacks: { label: t => t.raw.i != null ? ` Sensor ${D.ids[t.raw.i]}: ${t.raw.d} links, gain ${t.raw.y.toFixed(2)} mph` : ` Average gain ${t.raw.y.toFixed(2)} mph over ${t.raw.n} sensors` } } },
    onClick: (e, els) => { const el0 = els[0]; if (!el0 || el0.datasetIndex !== 0) return; goSensor(pts[el0.index].i); } } });
});
$('#degSub').textContent += '. Spearman ρ = 0.28 across the 207 sensors.';

/* --- precision vs recall --- */
const pointLabels = { id: 'pointLabels', afterDatasetsDraw(ch) {
  const c = ch.ctx; c.save(); c.font = '12px Inter, system-ui, sans-serif'; c.fillStyle = '#45413d'; c.textBaseline = 'middle';
  ch.data.datasets.forEach((ds, k) => { const meta = ch.getDatasetMeta(k); meta.data.forEach((pt, j) => { const lab = ds.data[j].lab; if (lab) c.fillText(lab, pt.x + 8, pt.y); }); });
  c.restore(); } };
let prH = '60min';
const PR_LABEL = ['persistence', 'historical_average', 'random_forest_32', 'xgboost_ha', 'gru_local', 'gat', 'dcrnn'];
const prData = h => ({ datasets: [{ label: 'Model', data: MODELS.filter(m => D.events[m] && D.events[m][h]).map(m => ({ x: D.events[m][h].rec, y: D.events[m][h].prec, m, lab: PR_LABEL.includes(m) ? NAME[m] : '' })),
  backgroundColor: MODELS.filter(m => D.events[m] && D.events[m][h]).map(m => COL[m]), pointRadius: 7, pointHoverRadius: 9, borderColor: '#fff', borderWidth: 1.5 }] });
lazy('chPR', el => new Chart(el, { type: 'scatter', data: prData(prH), plugins: [pointLabels],
  options: { layout: { padding: { right: 120 } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: t => ` ${NAME[t.raw.m]}: recall ${t.raw.x}%, precision ${t.raw.y}%` } } },
    scales: { x: { title: { display: true, text: 'Recall: share of congested readings flagged (%)', color: '#716c66' } }, y: { title: { display: true, text: 'Precision: share of flags that were right (%)', color: '#716c66' } } } } }));
bindSeg('#prHz', d => { prH = d.h; const c = charts.chPR; if (!c) return; c.data = prData(prH); c.update(); });

/* --- nav --- */
const links = $$('#navLinks a');
const secs = links.map(a => $(a.getAttribute('href')));
addEventListener('scroll', () => {
  const y = scrollY + 120; let k = -1;
  secs.forEach((s, i) => { if (s && s.offsetTop <= y) k = i; });
  links.forEach((a, i) => a.classList.toggle('on', i === k));
}, { passive: true });
})();
