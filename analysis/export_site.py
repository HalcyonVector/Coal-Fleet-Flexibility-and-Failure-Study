"""Write everything the website reads into web/public/data/. The site computes nothing itself."""

import base64
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
OUT = ROOT / "web/public/data"
CLASSES = ["tube", "mechanical", "electrical", "external", "economic", "planned", "admin"]
# Byte codes in the wall and unit strips. 0-120 is load factor in percent.
NOT_RUN, MISSING = 255, 254
OFF = {
    "economic": 200,
    "planned": 201,
    "tube": 202,
    "mechanical": 203,
    "electrical": 204,
    "external": 205,
    "admin": 206,
    "unknown": 203,
}


def b64(a):
    return base64.b64encode(np.asarray(a, np.uint8).tobytes()).decode()


def dump(name, obj):
    f = OUT / name
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def strips(p, spells, first, last):
    """Daily byte code for each unit: load factor if it generated, else why it was off."""
    n = (last - first).days + 1
    out = {}
    sp = {k: v for k, v in spells.groupby("unit_id")}
    for uid, g in p.groupby("unit_id", observed=True):
        a = np.full(n, NOT_RUN, np.uint8)
        i = (g.date - first).dt.days.to_numpy()
        lf = g.lf.to_numpy()
        ran = np.nan_to_num(g.mu.to_numpy()) > 0
        started = np.maximum.accumulate(ran)
        code = np.where(np.isnan(g.mu.to_numpy()), MISSING, OFF["unknown"]).astype(np.uint8)
        code[ran] = np.clip(np.round(100 * lf[ran]), 1, 120)
        why = np.full(n, 0, np.uint8)
        for r in sp.get(uid, spells.iloc[:0]).itertuples():
            lo = max((r.start.normalize() - first).days, 0)
            hi = min((r.end.normalize() - first).days if pd.notna(r.end) else n - 1, n - 1)
            why[lo : hi + 1] = OFF[r.cls]
        off = (code == OFF["unknown"]) & (why[i] > 0)
        code[off] = why[i][off]
        code[~started] = NOT_RUN
        a[i] = code
        out[str(uid)] = a
    return out


def weekly(a):
    """Weekly wall cell: mean load over days generating if at least 4 did, else the commonest reason off."""
    w = len(a) // 7
    d = a[len(a) - 7 * w :].reshape(w, 7)
    ran = d <= 120
    k = ran.sum(1)
    mean = np.where(k > 0, (d * ran).sum(1) / np.maximum(k, 1), 0)
    out = np.zeros(w, np.uint8)
    for i in range(w):
        if k[i] >= 4:
            out[i] = round(mean[i])
            continue
        o = d[i][(d[i] >= 200) & (d[i] < MISSING)]
        if len(o):
            v, c = np.unique(o, return_counts=True)
            out[i] = v[c.argmax()]
        else:
            out[i] = round(mean[i]) if k[i] else d[i].min()
    return out


