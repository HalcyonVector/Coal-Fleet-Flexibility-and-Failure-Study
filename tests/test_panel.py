import numpy as np
import pandas as pd
import pytest

from panel.build import make_spells, unit_panel
from panel.reasons import classify

T = pd.Timestamp


def rows(*days):
    """(date, code, start, expected or sync, reason, generation)"""
    return pd.DataFrame(
        [
            {
                "unit_id": "x-1",
                "date": T(d),
                "code": c,
                "outage_start": T(s) if s else pd.NaT,
                "expected_or_sync": T(e) if e else pd.NaT,
                "reason": r,
                "actual_mu": g,
                "capacity_mw": 500.0,
                "stock_days": 10.0,
            }
            for d, c, s, e, r, g in days
        ]
    )


CLASSES = {"WATER WALL TUBE LEAKAGE": "tube", "RESERVE SHUTDOWN": "economic"}


def test_spell_ends_at_the_printed_sync_time():
    r = rows(
        ("2024-01-01", "", None, None, "", 10),
        ("2024-01-02", "L", "2024-01-02 06:00", None, "WATER WALL TUBE LEAKAGE", 2),
        ("2024-01-03", "L", "2024-01-02 06:00", None, "WATER WALL TUBE LEAKAGE", 0),
        ("2024-01-04", "*", "2024-01-02 06:00", "2024-01-04 18:00", "WATER WALL TUBE LEAKAGE", 1),
        ("2024-01-05", "", None, None, "", 9),
    )
    s = make_spells(r, CLASSES)
    assert len(s) == 1
    assert (s.cls[0], s.end[0], s.hours[0]) == ("tube", T("2024-01-04 18:00"), 60)


def test_spell_without_sync_ends_at_the_next_report_that_omits_it():
    r = rows(
        ("2024-01-02", "L", "2024-01-02 06:00", None, "WATER WALL TUBE LEAKAGE", 2),
        ("2024-01-04", "", None, None, "", 9),
    )
    assert make_spells(r, CLASSES).end[0] == T("2024-01-04")


def test_open_spell_stays_open():
    r = rows(("2024-01-02", "L", "2024-01-02 06:00", None, "WATER WALL TUBE LEAKAGE", 2))
    assert pd.isna(make_spells(r, CLASSES).end[0])


def test_overlapping_spells_are_cut_at_the_next_start():
    r = rows(
        ("2024-01-02", "S", "2024-01-01", None, "RESERVE SHUTDOWN", 0),
        ("2024-01-05", "L", "2024-01-03", None, "WATER WALL TUBE LEAKAGE", 0),
        ("2024-01-06", "", None, None, "", 9),
    )
    s = make_spells(r, CLASSES)
    assert list(s.end) == [T("2024-01-03"), T("2024-01-06")]


def make(start_rsd=40, end_rsd=43, leak=60, n=80):
    days = pd.date_range("2024-01-01", periods=n)
    out = [("{}".format(d.date()), "", None, None, "", 9.0) for d in days]
    g = rows(*out)
    for a, b in ((start_rsd, end_rsd), (leak, leak + 2)):
        g.loc[a + 1 : b - 1, "actual_mu"] = 0.0
    sp = pd.DataFrame(
        {
            "start": [days[start_rsd], days[leak]],
            "end": [days[end_rsd], days[leak + 2]],
            "cls": ["economic", "tube"],
            "n_cls": [1, 1],
            "hours": [72.0, 48.0],
        }
    )
    return unit_panel("x-1", g, sp, 500.0)


def test_exposure_counts_only_days_that_have_already_happened():
    p = make()
    assert p.starts_30d[43] == 0 and p.starts_30d[44] == 1 and p.starts_30d[73] == 1 and p.starts_30d[74] == 0
    assert p.since_rsd[43] == 0 and p.since_rsd[60] == 17
    assert p.n_tube.sum() == 1 and p.n_tube[60] == 1


def test_days_offline_and_the_first_month_are_not_at_risk():
    p = make()
    assert not p.at_risk[:30].any() and p.at_risk[30]
    assert not p.at_risk[41] and p.online[41] == 0
    assert p.online.sum() == pytest.approx(80 - 3 - 2)


def test_future_outcomes_never_change_past_exposure():
    a, b = make(), make(leak=70)
    cols = [c for c in a if c not in ("unit_id", "date")]
    pd.testing.assert_frame_equal(a.loc[:59, cols], b.loc[:59, cols])
    assert not np.array_equal(a.tube_365d, b.tube_365d)


@pytest.mark.parametrize(
    "reason, cls",
    [
        ("WATER WALL TUBE LEAKAGE", "tube"),
        ("ECONOMISER TUBE LEAKAGE", "tube"),
        ("SUPER HEATER TUBE LEAKAGE", "tube"),
        ("RESERVE SHUTDOWN / RSD", "economic"),
        ("LOW SYSTEM DEMAND", "economic"),
        ("ANNUAL MAINTENANCE/OVER HAULING", "planned"),
        ("COAL SHORTAGE", "external"),
        ("GENERATOR TRANSFORMER PROBLEM", "electrical"),
        ("TURBINE VIBRATIONS HIGH", "mechanical"),
        ("", "unknown"),
    ],
)
def test_reasons(reason, cls):
    assert classify(reason) == cls
