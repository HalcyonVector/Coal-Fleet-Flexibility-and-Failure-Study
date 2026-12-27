"""M6: gradient-boosted 30-day tube-leak risk, tested on later years than it was trained on.

python analysis/risk.py            # evaluate, refit on all data, save model, score the latest day
python analysis/risk.py --score    # score the latest day with the saved model
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.metrics import brier_score_loss, roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
MODEL = ROOT / "analysis/risk_model.json"
HORIZON = 30
SPLIT = pd.Timestamp("2025-01-01")
FEATURES = {
    "tube_365d": "Tube leaks in the past year",
    "forced_90d": "Forced outages in the past 90 days",
    "age": "Unit age",
    "capacity_mw": "Unit size",
    "supercritical": "Supercritical design",
    "lf_30d": "Average load, past 30 days",
    "swing_7d": "Load swing, past 7 days",
    "low_30d": "Low-load days, past 30 days",
    "deep_30d": "Deep low-load days, past 30 days",
    "starts_30d": "Reserve-shutdown returns, past 30 days",
    "starts_90d": "Reserve-shutdown returns, past 90 days",
    "since_rsd": "Days since a reserve shutdown",
    "since_other": "Days since any other outage",
    "since_overhaul": "Days since a long planned outage",
    "stock_days": "Coal stock at the station",
}
PARAMS = dict(
    objective="binary:logistic",
    max_depth=4,
    eta=0.04,
    subsample=0.7,
    colsample_bytree=0.7,
    min_child_weight=40,
    reg_lambda=5,
    seed=11,
    nthread=6,
)
ROUNDS = 220


def features(p):
    x = p[list(FEATURES)].copy()
    x["supercritical"] = x.supercritical.astype(int)
    for c in ("since_rsd", "since_other", "since_overhaul"):
        x[c] = x[c].clip(upper=730)
    return x.astype(float)


def snapshots(p):
    """Weekly snapshots of units online that day, labelled by a tube leak in the next 30 days."""
    p = p.sort_values(["unit_id", "date"]).reset_index(drop=True)
    c = p.groupby("unit_id", observed=True).n_tube.cumsum()
    ahead = c.groupby(p.unit_id, observed=True).shift(-HORIZON)
    p["label"] = (ahead - c).where(ahead.notna())
    d = p[p.at_risk & p.label.notna() & (p.date.dt.dayofweek == 0)].copy()
    d["label"] = (d.label > 0).astype(int)
    return d


def evaluate(d):
    # A 30-day gap keeps training labels from reaching into the test period.
    tr, te = d[d.date < SPLIT - pd.Timedelta(f"{HORIZON}D")], d[d.date >= SPLIT]
    m = xgb.train(PARAMS, xgb.DMatrix(features(tr), tr.label), ROUNDS)
    pred = m.predict(xgb.DMatrix(features(te)))
    past = tr.groupby("unit_id", observed=True).label.agg(["sum", "count"])
    base = tr.label.mean()
    rate = ((past["sum"] + 20 * base) / (past["count"] + 20)).reindex(te.unit_id).fillna(base).to_numpy()
    q = pd.qcut(pred, 10, labels=False, duplicates="drop")
    cal = (
        pd.DataFrame({"q": q, "p": pred, "y": te.label.to_numpy()})
        .groupby("q")
        .agg(predicted=("p", "mean"), observed=("y", "mean"), n=("y", "size"))
        .round(4)
    )
    return {
        "auc": round(roc_auc_score(te.label, pred), 4),
        "auc_baseline": round(roc_auc_score(te.label, rate), 4),
        "brier": round(brier_score_loss(te.label, pred), 5),
        "brier_baseline": round(brier_score_loss(te.label, rate), 5),
        "base_rate_train": round(float(base), 4),
        "base_rate_test": round(float(te.label.mean()), 4),
        "n_train": len(tr),
        "n_test": len(te),
        "calibration": [{k: round(float(v), 4) for k, v in r.items()} for r in cal.to_dict("records")],
    }


def score(p, m):
    """Latest online day of each unit seen in the last 7 days, with the factors that move its score most."""
    last = p.date.max()
    d = p[p.at_risk & (p.date > last - pd.Timedelta("7D"))].sort_values("date").drop_duplicates("unit_id", keep="last")
    x = features(d)
    dm = xgb.DMatrix(x)
    pred, contrib = m.predict(dm), m.predict(dm, pred_contribs=True)
    names = list(FEATURES)
    out = {}
    for i, uid in enumerate(d.unit_id):
        c = contrib[i, :-1]
        top = np.argsort(-np.abs(c))[:5]
        out[str(uid)] = {
            "risk": round(float(pred[i]), 4),
            "as_of": str(d.date.iloc[i].date()),
            "factors": [
                {
                    "name": FEATURES[names[j]],
                    "key": names[j],
                    "value": None if np.isnan(x.iloc[i, j]) else round(float(x.iloc[i, j]), 3),
                    "effect": round(float(np.exp(c[j])), 3),
                }
                for j in top
            ],
        }
    return {"typical": round(float(np.median(pred)), 4), "units": out}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--score", action="store_true")
    p = pd.read_parquet(ROOT / "data/panel.parquet")
    m = xgb.Booster()
    if a.parse_args().score:
        m.load_model(MODEL)
    else:
        d = snapshots(p)
        ev = evaluate(d)
        m = xgb.train(PARAMS, xgb.DMatrix(features(d), d.label), ROUNDS)
        m.save_model(MODEL)
        imp = np.abs(
            m.predict(xgb.DMatrix(features(d.sample(min(len(d), 40000), random_state=1))), pred_contribs=True)[:, :-1]
        ).mean(0)
        ev["importance"] = [
            {"name": FEATURES[k], "value": round(float(v), 4)}
            for k, v in sorted(zip(FEATURES, imp), key=lambda t: -t[1])
        ]
        (ROOT / "data/risk_eval.json").write_text(json.dumps(ev, indent=1))
        print(json.dumps(ev, indent=1))
    (ROOT / "data/risk_scores.json").write_text(json.dumps(score(p, m)))


if __name__ == "__main__":
    main()
