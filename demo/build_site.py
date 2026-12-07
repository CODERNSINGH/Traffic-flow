"""Export every number the demo site shows into demo/assets/site-data.js.

Reads only result files already in the repository (data/metadata/**), plus the
sensor graph, case study and model metadata in demo/assets/legacy-data.js
(exported earlier by demo/build_demo.py, which needs data/raw/adj_mx.pkl,
not committed).

    python demo/build_site.py
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
META = ROOT / "data/metadata"
LEGACY = ROOT / "demo/assets/legacy-data.js"
OUT = ROOT / "demo/assets/site-data.js"

HORIZONS = ["5min", "15min", "30min", "60min"]
PHASE1 = ["persistence", "historical_average", "random_forest_32", "xgboost_32", "xgboost_ha"]
PHASE2 = ["gru_local", "gat_identity", "gat_shuffled", "gat", "dcrnn_identity", "dcrnn"]
MODELS = PHASE1 + PHASE2


def r(x, n=3):
    return None if pd.isna(x) else round(float(x), n)


def legacy() -> dict:
    s = LEGACY.read_text()
    return json.loads(s[s.index("=") + 1:].rstrip().rstrip(";"))


def metrics_table() -> dict:
    m = pd.read_csv(META / "phase2/metrics_summary.csv")
    m = m[m.split == "test"]
    out = {}
    for row in m.itertuples():
        out.setdefault(row.period, {}).setdefault(row.model, {})[row.horizon] = {
            "mae": r(row.mae_mean), "sd": r(row.mae_sd, 4), "rmse": r(row.rmse_mean), "mape": r(row.mape_mean, 2),
        }
    cost = m.groupby("model")[["params", "train_seconds_mean", "n_seeds"]].first()
    out["cost"] = {k: {"params": None if pd.isna(v.params) else int(v.params),
                       "train_s": r(v.train_seconds_mean, 0), "seeds": int(v.n_seeds)} for k, v in cost.iterrows()}
    return out


def sensor_errors(ids: list[str]) -> dict:
    cols = ["split", "horizon", "model", "period", "sensor_id", "mae"]
    sm = pd.read_csv(META / "phase2/sensor_metrics.csv", usecols=cols, dtype={"sensor_id": str})
    sm = sm[(sm.split == "test") & sm.period.isin(["all", "peak"])]
    out: dict = {}
    for (period, model, horizon), g in sm.groupby(["period", "model", "horizon"]):
        out.setdefault(period, {}).setdefault(model, {})[horizon] = (
            g.set_index("sensor_id")["mae"].reindex(ids).round(2).where(lambda s: s.notna(), None).tolist())
    return out


def regions() -> list:
    rm = pd.read_csv(META / "phase2/region_metrics.csv")
    rm = rm[(rm.split == "test") & (rm.period == "all") & (rm.horizon == "60min")]
    cp = pd.read_csv(META / "corridor_performance.csv").set_index("region")
    rows = []
    for reg, g in rm.groupby("region"):
        g = g.set_index("model")
        rows.append({
            "region": reg,
            "sensors": int(cp.loc[reg, "sensor_count"]) if reg in cp.index else None,
            "drop_am": r(cp.loc[reg, "morning_speed_drop_pct"], 1) if reg in cp.index else None,
            "drop_pm": r(cp.loc[reg, "evening_speed_drop_pct"], 1) if reg in cp.index else None,
            "mae": {m: r(g.loc[m, "mae"]) for m in MODELS if m in g.index},
        })
    return sorted(rows, key=lambda x: -(x["mae"].get("persistence") or 0))


def events() -> dict:
    ev = pd.read_csv(META / "phase2/events.csv")
    out = {}
    for row in ev.itertuples():
        out.setdefault(row.model, {})[row.horizon] = {
            "prec": r(row.precision_congestion * 100, 1), "rec": r(row.recall_congestion * 100, 1),
            "onset": r(row.recall_onset * 100, 1),
        }
    return out


def overview() -> dict:
    eda = json.loads((META / "eda_summary.json").read_text())
    split = json.loads((META / "split_contract.json").read_text())["partitions"]
    tp = pd.read_csv(META / "traffic_period_profile.csv")
    sig = json.loads((META / "phase2/signal_sim_real_summary.json").read_text())
    return {
        "eda": {
            "timestamps": eda["coverage"]["timestamp_count"],
            "sensors": eda["coverage"]["sensor_count"],
            "cells": eda["availability"]["total_sensor_cells"],
            "valid": eda["availability"]["valid_sensor_cells"],
            "zeroPct": r(eda["availability"]["excluded_fraction"] * 100, 1),
            "meanSpeed": r(eda["overall_valid_speed"]["mean"], 1),
            "medianSpeed": r(eda["overall_valid_speed"]["median"], 1),
        },
        "split": {k: {"start": v["start_inclusive"][:10], "end": v["end_inclusive"][:10], "n": v["grid_timestamps"]}
                  for k, v in split.items()},
        "periods": [[row.period, r(row.mean_speed, 1)] for row in tp.itertuples()],
        "signal": {"meta": {k: sig["metadata"][k] for k in ["disclaimer", "window", "cycle_length_s", "runs"]}
                   | {"n_sensors": len(sig["metadata"]["sensors"]), "sensors": sig["metadata"]["sensors"]},
                   "policies": sig["policies"]},
    }


def main() -> None:
    L = legacy()
    ids = L["ids"]
    data = {
        "ids": ids, "lat": L["lat"], "lon": L["lon"], "region": L["region"], "deg": L["deg"],
        "zeroPct": L["zeroPct"], "edges": L["edges"], "hs": L["hs"], "hourly": L["hourly"],
        "att": {k: L["att"][k] for k in ["mass_self", "mass_neighbours", "entropy"]},
        "case": L["case"], "p1": L["p1"], "p2": L["p2"], "onset60": L["onset60"], "hypotheses": L["hypotheses"],
        "metrics": metrics_table(), "sensorMae": sensor_errors(ids), "regions": regions(), "events": events(),
    } | overview()
    OUT.write_text("/* generated by demo/build_site.py from data/metadata, do not edit */\nwindow.D = "
                   + json.dumps(data, separators=(",", ":")) + ";\n")
    print("wrote", OUT, f"({OUT.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
