import { useEffect, useLayoutEffect, useMemo, useRef, useState, ViewTransition } from 'react';
import {
  addDays,
  CLS,
  codeText,
  daysBetween,
  decode,
  getPalette,
  longDate,
  num,
  parseDay,
  sentence,
  shortDate,
  unitName,
  useSize,
} from './util.js';
import { Theme } from '@astryxdesign/core/theme';
import { boilerTheme } from './theme/boiler.js';
import { Legend } from './Wall.jsx';
import { UnitFinder } from './Fleet.jsx';

/** Every day of the record, one row per year. */
function Calendar({ data }) {
  const ref = useRef(null);
  const cv = useRef(null);
  const w = useSize(ref);
  const [at, setAt] = useState(null);
  const strip = useMemo(() => decode(data.strip), [data]);
  const first = useMemo(() => parseDay(data.from), [data]);
  const last = addDays(first, strip.length - 1);
  const y0 = first.getUTCFullYear();
  const rows = last.getUTCFullYear() - y0 + 1;
  const rowH = w < 560 ? 26 : 40;
  const gut = 44;
  const leaks = useMemo(
    () =>
      data.spells
        .filter((s) => s[2] === 'tube')
        .map((s) => parseDay(s[0]))
        .filter((d) => d >= first),
    [data, first],
  );
  const place = (d) => [
    d.getUTCFullYear() - y0,
    Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5),
  ];
  useEffect(() => {
    if (!w) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const el = cv.current;
    el.width = (w - gut) * dpr;
    el.height = rows * rowH * dpr;
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { css, steam } = getPalette();
    const cw = (w - gut) / 366;
    for (let i = 0; i < strip.length; i++) {
      const [r, c] = place(addDays(first, i));
      g.fillStyle = css[strip[i]];
      g.fillRect(c * cw, r * rowH, cw + 0.4, rowH - 4);
    }
    g.fillStyle = steam;
    leaks.forEach((d) => {
      const [r, c] = place(d);
      g.fillRect(c * cw - 0.5, r * rowH, Math.max(cw, 2.5), rowH - 4);
    });
  }, [w, strip, rowH, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i) => setAt(Math.min(Math.max(i, 0), strip.length - 1));
  const move = (e) => {
    const r = cv.current.getBoundingClientRect();
    const y = y0 + Math.min(Math.max(Math.floor((e.clientY - r.top) / rowH), 0), rows - 1);
    set(
      daysBetween(
        first,
        new Date(Date.UTC(y, 0, 1 + Math.floor(((e.clientX - r.left) / r.width) * 366))),
      ),
    );
  };
  const key = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -365, ArrowDown: 365 }[e.key];
    if (d) {
      e.preventDefault();
      set((at ?? strip.length - 1) + d);
    }
  };
  const spell =
    at !== null &&
    data.spells.find(
      (s) =>
        parseDay(s[0]) <= addDays(first, at) && (!s[1] || parseDay(s[1]) >= addDays(first, at)),
    );
  return (
    <div className="cal" ref={ref}>
      <div className="cal-body">
        <ol aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <li key={i} style={{ height: rowH }}>
              {y0 + i}
            </li>
          ))}
        </ol>
        <canvas
          ref={cv}
          style={{ width: Math.max(w - gut, 0), height: rows * rowH }}
          tabIndex={0}
          role="application"
          aria-label="Daily load, one row per year. Use the arrow keys to read a day."
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
          onKeyDown={key}
        />
      </div>
      <div className="cal-months" aria-hidden="true" style={{ paddingLeft: gut }}>
        {['Jan', 'Apr', 'Jul', 'Oct'].map((m) => (
          <span key={m}>{m}</span>
        ))}
      </div>
      <p className="chart-read" aria-live="polite">
        {at === null ? (
          'Point at a day to read it.'
        ) : (
          <>
            <b>{longDate(addDays(first, at))}</b>: {codeText(strip[at])}
            {spell && spell[2] !== 'economic' ? `. ${sentence(spell[3])}` : ''}.
          </>
        )}
      </p>
    </div>
  );
}

const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const factorText = (f) => {
  const v = f.value;
  if (v === null) return 'not reported';
  if (f.key === 'supercritical') return v ? 'yes' : 'no';
  if (f.key === 'lf_30d') return `${Math.round(v * 100)}%`;
  if (f.key === 'swing_7d') return `${num(v * 100, 1)} points`;
  if (f.key === 'age') return `${num(v)} years`;
  if (f.key === 'capacity_mw') return `${num(v)} MW`;
  if (f.key.startsWith('since')) return v >= 730 ? 'over 2 years' : `${num(v)} days`;
  if (f.key === 'stock_days') return `${num(v)} days`;
  return num(v);
};