def main():
    p = pd.read_parquet(ROOT / "data/panel.parquet")
    spells = pd.read_parquet(ROOT / "data/spells.parquet")
    master = pd.read_csv(ROOT / "data/unit_master.csv", parse_dates=["commissioned"]).set_index("unit_id")
    res = json.loads((ROOT / "data/results.json").read_text())
    ev = json.loads((ROOT / "data/risk_eval.json").read_text())
    risk = json.loads((ROOT / "data/risk_scores.json").read_text())
    first, last = p.date.min(), p.date.max()
    ran = p[p.mu > 0].groupby("unit_id", observed=True).date.agg(["min", "max"])
    ids = [str(u) for u in ran.index]
    s = strips(p[p.unit_id.isin(ids)], spells, first, last)
    wk = {u: weekly(a) for u, a in s.items()}
    nw = len(next(iter(wk.values())))
    w0 = last - pd.Timedelta(days=7 * nw - 1)
    risk_days = p[p.at_risk].groupby("unit_id", observed=True).agg(online=("online", "sum"), leaks=("n_tube", "sum"))
    today = p[p.date == last].set_index("unit_id")
    latest = spells.sort_values("start").drop_duplicates("unit_id", keep="last").set_index("unit_id")
    end_of_day = last + pd.Timedelta(days=1)

    def off_now(uid):
        r = latest.loc[uid] if uid in latest.index else None
        return r if r is not None and pd.isna(r.end) and r.last_seen == last else None

    units, out_now = [], []
    ids.sort(key=lambda u: -float(np.mean(wk[u][wk[u] <= 120])) if (wk[u] <= 120).any() else 0)
    for u in ids:
        m = master.loc[u]
        r = off_now(u)
        k = risk_days.loc[u] if u in risk_days.index else None
        load = wk[u][wk[u] <= 120]
        units.append(
            {
                "id": u,
                "s": m.station,
                "u": int(m.unit),
                "mw": round(float(m.capacity_mw)),
                "y": None if pd.isna(m.commissioned) else int(m.commissioned.year),
                "st": m.state.title(),
                "rg": m.region.title(),
                "sec": m.sector.split()[0].title().replace("Pvt", "Private"),
                "sc": int(m.supercritical),
                "lf": round(float(load.mean())) if len(load) else None,
                "lk": int(k.leaks) if k is not None else 0,
                "on": round(float(k.online)) if k is not None else 0,
                "now": None if r is None else r.cls,
                "gone": int(ran.loc[u, "max"] < last - pd.Timedelta("400D")),
                "risk": risk["units"].get(u, {}).get("risk"),
            }
        )
        if r is not None and r.cls != "admin":
            out_now.append(
                {
                    "id": u,
                    "cls": r.cls,
                    "reason": r.reason,
                    "start": r.start.isoformat(timespec="minutes"),
                    "days": round((end_of_day - r.start).total_seconds() / 86400, 1),
                }
            )
        sp = spells[(spells.unit_id == u) & (spells.cls != "admin")]
        dump(
            f"units/{u}.json",
            {
                "id": u,
                "from": str(first.date()),
                "strip": b64(s[u]),
                "commissioned": None if pd.isna(m.commissioned) else str(m.commissioned.date()),
                "spells": [
                    [
                        x.start.isoformat(timespec="minutes"),
                        x.end.isoformat(timespec="minutes") if pd.notna(x.end) else None,
                        x.cls,
                        x.reason,
                    ]
                    for x in sp.itertuples()
                    if pd.isna(x.end) or x.end >= first
                ],
                "risk": risk["units"].get(u),
            },
        )
    index = {u: i for i, u in enumerate(ids)}
    lk = spells[(spells.cls == "tube") & spells.unit_id.isin(ids) & (spells.start >= w0)]
    wall = b"".join(wk[u].tobytes() for u in ids)
    (OUT / "wall.bin").write_bytes(wall)

    # Capacity out at the end of each day, last 90 days and every month since 2019.
    cap = master.capacity_mw
    live = spells[spells.unit_id.isin(ids) & spells.cls.isin(CLASSES[:-1])]

    def out_at(day):
        t = day + pd.Timedelta(hours=23, minutes=59)
        a = live[(live.start <= t) & (live.end.isna() & (live.last_seen >= min(day, last)) | (live.end > t))]
        g = (a.unit_id.map(cap) / 1000).groupby(a.cls).sum()
        return [round(float(g.get(c, 0)), 2) for c in CLASSES[:-1]]

    trend = [{"d": str(d.date()), "gw": out_at(d)} for d in pd.date_range(last - pd.Timedelta(days=89), last)]
    r = p[p.at_risk].copy()
    r["yr"] = r.date.dt.year
    study = r[r.date <= res["through"]]  # the yearly comparison stays with the study period
    psp = pd.read_csv(ROOT / "data/external/psp_daily.csv", parse_dates=["date"])
    solar = psp.groupby(psp.date.dt.year).solar_gen_total_mu.mean()
    yearly = [
        {
            "y": int(y),
            "on": round(float(g.online.sum())),
            **{c: round(1000 * float(g[f"n_{c}"].sum() / g.online.sum()), 2) for c in CLASSES[:5]},
            "low": round(100 * float(g.low.sum() / (g.online == 1).sum()), 1),
            "starts": int((g.since_rsd == 0).sum()),
            "solar": round(float(solar.get(y, np.nan)), 0),
        }
        for y, g in study.groupby("yr")
    ]
    tube = spells[(spells.cls == "tube") & spells.start.between(first, end_of_day)]
    kinds = {"Water wall": "WATER", "Economiser": "ECONOM", "Reheater": "REHEAT", "Superheater": "SUPER"}
    part = {k: int(tube.reason.str.contains(v).sum()) for k, v in kinds.items()}
    cov = pd.read_csv(ROOT / "data/coverage.csv")
    cov = cov[cov.report == 2].drop_duplicates("date", keep="last")
    cov["yr"] = cov.date.str[:4]
    parse = pd.read_csv(ROOT / "data/parse_status.csv")
    forced = spells[spells.cls.isin(CLASSES[:4]) & spells.start.between(first, end_of_day)]
    dump(
        "site.json",
        {
            "from": str(first.date()),
            "to": str(last.date()),
            "week0": str(w0.date()),
            "weeks": nw,
            "units": units,
            "leaks": [[index[x.unit_id], (x.start - w0).days // 7] for x in lk.itertuples()],
            "today": {
                "out": sorted(out_now, key=lambda o: o["days"]),
                "fleet_gw": round(float(cap.reindex([u for u in ids if u in today.index]).sum()) / 1000, 1),
                "units": int(sum(u in today.index for u in ids)),
                "trend": trend,
            },
            "yearly": yearly,
            "tube_part": part,
            "tube_hours": round(float(tube.hours.median()), 1),
            "counts": {
                "spells": len(spells),
                "forced": len(forced),
                "tube": len(tube),
                "rsd": int((spells.cls.eq("economic") & spells.start.between(first, end_of_day)).sum()),
                "unit_days": int(len(p[p.unit_id.isin(ids)])),
                "at_risk_days": int(r.online.sum()),
            },
            "coverage": {
                "days": int((last - first).days + 1),
                "ok": int((cov.status.astype(str) == "200").sum()),
                "by_year": {y: [int((g.status.astype(str) == "200").sum()), len(g)] for y, g in cov.groupby("yr")},
                "parsed": int((parse.status != "failed").sum()),
                "failed": int((parse.status == "failed").sum()),
                "checks": int((parse.status == "check").sum()),
            },
            "results": res,
            "explore": json.loads((ROOT / "data/explore.json").read_text()),
            "risk": {k: v for k, v in ev.items()},
            "typical_risk": risk["typical"],
        },
    )
    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"{len(ids)} units, {nw} weeks, {len(lk)} leaks, {size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
