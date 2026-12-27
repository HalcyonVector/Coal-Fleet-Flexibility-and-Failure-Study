"""Download CEA daily generation sub-reports from the National Power Portal.

Every response is logged to data/coverage.csv (date, report, status, bytes, sha256),
so the coverage window is evidence rather than an assumption. Raw files are stored
gzipped under data/raw/ and never committed. The portal publishes each report as both
PDF and XLS; the XLS carries the same table with real cell boundaries, so we use it.

    python collector/sweep.py --reports 2            # resumable backfill
    python collector/sweep.py --reports 2 15 --from 2026-12-01
"""

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
COVERAGE = ROOT / "data" / "coverage.csv"
URL = "https://npp.gov.in/public-reports/cea/daily/dgr/{d:%d-%m-%Y}/dgr{n}-{d:%Y-%m-%d}.xls"
FIRST = dt.date(2019, 4, 1)
MIN_INTERVAL = 1.0  # seconds between request starts: at most one request per second
OLE_MAGIC = b"\xd0\xcf\x11\xe0"


def raw_path(report: int, day: dt.date) -> Path:
    return RAW / f"dgr{report}" / f"{day:%Y}" / f"dgr{report}-{day}.xls.gz"


def fetch(session, report, day):
    """Return (status, body). A non-XLS body is reported as 'not_xls', never saved."""
    status = "error"
    for attempt in range(3):
        try:
            r = session.get(URL.format(d=day, n=report), timeout=60)
            if r.status_code == 200:
                ok = r.content[:4] == OLE_MAGIC
                return ("200" if ok else "not_xls"), r.content
            status = str(r.status_code)
            if r.status_code == 404:
                break
        except requests.RequestException as exc:
            status = type(exc).__name__
        time.sleep(3 * (attempt + 1))
    return status, b""


def downloaded():
    """(day, report) pairs that coverage.csv records as fetched, wherever the raw file is now."""
    with COVERAGE.open(newline="") as fh:
        return {
            (dt.date.fromisoformat(r["date"]), int(r["report"])) for r in csv.DictReader(fh) if r["status"] == "200"
        }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--reports", type=int, nargs="+", default=[2, 15])
    ap.add_argument("--from", dest="start", type=dt.date.fromisoformat, default=FIRST)
    ap.add_argument("--to", dest="end", type=dt.date.fromisoformat, default=dt.date.today() - dt.timedelta(days=1))
    ap.add_argument(
        "--missing",
        type=int,
        metavar="DAYS",
        help="only days in the last DAYS that coverage.csv does not list as downloaded",
    )
    ap.add_argument(
        "--check-fresh",
        type=int,
        metavar="DAYS",
        help="download nothing; exit with an error if the newest report is older than DAYS",
    )
    a = ap.parse_args()
    if a.check_fresh is not None:
        newest = max(day for day, report in downloaded() if report == 2)
        age = (dt.date.today() - newest).days
        print(f"newest Sub-report 2: {newest}, {age} days old")
        raise SystemExit(age > a.check_fresh)
    have = set()
    if a.missing:
        a.start, have = max(FIRST, a.end - dt.timedelta(a.missing)), downloaded()
    COVERAGE.parent.mkdir(parents=True, exist_ok=True)
    fresh = not COVERAGE.exists()
    session = requests.Session()
    session.headers["User-Agent"] = "Mozilla/5.0 (coal fleet study; academic research)"
    with COVERAGE.open("a", newline="") as fh:
        log = csv.writer(fh)
        if fresh:
            log.writerow(["date", "report", "status", "bytes", "sha256"])
        for report in a.reports:
            days = [a.start + dt.timedelta(n) for n in range((a.end - a.start).days + 1)]
            todo = [d for d in days if not raw_path(report, d).exists() and (d, report) not in have]
            print(f"dgr{report}: {len(todo)} to fetch", flush=True)
            for i, day in enumerate(todo, 1):
                t0 = time.monotonic()
                status, body = fetch(session, report, day)
                if status == "200":
                    p = raw_path(report, day)
                    p.parent.mkdir(parents=True, exist_ok=True)
                    tmp = p.with_suffix(".tmp")
                    tmp.write_bytes(gzip.compress(body, 6, mtime=0))
                    tmp.replace(p)
                log.writerow([day, report, status, len(body), hashlib.sha256(body).hexdigest() if body else ""])
                fh.flush()
                if i % 100 == 0:
                    print(f"  dgr{report} {i}/{len(todo)} {day}", flush=True)
                time.sleep(max(0, MIN_INTERVAL - (time.monotonic() - t0)))


if __name__ == "__main__":
    main()
