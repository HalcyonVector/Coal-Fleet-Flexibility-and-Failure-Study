"""Parse CEA Sub-report 2 (unit-wise generation) into one row per listed unit.

Columns are located by header text, because CEA has inserted blank columns over the
years. State, sector, fuel type and station come from the header rows above each unit.
"""

import gzip
import io
import re
from pathlib import Path

import pandas as pd
import xlrd

PARSER_VERSION = "1.3"
REGIONS = {"NORTHERN", "WESTERN", "SOUTHERN", "EASTERN", "NORTH EASTERN"}
# Stations still being built are listed with no capacity, which makes them look like a state heading.
NOT_A_STATE = re.compile(r"\b(\w*TPP|\w*TPS|HPS|PSP|PFBR|PROJECT)\b")
TOLERANCE = 0.005  # station total vs unit sum
CODES = {"P": "P", "S": "S", "L": "L", "*": "*"}


def _text(v):
    return re.sub(r"\s+", " ", str(v)).strip() if v not in (None, "") else ""


def _num(v):
    try:
        return float(str(v).replace(",", ""))
    except ValueError:
        return None


def _columns(sheet):
    want = {
        "label": r"^POWER STATION",
        "cap": r"^MONITORED",
        "prog": r"^TODAY'S PROG",
        "actual": r"^TODAY'S ACTUAL",
        "stock": r"^COAL STOCK",
        "cap_out": r"^CAP\. UNDER",
        "start": r"^OUTAGE DATE",
        "expected": r"^EXPECTED DATE",
        "reason": r"^REMARKS",
    }
    cols, last = {}, 0
    for i in range(min(12, sheet.nrows)):
        for j in range(sheet.ncols):
            t = _text(sheet.cell_value(i, j)).upper()
            for key, pat in want.items():
                if key not in cols and re.match(pat, t):
                    cols[key], last = j, max(last, i)
    missing = set(want) - set(cols)
    if missing:
        raise ValueError(f"header not found: {sorted(missing)}")
    return cols, last


def _when(cell, book):
    if cell.ctype == xlrd.XL_CELL_DATE:
        try:
            return pd.Timestamp(xlrd.xldate_as_datetime(cell.value, book.datemode)).round("min")
        except (ValueError, OverflowError):
            return pd.NaT
    t = _text(cell.value)
    return pd.to_datetime(t, dayfirst=True, errors="coerce") if t else pd.NaT


def parse_bytes(body: bytes, day):
    """Return (units, stations). stations carries the published totals for checking."""
    book = xlrd.open_workbook(file_contents=body)
    sheet = book.sheet_by_index(0)
    c, last = _columns(sheet)
    ctx = dict(region=None, state=None, sector=None, fuel=None, station=None)
    units, stations = [], []
    for i in range(last + 1, sheet.nrows):
        up = _text(sheet.cell_value(i, c["label"])).upper()
        left = [_text(sheet.cell_value(i, j)) for j in range(c["label"] + 1, c["cap"])]
        cap = _num(sheet.cell_value(i, c["cap"]))
        if not up:
            # A few 2019 files drop the "SECTOR:" / "TYPE:" / "TOTAL" labels but keep the values.
            value = next((v for v in left if v), "")
            if not value:
                continue
            up = "SECTOR:" if value.endswith("SECTOR") else "TYPE:"
        if up == "UNIT":
            number = next((n for n in (_num(v) for v in left) if n is not None), None)
            code = next((CODES[v] for v in left if v in CODES), "")
            units.append(
                {
                    "date": day,
                    **ctx,
                    "unit": int(number) if number is not None else None,
                    "code": code,
                    "capacity_mw": cap,
                    "prog_mu": _num(sheet.cell_value(i, c["prog"])),
                    "actual_mu": _num(sheet.cell_value(i, c["actual"])),
                    "cap_out_mw": _num(sheet.cell_value(i, c["cap_out"])),
                    "outage_start": _when(sheet.cell(i, c["start"]), book),
                    "expected_or_sync": _when(sheet.cell(i, c["expected"]), book),
                    "reason": _text(sheet.cell_value(i, c["reason"])).upper(),
                    "stock_days": stations[-1]["stock_days"] if stations else None,
                }
            )
        elif up.startswith("SECTOR"):
            ctx["sector"] = next((v for v in left if v), None)
        elif up.startswith("TYPE"):
            ctx["fuel"] = next((v for v in left if v), None)
        elif "TOTAL" in up:
            continue
        elif cap is None:
            if up in REGIONS:
                ctx["region"] = up
            elif re.fullmatch(r"[A-Z .&()\-]+", up) and len(up) < 45 and not NOT_A_STATE.search(up):
                ctx["state"] = up.strip(". ")
        else:
            ctx["station"] = up
            stations.append(
                {
                    "date": day,
                    **ctx,
                    "capacity_mw": cap,
                    "actual_mu": _num(sheet.cell_value(i, c["actual"])),
                    "stock_days": _num(sheet.cell_value(i, c["stock"])),
                }
            )
    return _merge_repeats(pd.DataFrame(units)), pd.DataFrame(stations)


def _merge_repeats(u: pd.DataFrame) -> pd.DataFrame:
    """The portal sometimes prints a unit twice: an exact repeat, or a long reason split
    over two rows ("GENERATOR PROTECTION RELAY" then "OPERATION PROBLEM"). Rejoin them."""
    if u.empty:
        return u
    u = u.drop_duplicates()
    key = [c for c in u.columns if c != "reason"]
    if not u.duplicated(key).any():
        return u
    return u.groupby(key, dropna=False, sort=False)["reason"].agg(" ".join).reset_index()[list(u.columns)]


def parse_file(path):
    path = Path(path)
    day = pd.Timestamp(re.search(r"(\d{4}-\d{2}-\d{2})", path.name)[1])
    return parse_bytes(gzip.decompress(path.read_bytes()), day)


def check(units: pd.DataFrame, stations: pd.DataFrame) -> dict:
    """Station generation must equal the sum of its units within 0.5% (or rounding)."""
    key = ["state", "sector", "fuel", "station"]
    s = units.groupby(key, dropna=False)["actual_mu"].sum().rename("unit_sum")
    j = stations.merge(s, left_on=key, right_index=True)
    gap = (j["actual_mu"] - j["unit_sum"]).abs()
    bad = j[(gap > 0.021) & (gap > TOLERANCE * j["actual_mu"].abs())]
    return {
        "n_units": len(units),
        "n_stations": len(j),
        "n_bad_stations": len(bad),
        "bad_stations": "; ".join(bad["station"].head(5)),
    }
