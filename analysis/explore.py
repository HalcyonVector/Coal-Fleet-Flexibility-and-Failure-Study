"""Exploratory follow-up, written after the registered results were seen.

M2 tied wider load swings to more tube leaks. Swings could be the cause, or the first sign of
a leak that is already under way. This measures the same 7-day swing, but ending 1, 8 and 15
days before the day at risk, and repeats it for failures that load swings should not cause.

    python analysis/explore.py      # writes data/explore.json
"""

import json

import pandas as pd

from models import CLASSES, ROOT, fit, load, row


def main():
    full = pd.read_parquet(ROOT / "data/panel.parquet", columns=["unit_id", "date", "swing_7d"])
    full = full.sort_values(["unit_id", "date"])
    p = load()
    for lag in (7, 14):
        full[f"swing_{lag}"] = full.groupby("unit_id", observed=True).swing_7d.shift(lag)
    p = p.merge(full.drop(columns="swing_7d"), on=["unit_id", "date"])
    p["low10"] = p.low_30d / 10
    base = ["starts_30d", "low10", "other_starts_30d"]
    out = {"note": "exploratory, not registered", "lags": [], "classes": {}}
    for days, col in ((1, "swing_7d"), (8, "swing_7"), (15, "swing_14")):
        t, info = fit(p.assign(swing=p[col] * 10), "n_tube", ["swing", *base], collapse=False)
        out["lags"].append({"ends_days_before": days, **row(t, "swing"), "events": info["events"]})
    for c in CLASSES:
        t, info = fit(p.assign(swing=p.swing_7d * 10), f"n_{c}", ["swing", *base], collapse=False)
        out["classes"][c] = {**row(t, "swing"), "events": info["events"]}
    (ROOT / "data/explore.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=0))


if __name__ == "__main__":
    main()
