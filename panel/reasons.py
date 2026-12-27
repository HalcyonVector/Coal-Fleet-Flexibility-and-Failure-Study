"""Assign every raw CEA reason string to a cause class.

The rules below draft panel/reason_map.csv; the CSV is the reviewed table the panel
actually uses. New strings are appended by rule and marked reviewed=no.
"""

import re
from pathlib import Path

import pandas as pd

MAP = Path(__file__).resolve().parent / "reason_map.csv"

# First match wins.
RULES = [
    (
        "admin",
        r"NOT YET COMM|NON STAB|POWER PURCHASE|\bPPA\b|SCRAP|PG TEST|RETIRE|DECOMM|FUEL SUPPLY AGREEMENT|"
        r"UNDER COMMISSIONING|\bCOD\b|LEGAL|FINANCIAL|FUND PROBLEM|COMMERCIAL|NON-READINESS|NEW UNIT",
    ),
    ("mechanical", r"UNSCHEDULED BOILER|INTERNAL PLANT PROBLEM"),
    (
        "economic",
        r"\bRSD\b|RESERVE SHUT|LOW SYSTEM DEMAND|UNECONOMICAL|LOW SCHEDULE|COSTLY|REQUISITION|"
        r"SURRENDER|LOW DEMAND|STANDBY",
    ),
    (
        "tube",
        r"(WATER ?WALL|ECONOMI[SZ]ER|SUPER ?HEATER|RE-?HEATER|BOILER).*(TUBE|LEAK|LKG)|"
        r"TUBE L.*(WATER ?WALL|ECONOMI[SZ]ER|SUPER ?HEATER|RE-?HEATER)",
    ),
    (
        "planned",
        r"OVERHAUL|ANNUAL|CAPITAL MAINT|PLANNED|LIFE ASSESS|R AND M|R ?& ?M|REFURB|RENOVATION|"
        r"RE-CERTIF|MODERNI[SZ]|FGD|RETROFIT",
    ),
    (
        "external",
        r"COAL SHORT|FUEL SHORT|LIGNITE SHORT|SHORTAGE|WET|POOR QUALITY|GRID|TRANSMISSION|EVACUATION|"
        r"RAW WATER|WATER SUPPLY|STRIKE|LABOUR|AGITATION|FLOOD|CYCLONE|POLLUTION|FREQUENCY|LAW AND ORDER|"
        r"RAIL|HIGH SILICA|COAL TRANSPORT",
    ),
    (
        "electrical",
        r"ELECTRICAL|GENE?[RA]*TOR|D\.C\. ?SUPPLY|BUS (PROT|DUCT)|SWITCHYARD|\bGEN\.|HYDROGEN|SEAL OIL|L\.T|STATOR|ROTOR EARTH|TRANSFORMER|TRANSORMER|EXCITATION|RELAY|"
        r"SWITCH? ?H? YARD|SWITH|CABLE|SUPPLY PROBLEM|H\.T|BUS BAR|\bUPS\b|\bUAT\b|\bGT\b|BREAKER|A\.?V\.?R",
    ),
]


def classify(reason: str) -> str:
    if not reason:
        return "unknown"
    for name, pattern in RULES:
        if re.search(pattern, reason):
            return name
    return "mechanical"


def load_map(reasons=()) -> dict:
    cols = ["reason", "class", "reviewed"]
    m = pd.read_csv(MAP) if MAP.exists() else pd.DataFrame(columns=cols)
    new = sorted(set(r for r in reasons if r) - set(m.reason))
    if new:
        m = pd.concat([m, pd.DataFrame({"reason": new, "class": [classify(r) for r in new], "reviewed": "no"})])
        m.sort_values(["class", "reason"]).to_csv(MAP, index=False)
    return dict(zip(m["reason"], m["class"]))
