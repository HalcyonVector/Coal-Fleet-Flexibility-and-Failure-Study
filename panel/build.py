"""Build the outage spells and the unit-day panel from the parsed rows.

Outputs: data/spells.parquet, data/panel.parquet.
"""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from panel.reasons import load_map  # noqa: E402
from panel.unit_master import MIN_MW, ROOT, load_units  # noqa: E402
from panel.unit_master import build as build_master

ONE_DAY = pd.Timedelta("1D")
FORCED = ["tube", "mechanical", "electrical", "external"]


def make_spells(rows: pd.DataFrame, classes: dict) -> pd.DataFrame:
    """One row per outage. rows: unit_id, date, code, outage_start, expected_or_sync, reason."""
    o = rows[rows.outage_start.notna() & rows.code.ne("")].sort_values(["unit_id", "outage_start", "date"])
    o = o[o.outage_start < o.date + ONE_DAY]  # a start after its own report day is a typing error
    o = o.assign(
        cls=o.reason.map(classes).fillna("unknown"),
        sync=o.expected_or_sync.where(
            o.code.eq("*") & (o.expected_or_sync >= o.outage_start) & (o.expected_or_sync < o.date + ONE_DAY)
        ),
        synced=o.code.eq("*"),
    )
    s = (
        o.groupby(["unit_id", "outage_start"])
        .agg(
            first_seen=("date", "min"),
            last_seen=("date", "max"),
            reason=("reason", "last"),
            cls=("cls", "last"),
            n_cls=("cls", "nunique"),
            sync=("sync", "last"),
            synced=("synced", "last"),
        )
        .reset_index()
    )
    s = s.rename(columns={"outage_start": "start"})
    # Next report on which this unit is listed but the spell is not: the outage is over.
    listed = {k: np.sort(v.unique()) for k, v in rows.groupby("unit_id")["date"]}
    ends = []
    for r in s.itertuples():
        if pd.notna(r.sync):
            ends.append(r.sync)
            continue
        if r.synced:  # synchronised that day, time not printed
            ends.append(max(r.last_seen + pd.Timedelta("12h"), r.start))
            continue
        later = listed[r.unit_id]
        k = np.searchsorted(later, np.datetime64(r.last_seen), side="right")
        ends.append(pd.Timestamp(later[k]) if k < len(later) else pd.NaT)
    s["end"] = ends
    nxt = s.groupby("unit_id")["start"].shift(-1)
    s["end"] = s["end"].where(~(nxt < s["end"].fillna(pd.Timestamp.max)), nxt)
    s["hours"] = (s.end - s.start).dt.total_seconds() / 3600
    return s


def _roll(x, n):
    """Sum over the previous n days, excluding today."""
    c = np.concatenate([[0], np.cumsum(x)])
    i = np.arange(len(x))
    return c[i] - c[np.maximum(i - n, 0)]


def _since(event):
    """Days since the last True, counting today as 0; 9999 if never."""
    i = np.arange(len(event))
    last = np.maximum.accumulate(np.where(event, i, -(10**6)))
    return np.minimum(i - last, 9999)


