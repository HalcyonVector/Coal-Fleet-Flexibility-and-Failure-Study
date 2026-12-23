# Coal Fleet Flexibility and Failure Study: Does Flexing Break Coal Plants?

India's coal units are asked to back down when solar peaks, and to stop when they are not needed. Plant owners say this wears out boilers. This project tests that claim on the whole fleet. It turns 2,748 daily outage reports from the Central Electricity Authority (CEA) into a record of 526 coal units for every day since April 2019, with 7,854 boiler tube leaks, and measures whether a unit leaks more often after it is shut down and restarted, or run at low load.

Built with pandas, SciPy, XGBoost and React on public data: CEA daily generation reports, the CEA CO2 baseline database and Grid-India daily reports.

> **What it's for:** checking a contested engineering claim against the full public record, with the questions and models fixed before any result was seen.

**Live demo:** [halcyonvector.github.io/Coal-Fleet-Flexibility-and-Failure-Study](https://halcyonvector.github.io/Coal-Fleet-Flexibility-and-Failure-Study/)

![The first screen: India's coal units as a wall of glowing boiler tubes, each a small group of units coloured by output since April 2019, with steam where a tube leak was recorded](docs/screenshots/wall.png)

![The fleet on 21 December 2026 as a coal fire: each lump is one unit, glowing if it is running and cold if it is stopped](docs/screenshots/fleet.png)

---

## Disclaimer

This is a student research project, not an engineering assessment of any plant. It is not affiliated with CEA, NTPC or Grid-India. Outage reasons are what stations reported to CEA and were not checked on site. The 30-day leak risk shown for each unit is a statistical estimate and should not be used for maintenance decisions.

---

## Findings

All rates compare a unit with itself at other times. Brackets are 95% intervals. The study period runs to 21 December 2026.

- **Tube leaks did not rise after reserve shutdowns.** In the 30 days after a unit came back from one, its leak rate was 0.96 times its usual rate (0.86 to 1.08), based on 7,560 leaks at 466 units. The test could reliably detect a rise of about 18% or more, so a smaller effect remains possible.
- **Low-load days did not raise leaks either.** Ten more days under 55% average load in the past 30 went with 0.92 times the leak rate (0.80 to 1.06). The difference between one restart and ten low-load days was too small to tell apart (p = 0.50).
- **Wide load swings came just before leaks, but look like a symptom.** Swings 10 points wider over the past week went with 19% more leaks (10% to 29%). The same swings measured a week earlier showed nothing (1.01, 0.91 to 1.12), and recent swings also went with more mechanical and electrical faults. The week-earlier check was added after the results were seen.
- **Leaks did rise after other kinds of stop, by 18% (12% to 25%).** Other boiler and turbine faults rose 2.7 times after those same stops, which suggests a troubled unit more than a harmful restart.
- **The weeks after a reserve shutdown are not otherwise normal.** Electrical faults rose 25% and fuel, water and grid outages 41%. By the registered rule this is a sign of confounding, so the flat tube-leak result should be read with that in mind.
- **Older units might differ, but the data cannot say.** The rate after a reserve shutdown was 1.08 (0.90 to 1.29) for units of 25 years or more and 0.88 (0.77 to 1.01) for younger ones. The gap between them was not clear (p = 0.08).
- **Whole days at low load became rarer while solar grew fivefold.** They fell from 3.0% of full running days in 2019 to 1.5% in 2026, as solar rose from 119 to 589 GWh a day. Dips at noon do not show in a daily average.
- **Past leaks predict future leaks; flexing barely helps.** The 30-day risk model scored an AUC of 0.742 on 2025 and 2026, against 0.737 for a baseline using only each unit's past failure rate.

---

## Features

### The Boiler Wall

- **The whole fleet as boiler tubes.** Each tube is a small group of units, coloured by the share of capacity it generated. Puffs of steam replay recorded tube leaks, and picking a tube marks all of its leaks and lists its units.
- **Three orders** (hardest run, oldest, most leaks), redrawn by a sweep of heat across the wall.
- **Week by week playback** of the whole record.

### The Findings

- **Leak rate by days since return**, for reserve shutdowns and for other stops, beside fuel, water and grid outages as a control.
- **Interval charts** for each kind of flexing, for unit types, for other failure causes and for every robustness check.
- **A placebo chart** showing 60 reruns with random restart dates.

### Fleet Today

- **A coal fire of the current fleet:** running units glow by load, stopped units sit cold at the bottom, and steam marks a tube leak.
- **Capacity out of service** by cause over the last 90 days, and a list of the units that are out now.

### Unit Pages

- **Every day since 2019** for one unit, its full list of stops, and its 30-day leak risk with the reasons behind it.

---

## Data Source

| Source | Type | What It Provides |
|--------|------|------------------|
| [CEA daily generation reports](https://npp.gov.in/publishedReports), National Power Portal | Daily XLS (Sub-report 2) | Output, capacity out, outage start time and reason for each unit |
| [CEA CO2 baseline database](https://cea.nic.in/api/cdm-report-version/view-pdf/en/82) | Workbook | Commissioning date, fuel and owner of each unit |
| [Grid-India daily PSP reports](https://grid-india.in/en/reports/daily-psp-report), parsed by [Grid-Sentinel](https://github.com/Deducinnamoroll/Grid-Sentinel) | CSV | National solar output and demand |

How the data was cleaned and joined:

- **Parsing.** One parser reads every report layout since 2019. Station totals printed in each report are compared with the sum of their units.
- **Station names.** CEA renames stations and renumbers units. `panel/station_map.csv` ties 198 spellings to one identity, and the build stops if a new name appears.
- **Reasons.** 455 spellings of outage reasons are sorted into seven classes in `panel/reason_map.csv`. The mapping was reviewed before any outcome model was run.
- **Outage spells.** Daily rows that share a unit and an outage start time become one spell, with its end taken from the printed return time or the next day online.
- **Gaps.** 74 daily reports are missing from CEA's site, all between March and May 2020. Those days are left out, not filled in.

---

## Tech Stack

| Layer | Technology | Details |
|-------|-----------|---------|
| **Collection and parsing** | Python, requests, xlrd | One request a second, with a coverage log |
| **Panel** | pandas, Parquet | 1.45 million unit-days |
| **Models** | NumPy, SciPy | Poisson rate models with unit and month effects, clustered by station |
| **Risk model** | XGBoost, scikit-learn | Trained to 2024, tested on 2025 and 2026 |
| **Frontend** | React 19, Astryx, Canvas 2D | Static site reading prepared JSON |
| **Automation** | GitHub Actions, GitHub Pages | Tests, daily refresh and publishing |

---

## Prerequisites

- Python 3.12 or newer
- Node.js 24 or newer

---

## Quick Start

The parsed data is in the repository, so the reports do not need to be downloaded again.

```bash
python -m venv .venv
.venv/Scripts/activate            # Windows; use source .venv/bin/activate elsewhere
pip install -r requirements-dev.txt

python panel/build.py             # unit-day panel and outage spells
python analysis/models.py         # registered models, about 3 minutes
python analysis/explore.py        # the follow-up on load swings
python analysis/risk.py           # 30-day risk model
python analysis/export_site.py    # data files for the site

cd web
npm install
npm run dev
```

To collect the reports from the start, run `python collector/sweep.py --reports 2` and then `python parser/build.py`. At one request a second this takes about an hour.

---

## Project Structure

```
collector/          Downloads CEA reports and logs coverage
parser/             Reads each report into unit and station rows
panel/              Station names, outage reasons, unit register, unit-day panel
analysis/           Registered models, follow-up, risk model, site export
data/               Parsed rows, reference tables and results
tests/              Parser, panel and model tests
tests/golden/       Report files and the values read from CEA's PDFs
web/                The site
PREREGISTRATION.md  Hypotheses and models, fixed before the results
```

---

## Architecture

```
CEA reports -> collector -> parser -> yearly Parquet files
                                          |
CO2 database, station and reason maps -> panel (unit-days, outage spells)
                                          |
                  registered models, follow-up, risk model -> JSON -> static site
```

- **The method.** Each model is a Poisson rate model on unit-days with an effect for every unit and every calendar month, an allowance for hours online, and standard errors clustered by station. Exposure always comes from days before the day being tested.
- **Study and site are separate.** The results in `data/results.json` are fixed. The daily job only adds new reports, updates the fleet view and rescores the risk model.
- **The page arrives readable.** The build renders the fleet page's text and tables into the HTML, with the site data after them. The browser then loads the weekly record and draws the wall, the fire and the charts.
- **The daily job** runs twice a day, keeps new rows in one replaceable release file so the repository does not grow, and fails visibly if the newest report is more than four days old.

### Differences from the plan

`PREREGISTRATION.md` was committed before any outcome model was run. Two things differ from it or need a note:

- The load-swing timing check and the load-swing test on other causes were added afterwards. They are in `analysis/explore.py` and are labelled as exploratory.
- The solar instrument was too weak to use for restarts (first-stage F of 2.3, where 10 was the bar). It passed for low-load days (F of 11.4), but its interval was too wide to say anything.

---

## Testing

```bash
pytest
```

- **Parser:** 31 report days from 2019 to 2026 are compared with 20,651 unit rows read from CEA's PDFs of the same reports by a separate library. Output, capacity, status code and outage start all match, allowing one minute for rounded times and leaving out rows with no capacity.
- **Panel:** outage spells, exposure timing, no use of future days, and reason classes.
- **Models:** the estimator matches statsmodels, and finds nothing in simulated data with no effect.
- **Placebo:** 60 reruns with random restart dates gave rate ratios from 0.90 to 1.07. The real dates gave 0.96.
- **Daily totals:** one station on one day, Sasan on 16 August 2021, does not add up to its printed total.

---

## Honest Limitations

- **Daily averages hide the noon dip.** A unit averaging 70% may have dropped to 55% for a few hours. This is the flexing owners worry about most, and these reports cannot show it.
- **Low-load days are rare**, between 1.3% and 3.0% of full running days in each year, so that result rests on a small part of the record.
- **Only the next 30 days are tested.** Fatigue can build up over years, and this study would miss it.
- **This is observational.** Units that are shut down in reserve differ from those that are not, and the control outcomes show that those weeks are unusual in other ways.
- **Reasons are self-reported.** A leak may be logged under another heading, or found during a stop taken for another reason.
- **Small units are left out of the models.** Only units of 195 MW and up are tested. The site shows the whole fleet.

---

## Suggested Future Features

- Use 15-minute output from Grid-India to measure the noon dip directly
- Test long-run wear, with restarts counted over a unit's whole life
- Separate tube leaks by boiler maker and design
- Compare against outage records from another country

---

## Author

**Sagnik**

GitHub: [@HalcyonVector](https://github.com/HalcyonVector)

---

## License

MIT. See [LICENSE](LICENSE).
