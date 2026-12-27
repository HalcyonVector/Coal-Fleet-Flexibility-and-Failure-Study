import {
  startTransition,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  ViewTransition,
} from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Typeahead } from '@astryxdesign/core/Typeahead';
import { FirePile } from './Coal.jsx';
import { Legend } from './Wall.jsx';
import {
  CLASS_KEYS,
  CLS,
  getPalette,
  longDate,
  num,
  parseDay,
  sentence,
  shortDate,
  unitName,
  useDrawn,
  useSize,
} from './util.js';

/** The last 52 weeks of one unit, drawn as a bar of tube. It travels to the unit page when opened. */
export function MiniStrip({ codes, name }) {
  const css = useDrawn() && getPalette().css;
  const n = codes.length;
  return (
    <ViewTransition name={name} share="strip" default="none">
      <svg className="mini" viewBox={`0 0 ${n} 1`} preserveAspectRatio="none" aria-hidden="true">
        {css &&
          [...codes].map((c, i) => <rect key={i} x={i} width="1.05" height="1" fill={css[c]} />)}
      </svg>
    </ViewTransition>
  );
}

function OutTrend({ trend }) {
  const ref = useRef(null);
  const w = useSize(ref);
  const [hot, setHot] = useState(null);
  const h = 230;
  const top = Math.max(...trend.map((d) => d.gw.reduce((a, b) => a + b, 0))) * 1.08;
  const x = (i) => (i * w) / (trend.length - 1);
  const y = (v) => h - (v / top) * h;
  const order = ['tube', 'mechanical', 'electrical', 'external', 'planned', 'economic'];
  const bands = useMemo(() => {
    const base = trend.map(() => 0);
    return order.map((c) => {
      const k = CLASS_KEYS.indexOf(c);
      const lo = [...base];
      trend.forEach((d, i) => {
        base[i] += d.gw[k];
      });
      return { c, lo, hi: [...base] };
    });
  }, [trend]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = trend[hot ?? trend.length - 1];
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHot(Math.round(((e.clientX - r.left) / r.width) * (trend.length - 1)));
  };
  return (
    <div className="trend" ref={ref}>
      <p className="trend-read" aria-live="polite">
        <b>{shortDate(parseDay(d.d))}</b>{' '}
        {num(
          d.gw.reduce((a, b) => a + b, 0),
          1,
        )}{' '}
        GW out, {num(d.gw[0], 1)} GW of it to tube leaks
      </p>
      {w === 0 ? (
        <div className="chart-space" />
      ) : (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label="Capacity out of service over the last 90 days, by cause"
          onPointerMove={move}
          onPointerLeave={() => setHot(null)}
        >
          {bands.map((b) => (
            <path
              key={b.c}
              className={`band ${b.c}`}
              d={`M${b.hi.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L')}L${b.lo
                .map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
                .reverse()
                .join('L')}Z`}
            />
          ))}
          {hot !== null && <line x1={x(hot)} x2={x(hot)} y1="0" y2={h} className="cross" />}
        </svg>
      )}
      <div className="trend-axis">
        <span>{shortDate(parseDay(trend[0].d))}</span>
        <span>{shortDate(parseDay(trend[trend.length - 1].d))}</span>
      </div>
    </div>
  );
}

const since = (d) =>
  d < 1
    ? 'today'
    : d < 2
      ? '1 day'
      : d < 90
        ? `${Math.floor(d)} days`
        : d < 730
          ? `${Math.round(d / 30.4)} months`
          : `${Math.floor(d / 365.25)} years`;

export default function Fleet({ site, cells, open }) {
  const { units, weeks, today } = site;
  const [cls, setCls] = useState('tube');
  const [all, setAll] = useState(false);
  const by = useMemo(() => new Map(units.map((u, i) => [u.id, { ...u, i }])), [units]);
  const totals = useMemo(
    () =>
      CLASS_KEYS.map((c) => {
        const l = today.out.filter((o) => o.cls === c);
        return { c, n: l.length, gw: l.reduce((a, o) => a + by.get(o.id).mw, 0) / 1000 };
      }),
    [today, by],
  );
  const gw = totals.reduce((a, t) => a + t.gw, 0);
  const list = useDeferredValue(today.out.filter((o) => o.cls === cls));
  const rows = all ? list : list.slice(0, 8);
  const pick = (c) =>
    startTransition(() => {
      setCls(c);
      setAll(false);
    });
  return (
    <section className="fleet" id="fleet">
      <header>
        <h2>{num(gw, 1)} GW of coal is standing still</h2>
        <p>
          That is {Math.round((100 * gw) / today.fleet_gw)}% of the {num(today.fleet_gw)} GW in this
          study, at the end of {longDate(parseDay(site.to))}. About{' '}
          {num(
            totals.slice(0, 4).reduce((a, t) => a + t.gw, 0),
            1,
          )}{' '}
          GW of it is broken or starved; the rest was stopped on purpose.
        </p>
      </header>
      <FirePile site={site} cells={cells} open={open} />
      <h3 className="trend-head">Capacity out of service, last 90 days</h3>
      <OutTrend trend={today.trend} />
      <div className="fleet-pick">
        <SegmentedControl label="Cause of outage" value={cls} onChange={pick} size="sm">
          {totals
            .filter((t) => t.n)
            .map((t) => (
              <SegmentedControlItem key={t.c} value={t.c} label={`${CLS[t.c].label} (${t.n})`} />
            ))}
        </SegmentedControl>
      </div>
      <ul className="out" aria-label={`Units out: ${CLS[cls].label}`}>
        {rows.map((o) => {
          const u = by.get(o.id);
          return (
            <ViewTransition key={o.id} enter="row-in" exit="row-out" default="none">
              <li>
                <a href={`#/unit/${o.id}`}>
                  <span className="out-name">
                    <b>{unitName(u)}</b>
                    <small>
                      {u.st}, {u.mw} MW
                    </small>
                  </span>
                  <MiniStrip
                    name={`strip-${o.id}`}
                    codes={cells.subarray((u.i + 1) * weeks - 52, (u.i + 1) * weeks)}
                  />
                  <span className="out-why">
                    {sentence(o.reason)}
                    <small>{o.days < 1 ? 'stopped today' : `out ${since(o.days)}`}</small>
                  </span>
                </a>
              </li>
            </ViewTransition>
          );
        })}
      </ul>
      {list.length > rows.length && (
        <button
          type="button"
          className="textlink more"
          onClick={() => startTransition(() => setAll(true))}
        >
          Show all {list.length}
        </button>
      )}
      <p className="note">
        Each bar is the unit’s last 52 weeks, coloured by load or by why it stopped.
      </p>
      <Legend marks={false} />
    </section>
  );
}

export function UnitFinder({ units, open }) {
  const source = useMemo(() => {
    const items = units
      .map((u) => ({ id: u.id, label: unitName(u), hay: `${u.s} ${u.u} ${u.st}`.toLowerCase() }))
      .sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
    return {
      search: async (q) => {
        const t = q.toLowerCase().split(/\s+/).filter(Boolean);
        return items.filter((i) => t.every((x) => i.hay.includes(x)));
      },
      bootstrap: async () => items.slice(0, 10),
    };
  }, [units]);
  return (
    <Typeahead
      label="Find a unit"
      placeholder="Station or state…"
      searchSource={source}
      value={null}
      onChange={(i) => i && open(i.id)}
      hasEntriesOnFocus
      maxMenuItems={12}
      emptySearchText="No unit by that name"
      width="100%"
    />
  );
}
