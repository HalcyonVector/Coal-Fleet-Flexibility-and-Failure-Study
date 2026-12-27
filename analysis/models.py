"""Run the pre-registered models M1 to M5 and the fixed robustness list.

python analysis/models.py      # writes data/results.json
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from analysis.hazard import bh, contrast, fit  # noqa: E402

BINS = [(0, 1), (2, 3), (4, 7), (8, 14), (15, 21), (22, 30), (31, 45), (46, 60)]
CLASSES = ["tube", "mechanical", "electrical", "external"]


def load():
    p = pd.read_parquet(ROOT / "data/panel.parquet")
    p = p[p.at_risk].copy()
    p["ym"] = p.date.dt.year * 100 + p.date.dt.month
    p["post_rsd"] = (p.since_rsd <= 30).astype(int)
    p["post_other"] = (p.since_other <= 30).astype(int)
    p["post_rsd_short"] = (p.since_rsd_short <= 30).astype(int)
    p["post_rsd_long"] = ((p.since_rsd_long <= 30) & (p.since_rsd_short > 30)).astype(int)
    p["n_forced"] = p[["n_tube", "n_mechanical", "n_electrical"]].sum(axis=1)
    p["old"] = (p.age >= 25).astype(int)
    p["sc"] = p.supercritical.astype(int)
    return p


def row(t, name):
    r = t.loc[name]
    return {k: round(float(r[k]), 5) for k in ("rr", "lo", "hi", "p", "se")}


def event_bins(p, prefix, since):
    names = []
    for a, b in BINS:
        c = f"{prefix}_{a}_{b}"
        p[c] = p[since].between(a, b).astype(int)
        names.append(c)
    return names


def curve(p, outcome):
    a, b = event_bins(p, "r", "since_rsd"), event_bins(p, "o", "since_other")
    t, info = fit(p, outcome, a + b)
    pick = lambda names: [{"from": x, "to": y, **row(t, n)} for (x, y), n in zip(BINS, names) if n in t.index]
    return {"rsd": pick(a), "other": pick(b), "events": info["events"]}


def m1(p):
    t, info = fit(p, "n_tube", ["post_rsd", "post_other"])
    r = row(t, "post_rsd")
    raw = p.groupby("post_rsd")[["n_tube", "online"]].sum()
    return {
        "primary": r,
        "post_other": row(t, "post_other"),
        "events": info["events"],
        "units": info["units"],
        "stations": info["clusters"],
        "unit_days": round(info["unit_days"]),
        "raw_rate_per_1000": {str(k): round(1000 * v.n_tube / v.online, 3) for k, v in raw.iterrows()},
        "events_in_window": int(p.loc[p.post_rsd == 1, "n_tube"].sum()),
        "min_detectable_rr": round(float(np.exp(2.802 * r["se"])), 3),
    }


def placebo(p, draws=60, seed=7):
    """Replace each unit's reserve-shutdown returns by the same number of random online days."""
    rng = np.random.default_rng(seed)
    q = p[["unit_id", "ym", "station", "date", "online", "n_tube", "post_other"]].copy()
    q["unit_id"] = q.unit_id.astype(str)
    n_real = (p.since_rsd == 0).groupby(p.unit_id.astype(str)).sum()
    q = q.sort_values(["unit_id", "date"]).reset_index(drop=True)
    day = (q.date - pd.Timestamp("2019-01-01")).dt.days.to_numpy()
    groups = [(k, g.to_numpy()) for k, g in q.groupby("unit_id").groups.items()]
    out = []
    for _ in range(draws):
        flag = np.zeros(len(q), int)
        for uid, ix in groups:
            k = min(int(n_real.get(uid, 0)), len(ix))
            if not k:
                continue
            fake = np.sort(day[rng.choice(ix, k, replace=False)])
            j = np.searchsorted(fake, day[ix], side="right") - 1
            gap = np.where(j >= 0, day[ix] - fake[np.maximum(j, 0)], 9999)
            flag[ix] = gap <= 30
        q["fake"] = flag
        t, _ = fit(q, "n_tube", ["fake", "post_other"])
        out.append(round(float(t.loc["fake", "rr"]), 4))
    return out


