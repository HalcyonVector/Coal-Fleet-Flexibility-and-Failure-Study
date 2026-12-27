"""Build the parser's golden set: 30 report days spread from 2019 to 2026.

The expected rows come from CEA's PDF of the same report, read with a different library
(pdfplumber), so they are independent of the XLS parser being tested. Needs pdfplumber.

    python tests/make_golden.py
"""

import datetime as dt
import re
import shutil
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd
import pdfplumber
import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from collector.sweep import raw_path  # noqa: E402

GOLD = Path(__file__).resolve().parent / "golden"
PDF = ROOT / "data/raw/pdf"
URL = "https://npp.gov.in/public-reports/cea/daily/dgr/{d:%d-%m-%Y}/dgr2-{d:%Y-%m-%d}.pdf"
DAYS = [dt.date(y, m, 10 + (y * 3 + m) % 15) for y in range(2019, 2027) for m in (2, 5, 8, 11)][1:] + [
    dt.date(2019, 10, 30)
]
ROW = re.compile(
    r"^Unit (\d+)\s+(?:([PSL*])\s+)?([\d.]+) ([\d.]+) ([\d.]+) [\d.]+ [\d.]+ ([\d.]+)(?: (\d\d/\d\d/\d{4} \d\d:\d\d))?"
)


def read_pdf(day):
    rows = []
    with pdfplumber.open(PDF / f"dgr2-{day}.pdf") as pdf:
        for page in pdf.pages:
            for line in (page.extract_text() or "").split("\n"):
                m = ROW.match(line)
                if m:
                    rows.append([str(day), int(m[1]), m[2] or "", float(m[3]), float(m[5]), m[7] or ""])
    return rows


def main():
    PDF.mkdir(parents=True, exist_ok=True)
    GOLD.mkdir(exist_ok=True)
    days = [d for d in DAYS if raw_path(2, d).exists()]
    for d in days:
        p = PDF / f"dgr2-{d}.pdf"
        if not p.exists():
            r = requests.get(URL.format(d=d), timeout=60)
            r.raise_for_status()
            p.write_bytes(r.content)
            time.sleep(1)
        shutil.copy(raw_path(2, d), GOLD)
    with ProcessPoolExecutor(max_workers=6) as pool:
        rows = [r for part in pool.map(read_pdf, days) for r in part]
    pd.DataFrame(rows, columns=["date", "unit", "code", "capacity_mw", "actual_mu", "outage_start"]).to_csv(
        GOLD / "from_pdf.csv", index=False
    )
    print(len(days), "days,", len(rows), "unit rows")


if __name__ == "__main__":
    main()
