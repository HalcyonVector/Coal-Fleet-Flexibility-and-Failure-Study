"""Build data/unit_master.csv: one row per unit with commissioning date and fuel.

Joins CEA's daily-report names to CEA's CO2 baseline database through the reviewed
crosswalk panel/station_map.csv. Version 22 (2025) is used first; version 15 (2019)
fills in units that have since retired.
"""

import glob
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
REGISTER = ROOT / "data/external/co2_register.csv"
MIN_MW = 195  # keeps the 195 MW Kota and Muzaffarpur sets, nominally 200 MW class


def register(path):
    d = pd.read_excel(path, sheet_name="Data").iloc[:, :11]
    d.columns = ["sno", "name", "unit", "comm", "cap", "state", "sector", "system", "type", "fuel1", "fuel2"]
    d["name"] = d["name"].astype(str).str.strip()
    d["unit"] = pd.to_numeric(d["unit"], errors="coerce")
    d["comm"] = pd.to_datetime(d["comm"], errors="coerce")
    d["cap"] = pd.to_numeric(d["cap"], errors="coerce")
    d = d[(d.unit > 0) & d.comm.notna() & d.fuel1.isin(["COAL", "LIGN", "OIL", "GAS"])]
    return d[["name", "unit", "comm", "cap", "system", "fuel1"]]


def cdb():
    """The register is kept as a small CSV; delete it to rebuild from the workbooks in data/ref/."""
    if REGISTER.exists():
        return pd.read_csv(REGISTER, parse_dates=["comm"])
    new = register(glob.glob(str(ROOT / "data/ref/a/co2v22.xlsx"))[0])
    old = register(glob.glob(str(ROOT / "data/ref/v15/*.xlsm"))[0])
    d = pd.concat([new, old]).drop_duplicates(["name", "unit"], keep="first")
    d.to_csv(REGISTER, index=False)
    return d


def build(units: pd.DataFrame) -> pd.DataFrame:
    m = pd.read_csv(ROOT / "panel/station_map.csv")
    m["cdb_name"] = m["cdb_name"].astype(str).str.strip()
    t = units[(units.fuel == "THERMAL") & (units.capacity_mw >= MIN_MW)]
    u = (
        t.groupby(["station", "unit"])
        .agg(
            cap=("capacity_mw", "max"),
            first=("date", "min"),
            last=("date", "max"),
            state=("state", "last"),
            sector=("sector", "last"),
            region=("region", "last"),
        )
        .reset_index()
    )
    unknown = sorted(set(u.station) - set(m.dgr_name))
    if unknown:
        raise SystemExit(f"stations missing from station_map.csv: {unknown}")
    j = u.merge(m, left_on="station", right_on="dgr_name", suffixes=("_dgr", ""))
    j = j[(j.unit >= j.unit_from) & (j.unit <= j.unit_to)]
    j["cdb_unit"] = j.unit + j.cdb_minus_dgr
    j = j.merge(cdb(), left_on=["cdb_name", "cdb_unit"], right_on=["name", "unit"], how="left", suffixes=("", "_c"))
    j["cap_mismatch"] = (j.cap - j.cap_c).abs() > 0.1 * j.cap
    j = j.sort_values("last")
    j["state"] = j.state.str.strip(". ")
    out = (
        j.groupby(["station", "unit"])
        .agg(
            capacity_mw=("cap", "last"),
            commissioned=("comm", "first"),
            fuel=("fuel1", "first"),
            owner=("system", "last"),
            state=("state", "last"),
            region=("region", "last"),
            sector=("sector", "last"),
            first_listed=("first", "min"),
            last_listed=("last", "max"),
            cap_mismatch=("cap_mismatch", "max"),
        )
        .reset_index()
    )
    # All Indian 660, 685, 700 and 800 MW sets are supercritical; 600 MW and below are subcritical.
    out["supercritical"] = out.capacity_mw >= 660
    out["unit_id"] = (
        out.station.str.lower().str.replace(r"[^a-z0-9]+", "-", regex=True).str.strip("-") + "-" + out.unit.astype(str)
    )
    return out


def load_units():
    return pd.concat(
        [pd.read_parquet(f) for f in sorted(glob.glob(str(ROOT / "data/units_*.parquet")))], ignore_index=True
    )


if __name__ == "__main__":
    o = build(load_units())
    o.to_csv(ROOT / "data/unit_master.csv", index=False)
    print(len(o), "units;", o.fuel.value_counts(dropna=False).to_dict())
    print(o[o.commissioned.isna() | o.cap_mismatch].to_string())