def m2(p):
    d = p.assign(low10=p.low_30d / 10, swing=p.swing_7d * 10)
    x = ["starts_30d", "low10", "swing", "other_starts_30d"]
    t, info = fit(d, "n_tube", x, collapse=False)
    diff, se, pv = contrast(t, info, {"starts_30d": 1, "low10": -1})
    res = {
        "terms": {k: row(t, k) for k in x},
        "events": info["events"],
        "start_minus_10_low_days": {"log_rr": round(diff, 4), "se": round(se, 4), "p": round(pv, 4)},
    }
    gap = np.minimum(d.since_rsd, d.since_other)
    d["gap"] = pd.cut(gap, [-1, 2, 7, 14, 30, 60, 120, 1e5], labels=False)
    g = pd.get_dummies(d.gap, prefix="g", dtype=int).iloc[:, 1:]
    t2, _ = fit(pd.concat([d, g], axis=1), "n_tube", ["low10", "starts_30d", "swing", *g.columns], collapse=False)
    res["gap_clock"] = {k: row(t2, k) for k in ("starts_30d", "low10", "swing")}
    return res


def split(p, by, label):
    """H4: effect inside each group, and the ratio of the two effects."""
    d = p.dropna(subset=[by]).copy()
    d["x1"], d["x0"] = d.post_rsd * d[by], d.post_rsd * (1 - d[by])
    d["o1"], d["o0"] = d.post_other * d[by], d.post_other * (1 - d[by])
    t, info = fit(d, "n_tube", ["x1", "x0", "o1", "o0", by] if by == "old" else ["x1", "x0", "o1", "o0"])
    e, se, pv = contrast(t, info, {"x1": 1, "x0": -1})
    return {
        "label": label,
        "yes": row(t, "x1"),
        "no": row(t, "x0"),
        "ratio": {
            "rr": round(float(np.exp(e)), 4),
            "lo": round(float(np.exp(e - 1.96 * se)), 4),
            "hi": round(float(np.exp(e + 1.96 * se)), 4),
            "p": round(pv, 4),
        },
    }


def m3(p):
    out = {}
    for c in CLASSES:
        t, info = fit(p, f"n_{c}", ["post_rsd", "post_other"])
        out[c] = {**row(t, "post_rsd"), "events": info["events"], "other": row(t, "post_other")}
    for c, q in zip(CLASSES, bh([out[c]["p"] for c in CLASSES])):
        out[c]["q"] = round(float(q), 5)
    return out


def m4(p):
    """2SLS on unit-days. Fixed effects are removed by alternating demeaning."""
    s = pd.read_csv(ROOT / "data/external/psp_daily.csv", parse_dates=["date"]).set_index("date").sort_index()
    s = s.reindex(pd.date_range(s.index.min(), s.index.max())).interpolate(limit=5)
    net = s.energy_met_total_mu - s.solar_gen_total_mu - s.wind_gen_total_mu
    z = pd.DataFrame(
        {"solar": s.solar_gen_total_mu.rolling(30).mean().shift(1), "net": net.rolling(30).mean().shift(1)}
    )
    full = pd.read_parquet(ROOT / "data/panel.parquet", columns=["unit_id", "days_known", "lf_30d"])
    merit = full[full.days_known < 365].groupby("unit_id", observed=True).lf_30d.mean()
    d = p[["unit_id", "ym", "station", "date", "n_tube", "online", "starts_30d", "low_30d"]].copy()
    d["merit"] = d.unit_id.map(merit).astype(float)
    d = d.join(z, on="date").dropna()
    d["z1"], d["z2"] = d.solar * d.merit / 100, d.net * d.merit / 1000
    d["low10"] = d.low_30d / 10
    d["y"] = 1000 * d.n_tube / d.online.clip(lower=0.25)
    cols = ["y", "starts_30d", "low10", "z1", "z2"]
    M = d[cols].to_numpy(float)
    M -= M.mean(0)
    fes = [pd.factorize(d[c])[0] for c in ("unit_id", "ym")]
    cnt = [np.bincount(f) for f in fes]
    for _ in range(25):
        for f, n in zip(fes, cnt):
            for j in range(M.shape[1]):
                M[:, j] -= (np.bincount(f, M[:, j]) / n)[f]
    g = pd.factorize(d.station)[0]
    G = g.max() + 1
    clus = lambda U: np.stack([np.bincount(g, U[:, j], G) for j in range(U.shape[1])], 1)
    y, Z = M[:, 0], M[:, 3:]
    out = {}
    for name, j in (("starts_30d", 1), ("low10", 2)):
        x = M[:, j]
        ZZ = np.linalg.inv(Z.T @ Z)
        pi = ZZ @ Z.T @ x
        S = clus(Z * (x - Z @ pi)[:, None])
        Vp = ZZ @ (S.T @ S) @ ZZ
        F = float(pi @ np.linalg.inv(Vp) @ pi / len(pi))
        xh = Z @ pi
        beta = float(xh @ y / (xh @ x))
        se = float(np.sqrt((clus((xh * (y - beta * x))[:, None]) ** 2).sum()) / abs(xh @ x))
        out[name] = {
            "first_stage_F": round(F, 2),
            "beta_per_1000_unit_days": round(beta, 3),
            "se": round(se, 3),
            "usable": F >= 10,
        }
    out["mean_rate_per_1000"] = round(float(1000 * d.n_tube.sum() / d.online.sum()), 3)
    return out