def unit_panel(uid, g, sp, cap):
    d0, d1 = g.date.min(), g.date.max()
    days = pd.date_range(d0, d1)
    n = len(days)
    ix = ((g.date - d0).dt.days).to_numpy()
    mu = np.full(n, np.nan)
    mu[ix] = g.actual_mu.to_numpy()
    caps = pd.Series(np.nan, index=range(n))
    caps[ix] = g.capacity_mw.where(g.capacity_mw > 0).to_numpy()
    caps = caps.ffill().bfill().fillna(cap).to_numpy()
    stock = np.full(n, np.nan)
    stock[ix] = g.stock_days.to_numpy()
    out = np.zeros(n)
    ev = {c: np.zeros(n, np.int16) for c in FORCED + ["economic", "planned"]}
    back = {
        "rsd": np.zeros(n, bool),
        "rsd_short": np.zeros(n, bool),
        "rsd_long": np.zeros(n, bool),
        "other": np.zeros(n, bool),
        "overhaul": np.zeros(n, bool),
    }
    for r in sp.itertuples():
        a = (r.start - d0) / ONE_DAY
        b = (r.end - d0) / ONE_DAY if pd.notna(r.end) else n
        lo, hi = max(a, 0), min(b, n)
        if hi > lo:
            k = np.arange(int(lo), min(int(np.ceil(hi)), n))
            out[k] += np.minimum(hi, k + 1) - np.maximum(lo, k)
        if 0 <= a < n and r.cls in ev:
            ev[r.cls][int(a)] += 1
        if pd.notna(r.end) and 0 <= b < n:
            j = int(b)
            if r.cls == "economic" and r.n_cls == 1:
                back["rsd"][j] = True
                back["rsd_short" if r.hours < 72 else "rsd_long"][j] = True
            else:
                back["other"][j] = True
            if r.cls == "planned" and r.hours >= 7 * 24:
                back["overhaul"][j] = True
    out = np.clip(out, 0, 1)
    lf = mu / (caps * 0.024)
    full = (out == 0) & (mu > 0)
    low, deep = full & (lf < 0.55), full & (lf < 0.45)
    lfo = np.where(full, np.clip(lf, 0, 1.2), np.nan)
    ran = np.nan_to_num(mu) > 0
    started = np.maximum.accumulate(ran)
    k0 = int(np.argmax(started)) if started.any() else n
    any_event = sum(ev[c] for c in FORCED) > 0
    online = 1 - out
    risk = started & ~np.isnan(mu) & (online > 0) & (ran | any_event) & (np.arange(n) >= k0 + 30)
    s7 = pd.Series(lfo).rolling(7, min_periods=4)
    p = pd.DataFrame(
        {
            "unit_id": uid,
            "date": days,
            "capacity_mw": caps,
            "mu": mu,
            "lf": lf,
            "online": online.round(4),
            "at_risk": risk,
            "low": low,
            "deep": deep,
            "stock_days": stock,
            **{f"n_{c}": v for c, v in ev.items()},
            "since_rsd": _since(back["rsd"]),
            "since_rsd_short": _since(back["rsd_short"]),
            "since_rsd_long": _since(back["rsd_long"]),
            "since_other": _since(back["other"]),
            "since_overhaul": _since(back["overhaul"]),
            "starts_30d": _roll(back["rsd"], 30),
            "starts_90d": _roll(back["rsd"], 90),
            "other_starts_30d": _roll(back["other"], 30),
            "low_30d": _roll(low, 30),
            "low_30d_lag3": _roll(low, 30) - _roll(low, 3),
            "deep_30d": _roll(deep, 30),
            "swing_7d": s7.std().shift(1).to_numpy(),
            "lf_30d": pd.Series(lfo).rolling(30, min_periods=5).mean().shift(1).to_numpy(),
            "tube_365d": _roll(ev["tube"], 365),
            "forced_90d": _roll(sum(ev[c] for c in FORCED[:3]), 90),
            "days_known": np.arange(n),
        }
    )
    return p


def main():
    units = load_units()
    master = build_master(units)
    classes = load_map(units.reason.unique())
    m = pd.read_csv(ROOT / "panel/station_map.csv").drop_duplicates("dgr_name").set_index("dgr_name").station
    t = units[(units.fuel == "THERMAL") & units.station.isin(m.index)].copy()
    t["station"] = t.station.map(m)
    t = t.merge(
        master[["station", "unit", "unit_id", "fuel", "capacity_mw"]].rename(
            columns={"fuel": "fuel1", "capacity_mw": "unit_mw"}
        ),
        on=["station", "unit"],
    )
    # Units still under construction have no register entry; they are coal but never at risk.
    t = t[t.fuel1.fillna("COAL").eq("COAL") & (t.unit_mw >= MIN_MW)]
    # A renamed station can be printed under both names on the changeover day.
    t = t.sort_values(["unit_id", "date", "actual_mu"])
    spells = make_spells(t, classes)
    day = t.drop_duplicates(["unit_id", "date"], keep="last")
    sp = {k: v for k, v in spells.groupby("unit_id")}
    empty = spells.iloc[:0]
    parts = [unit_panel(uid, g, sp.get(uid, empty), g.unit_mw.iloc[0]) for uid, g in day.groupby("unit_id")]
    p = pd.concat(parts, ignore_index=True)
    info = master.set_index("unit_id")
    p["age"] = ((p.date - p.unit_id.map(info.commissioned)).dt.days / 365.25).round(2)
    p["supercritical"] = p.unit_id.map(info.supercritical)
    for c in ("station", "sector", "state", "region"):
        p[c] = p.unit_id.map(info[c]).astype("category")
    p["unit_id"] = p.unit_id.astype("category")
    p.to_parquet(ROOT / "data/panel.parquet", index=False)
    spells.to_parquet(ROOT / "data/spells.parquet", index=False)
    master.to_csv(ROOT / "data/unit_master.csv", index=False)
    r = p[p.at_risk]
    print(f"{p.unit_id.nunique()} coal units, {len(p):,} unit-days, {len(r):,} at risk, {len(spells):,} spells")
    print(spells.cls.value_counts().to_string())
    print("events at risk:", r[[c for c in p if c.startswith("n_")]].sum().to_dict())
    print("unmapped outage rows:", int((t.outage_start.notna() & t.reason.eq("")).sum()))


if __name__ == "__main__":
    main()
