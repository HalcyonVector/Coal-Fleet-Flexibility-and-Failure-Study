# Pre-registered hypotheses and model specifications

Committed and tagged before any outcome model was run. At this point the author had seen: the spec, file coverage, parser checks, and how often each raw reason string appears. Nobody had looked at how failures relate to restarts or load. Anything added or changed after the tag is listed in the README as a deviation.

## Hypotheses

1. **H1, cycling.** A reserve shutdown followed by a return to service raises the rate of boiler tube leakage in the following 30 days.
2. **H2, part load.** Days at low daily load factor (under 55% of capacity) raise tube leaks less than start-stop cycles do.
3. **H3, specificity.** Cycling raises thermal-fatigue tube failures but not unrelated failures (external causes, electrical faults).
4. **H4, heterogeneity.** The H1 effect is larger for older units (25 years or more) and for subcritical units.

A null on H1 is reported as a finding, with the smallest effect the data could have detected.

## Sample

Coal units of 195 MW or larger (the nominal 200 MW class) in CEA Sub-report 2 from 2019-04-01 to the last published day. Lignite, oil and gas are excluded. A unit enters on its first day of generation. The first 30 days of each unit's record are used only as history. Report days that are missing are not at risk.

## Definitions

- **Outage spell:** rows sharing one unit and one outage start timestamp. It ends at the printed synchronisation time, or at the start of the first later day with no outage printed.
- **Exposure time:** hours online in the day. All rates are per online unit-day.
- **Tube failure (main outcome):** a spell that starts that day whose last printed reason is a water wall, economiser, superheater or reheater tube leak.
- **Reserve shutdown (exposure):** a spell whose every printed reason is in the economic class.
- **Low-load day:** online for the full day with load factor below 0.55. Deep low: below 0.45.
- **Doses:** counts over the previous 30 days, ending the day before.

## Models

All are Poisson rate models on unit-days with unit and calendar-month fixed effects, a log online-hours offset and standard errors clustered by station. With daily events this rare, this is a piecewise-exponential survival model.

- **M1 (H1, primary).** Indicator for days 0 to 30 after a return from reserve shutdown, controlling for days 0 to 30 after a return from any other outage. Primary result: the rate ratio on the first indicator and its 95% interval. Event-study version: bins 0-1, 2-3, 4-7, 8-14, 15-21, 22-30, 31-45, 46-60 days, reference beyond 60. Placebo: the same model with each unit's real returns replaced by random online days.
- **M2 (H2, H4).** Previous-30-day counts of reserve-shutdown returns and low-load days plus the 7-day standard deviation of load factor. H2 test: one start against ten low-load days. H4: interactions with age and with supercritical design. Repeated with a time-since-return clock.
- **M3 (H3).** M1 on external, electrical and other mechanical failures. Benjamini-Hochberg across the four classes. If the effect on external causes is as large as on tube failures, M1 is read as confounded, not as wear.
- **M4.** Two-stage least squares. Instruments: previous-30-day national solar output and net demand, each interacted with the unit's load factor in its first year of record. First-stage F is reported; below 10 the result is labelled weak and not used.
- **M5.** Reserve-shutdown returns in the previous 90 days in bins 0, 1, 2, 3, 4-5, 6 or more.
- **M6, secondary.** Gradient-boosted 30-day tube-failure risk. Train to 2024-12-31, test on 2025 onward. Discrimination and calibration are reported against a baseline that uses only the unit's own past failure rate.

## Robustness, fixed in advance

All forced outages as the outcome; dropping March to June 2020; low-load dose that ignores the last 3 days; reserve shutdowns split at 72 hours; central-sector units only; units of 500 MW or larger only.