def m5(p):
    edges = [("1", 1, 1), ("2", 2, 2), ("3", 3, 3), ("4-5", 4, 5), ("6+", 6, 999)]
    d = p.copy()
    names = []
    for lab, a, b in edges:
        d[f"d{lab}"] = d.starts_90d.between(a, b).astype(int)
        names.append(f"d{lab}")
    t, _ = fit(d, "n_tube", names + ["post_other"])
    rows = [{"bin": "0", "rr": 1, "lo": 1, "hi": 1}] + [{"bin": n[1:], **row(t, n)} for n in names if n in t.index]
    for r in rows:
        a, b = next(((a, b) for lab, a, b in edges if lab == r["bin"]), (0, 0))
        q = d[d.starts_90d.between(a, b)]
        r.update(unit_days=int(q.online.sum()), events=int(q.n_tube.sum()))
    return rows


def robustness(p):
    out = []

    def add(label, d, y="n_tube", x="post_rsd"):
        t, info = fit(d, y, [x, "post_other"])
        out.append({"label": label, **row(t, x), "events": info["events"]})

    add("Main result", p)
    add("All forced outages", p, "n_forced")
    add("Without March to June 2020", p[~p.ym.between(202003, 202006)])
    add("Central-sector units", p[p.sector == "CENTRAL SECTOR"])
    add("Units of 500 MW and up", p[p.capacity_mw >= 490])
    t, info = fit(p, "n_tube", ["post_rsd_short", "post_rsd_long", "post_other"])
    out.append({"label": "Stops under 72 hours", **row(t, "post_rsd_short"), "events": info["events"]})
    out.append({"label": "Stops of 72 hours or more", **row(t, "post_rsd_long"), "events": info["events"]})
    d = p.assign(low10=p.low_30d_lag3 / 10, swing=p.swing_7d * 10)
    t, _ = fit(d, "n_tube", ["low10", "starts_30d", "swing", "other_starts_30d"], collapse=False)
    return {"m1": out, "low_load_lag3": row(t, "low10")}


def main():
    p = load()
    res = {"through": str(p.date.max().date()), "from": str(p.date.min().date())}
    steps = {
        "m1": m1,
        "curve_tube": lambda d: curve(d, "n_tube"),
        "curve_external": lambda d: curve(d, "n_external"),
        "m2": m2,
        "h4_age": lambda d: split(d, "old", "25 years or older"),
        "h4_supercritical": lambda d: split(d, "sc", "supercritical"),
        "m3": m3,
        "m4": m4,
        "m5": m5,
        "robustness": robustness,
        "placebo": placebo,
    }
    for k, f in steps.items():
        res[k] = f(p)
        print(k, json.dumps(res[k])[:1500], flush=True)
    (ROOT / "data/results.json").write_text(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
