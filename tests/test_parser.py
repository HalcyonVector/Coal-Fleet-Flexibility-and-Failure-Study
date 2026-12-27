"""The XLS parser against rows read independently from CEA's PDFs (see make_golden.py)."""

from pathlib import Path

import pandas as pd
import pytest

from parser.dgr2 import check, parse_file

GOLD = Path(__file__).resolve().parent / "golden"
FILES = sorted(GOLD.glob("*.xls.gz"))
PDF = pd.read_csv(GOLD / "from_pdf.csv", keep_default_na=False)


def key(rows):
    """Distinct rows; some are printed twice. Rows with no capacity (idle hydro sets) carry no data."""
    return {(int(u), c, round(float(cap), 2), round(float(mu), 2), s) for u, c, cap, mu, s in rows if pd.notna(cap)}


def same(a, b):
    """Equal, allowing the outage time one minute: the PDF cuts seconds off, we round them."""
    if a[:4] != b[:4] or not (a[4] and b[4]):
        return a == b
    return abs(pd.to_datetime(a[4], dayfirst=True) - pd.to_datetime(b[4], dayfirst=True)) <= pd.Timedelta("1min")


def test_there_are_enough_golden_files():
    assert len(FILES) >= 30


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name[5:15])
def test_units_match_the_pdf(path):
    units, stations = parse_file(path)
    want = PDF[PDF.date == path.name[5:15]]
    start = units.outage_start.dt.strftime("%d/%m/%Y %H:%M").fillna("")
    got = key(zip(units.unit, units.code, units.capacity_mw, units.actual_mu, start))
    pdf = key(want[["unit", "code", "capacity_mw", "actual_mu", "outage_start"]].itertuples(index=False))
    assert len(want) > 300
    missing = [r for r in pdf - got if not any(same(r, q) for q in got)]
    extra = [r for r in got - pdf if not any(same(r, q) for q in pdf)]
    assert not missing and not extra, f"in PDF only: {sorted(missing)[:5]}; in XLS only: {sorted(extra)[:5]}"
    assert check(units, stations)["n_bad_stations"] == 0
