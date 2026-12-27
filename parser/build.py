"""Parse every downloaded Sub-report 2 into data/units_<year>.parquet.

Also writes data/parse_status.csv, one line per file. A file that fails to parse is
listed there with its error; it is never silently dropped. Reruns parse only new files.
"""

import datetime as dt
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from parser.dgr2 import PARSER_VERSION, check, parse_file  # noqa: E402

DATA = Path(__file__).resolve().parent.parent / "data"


def one(path):
    day = re.search(r"(\d{4}-\d{2}-\d{2})", path.name)[1]
    base = {"date": day, "parser_version": PARSER_VERSION}
    try:
        u, s = parse_file(path)
        if len(u) < 300:
            raise ValueError(f"only {len(u)} units")
        c = check(u, s)
        return u, {**base, "status": "ok" if c["n_bad_stations"] == 0 else "check", **c, "error": ""}
    except Exception as exc:  # recorded in the review queue below
        return None, {**base, "status": "failed", "error": f"{type(exc).__name__}: {exc}"}


def main():
    status_path = DATA / "parse_status.csv"
    old = pd.read_csv(status_path, dtype={"parser_version": str}) if status_path.exists() else pd.DataFrame()
    done = set()
    if len(old):
        done = set(old.loc[(old.parser_version == PARSER_VERSION) & (old.status != "failed"), "date"])
    statuses = [old]
    for folder in sorted((DATA / "raw" / "dgr2").glob("[0-9]*")):
        files = [f for f in sorted(folder.glob("*.xls.gz")) if f.name[5:15] not in done]
        if not files:
            continue
        with ProcessPoolExecutor(max_workers=6) as pool:
            out = list(pool.map(one, files, chunksize=8))
        frames = [u for u, _ in out if u is not None]
        dest = DATA / f"units_{folder.name}.parquet"
        if dest.exists():
            prev = pd.read_parquet(dest)
            # Keep every day not parsed just now, including days whose raw file is no longer here.
            frames.insert(
                0, prev[~prev.date.dt.strftime("%Y-%m-%d").isin({s["date"] for _, s in out if s["status"] != "failed"})]
            )
        pd.concat(frames, ignore_index=True).sort_values("date", kind="stable").to_parquet(dest, index=False)
        statuses.append(pd.DataFrame([s for _, s in out]))
        print(f"{dt.datetime.now():%H:%M:%S} {folder.name}: {len(files)} files", flush=True)
    st = pd.concat(statuses, ignore_index=True).drop_duplicates("date", keep="last").sort_values("date")
    st.to_csv(status_path, index=False)
    print(st.status.value_counts().to_string())
    print(st[st.status != "ok"].head(20).to_string())


if __name__ == "__main__":
    main()