function Risk({ risk, typical }) {
  if (!risk)
    return (
      <section className="risk">
        <h2>No risk estimate</h2>
        <p>The model only scores units that ran in the last week of the record.</p>
      </section>
    );
  const max = Math.max(...risk.factors.map((f) => Math.abs(Math.log(f.effect))), 0.2);
  return (
    <section className="risk">
      <h2>{Math.round(risk.risk * 100)}% chance of a tube leak in 30 days</h2>
      <p>
        The middle unit in the fleet scores {Math.round(typical * 100)}%. This is a model estimate
        from public operating records as of {shortDate(parseDay(risk.as_of))}, not an assessment of
        the plant’s health.
      </p>
      <table className="factors">
        <caption>What moves this score most</caption>
        <thead className="sr">
          <tr>
            <th>Factor</th>
            <th>Value</th>
            <th>Effect on odds</th>
          </tr>
        </thead>
        <tbody>
          {risk.factors.map((f) => {
            const e = Math.log(f.effect);
            return (
              <tr key={f.key}>
                <th scope="row">
                  {f.name}
                  <small>{factorText(f)}</small>
                </th>
                <td className="fx">
                  <i className={e > 0 ? 'up' : 'down'} style={{ '--w': Math.abs(e) / max }} />
                </td>
                <td className="fn">
                  {e >= 0 ? 'raises' : 'lowers'} odds {Math.round(Math.abs(f.effect - 1) * 100)}%
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export default function Unit({ site, id, data, missing, open }) {
  const [all, setAll] = useState(false);
  const u = site.units.find((x) => x.id === id);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.title = u ? `${unitName(u)}: Does flexing break coal plants?` : 'Unit not found';
  }, [id, u]);
  if (!u || missing)
    return (
      <div className="unit">
        <header>
          <a className="back" href="#/">
            Back to the fleet
          </a>
          <h1>No record for this unit</h1>
          <p>
            It may be under 195 MW, or burn lignite or gas. This study covers coal units of the 200
            MW class and larger.
          </p>
        </header>
      </div>
    );
  const spells = [...data.spells].reverse();
  const count = (c) => data.spells.filter((s) => s[2] === c && s[0] >= data.from).length;
  const shown = all ? spells : spells.slice(0, 10);
  return (
    <article className="unit">
      <header>
        <nav aria-label="Unit">
          <a className="back" href="#/">
            Back to the fleet
          </a>
          <Theme theme={boilerTheme} mode="dark">
            <div className="unit-find">
              <UnitFinder units={site.units} open={open} />
            </div>
          </Theme>
        </nav>
        <h1>{unitName(u)}</h1>
        <p>
          {u.mw} MW {u.sc ? 'supercritical' : 'subcritical'} unit in {u.st}, {u.sec.toLowerCase()}{' '}
          sector{data.commissioned ? `, commissioned ${longDate(parseDay(data.commissioned))}` : ''}
          . Since {longDate(parseDay(data.from))} CEA has recorded{' '}
          {many(count('tube'), 'tube leak')} and {many(count('economic'), 'reserve shutdown')} here
          {u.lf !== null ? `, with an average load of ${u.lf}% while running` : ''}.
        </p>
        <ViewTransition name={`strip-${id}`} share="strip" default="none">
          <div>
            <Calendar data={data} />
          </div>
        </ViewTransition>
        <Legend />
      </header>
      <div className="unit-body">
        <Risk risk={data.risk} typical={site.typical_risk} />
        <section className="log">
          <h2>Every recorded stop</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Stopped</th>
                <th scope="col">For</th>
                <th scope="col">Reason in CEA’s report</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const h = s[1] ? (new Date(s[1]) - new Date(s[0])) / 36e5 : null;
                return (
                  <tr key={s[0]}>
                    <td>{shortDate(parseDay(s[0]))}</td>
                    <td>
                      {h === null
                        ? 'still out'
                        : h < 48
                          ? `${Math.max(Math.round(h), 1)} h`
                          : `${num(h / 24)} days`}
                    </td>
                    <td>
                      <i
                        className={`sw ${s[2] === 'tube' ? 'leak' : s[2] === 'economic' || s[2] === 'planned' ? s[2] : 'forced'}`}
                      />
                      {sentence(s[3] || CLS[s[2]]?.label || 'Not stated')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!shown.length && <p>No stops recorded.</p>}
          {spells.length > shown.length && (
            <button type="button" className="textlink more" onClick={() => setAll(true)}>
              Show all {spells.length} stops
            </button>
          )}
        </section>
      </div>
    </article>
  );
}
