import { useRef, useState } from 'react';
import { num, useSeen, useSize, useTween } from './util.js';

const fmt = (v) => `${v.toFixed(2)}×`;

/** Rate ratios with 95% intervals on a shared log axis. Intervals grow out from "no change". */
export function Forest({ rows, min = 0.5, max = 2, ticks = [0.5, 0.7, 1, 1.4, 2], caption }) {
  const ref = useRef(null);
  const seen = useSeen(ref);
  const pos = (v) => (100 * Math.log(Math.min(Math.max(v, min), max) / min)) / Math.log(max / min);
  return (
    <figure className="forest" ref={ref} data-seen={seen}>
      <table>
        <caption className="sr">{caption}</caption>
        <thead className="sr">
          <tr>
            <th>Comparison</th>
            <th>Interval</th>
            <th>Rate ratio</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.label} className={r.strong ? 'strong' : undefined} style={{ '--i': i }}>
              <th scope="row">
                {r.label}
                {r.note && <small>{r.note}</small>}
              </th>
              <td className="forest-plot" aria-label={`95% interval ${fmt(r.lo)} to ${fmt(r.hi)}`}>
                {ticks.map((t) => (
                  <i
                    key={t}
                    className={t === 1 ? 'tick one' : 'tick'}
                    style={{ left: `${pos(t)}%` }}
                  />
                ))}
                <span
                  className="ci"
                  style={{
                    left: `${pos(r.lo)}%`,
                    right: `${100 - pos(r.hi)}%`,
                    transformOrigin: `${((pos(1) - pos(r.lo)) / Math.max(pos(r.hi) - pos(r.lo), 0.1)) * 100}% 50%`,
                  }}
                />
                <span className="pt" style={{ left: `${pos(r.rr)}%` }} />
              </td>
              <td className="forest-num">
                <b>{fmt(r.rr)}</b>
                <small>
                  {r.lo.toFixed(2)} to {r.hi.toFixed(2)}
                </small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="forest-axis" aria-hidden="true">
        <div>
          {ticks.map((t) => (
            <span key={t} style={{ left: `${pos(t)}%` }}>
              {t === 1 ? 'no change' : `${t}×`}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

/** Failure rate by days since a return to service. Bins are drawn as the spans they are, not joined into a false line. */
export function HazardCurve({ tube, control, max = 3, min = 0.4 }) {
  const ref = useRef(null);
  const w = useSize(ref);
  const seen = useSeen(ref);
  const [hot, setHot] = useState(null);
  const h = w < 560 ? 320 : 440;
  const m = { l: 44, r: 8, t: 16, b: 46 };
  const clampV = (v) => Math.min(Math.max(v, min), max);
  const flat = [...tube, ...control].flatMap((d) => [d.rr, d.lo, d.hi].map(clampV));
  const v = useTween(seen ? flat : flat.map(() => 1), 900);
  const x = (d) => m.l + ((w - m.l - m.r) * Math.sqrt(d)) / Math.sqrt(61);
  const y = (r) => m.t + ((h - m.t - m.b) * Math.log(max / r)) / Math.log(max / min);
  const at = (i) => v.slice(3 * i, 3 * i + 3);
  const ticks = [0.5, 1, 1.5, 2, 3].filter((t) => t <= max && t >= min);
  const cur = hot !== null && [tube[hot], control[hot]];
  return (
    <div className="hazard" ref={ref}>
      {w === 0 ? (
        <div className="chart-space" />
      ) : (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={`Tube leak rate by days since return, as a multiple of the unit's usual rate. ${tube.map((d) => `Days ${d.from} to ${d.to}: ${fmt(d.rr)}`).join('. ')}.`}
          onPointerLeave={() => setHot(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={m.l}
                x2={w - m.r}
                y1={y(t)}
                y2={y(t)}
                className={t === 1 ? 'grid one' : 'grid'}
              />
              <text x={m.l - 8} y={y(t) + 5} textAnchor="end">
                {t}×
              </text>
            </g>
          ))}
          {control.map((d, i) => {
            const [r, lo, hi] = at(tube.length + i);
            return (
              <g key={`c${d.from}`} className="control">
                <rect
                  x={x(d.from) + 1}
                  width={Math.max(x(d.to + 1) - x(d.from) - 2, 1)}
                  y={y(hi)}
                  height={Math.max(y(lo) - y(hi), 0)}
                />
                <line x1={x(d.from) + 1} x2={x(d.to + 1) - 1} y1={y(r)} y2={y(r)} />
              </g>
            );
          })}
          {tube.map((d, i) => {
            const [r, lo, hi] = at(i);
            return (
              <g key={`t${d.from}`} className={hot === i ? 'tube hot' : 'tube'}>
                <rect
                  x={x(d.from) + 1}
                  width={Math.max(x(d.to + 1) - x(d.from) - 2, 1)}
                  y={y(hi)}
                  height={Math.max(y(lo) - y(hi), 0)}
                />
                <line x1={x(d.from) + 1} x2={x(d.to + 1) - 1} y1={y(r)} y2={y(r)} />
              </g>
            );
          })}
          {[0, 2, 4, 8, 15, 22, 31, 46, 61]
            .filter((d) => w > 560 || [0, 4, 15, 31, 61].includes(d))
            .map((d) => (
              <text
                key={d}
                x={x(d)}
                y={h - 24}
                textAnchor={d === 0 ? 'start' : d === 61 ? 'end' : 'middle'}
              >
                {d === 61 ? '60' : d}
              </text>
            ))}
          <text x={m.l} y={h - 4}>
            Days since the unit came back online
          </text>
          {tube.map((d, i) => (
            <rect
              key={d.from}
              x={x(d.from)}
              width={x(d.to + 1) - x(d.from)}
              y={0}
              height={h - m.b}
              fill="transparent"
              onPointerEnter={() => setHot(i)}
            />
          ))}
        </svg>
      )}
      <p className="chart-read" aria-live="polite">
        {cur ? (
          <>
            Days {cur[0].from} to {cur[0].to}: tube leaks at <b>{fmt(cur[0].rr)}</b> the usual rate
            ({cur[0].lo.toFixed(2)} to {cur[0].hi.toFixed(2)})
            {cur[1] && <>; fuel, water and grid outages at {fmt(cur[1].rr)}</>}.
          </>
        ) : (
          <>
            <i className="sw tubekey" />
            Tube leaks <i className="sw controlkey" />
            Fuel, water and grid outages. 1× is the unit’s own usual rate. Shaded blocks are 95%
            intervals.
          </>
        )}
      </p>
    </div>
  );
}

/** One measure per small chart, sharing the same years. */
export function YearLines({ rows, series, partial }) {
  const ref = useRef(null);
  const seen = useSeen(ref);
  return (
    <div className="years" ref={ref} data-seen={seen}>
      {series.map((s) => {
        const top = Math.max(...rows.map((r) => r[s.key])) * 1.18;
        const pt = (r, i) => [8 + (i * 284) / (rows.length - 1), 122 - (108 * r[s.key]) / top];
        const d = rows
          .map((r, i) =>
            pt(r, i)
              .map((q) => q.toFixed(1))
              .join(','),
          )
          .join(' ');
        const a = rows[0];
        const b = rows[rows.length - 1];
        return (
          <figure key={s.key}>
            <figcaption>{s.label}</figcaption>
            <svg
              viewBox="0 0 300 148"
              role="img"
              aria-label={`${s.label}: ${rows.map((r) => `${r.y}, ${num(r[s.key], s.dp)}${s.unit}`).join('; ')}`}
            >
              <line x1="0" x2="300" y1="122" y2="122" className="grid one" />
              <polyline points={d} pathLength="1" className="draw" />
              {rows.map((r, i) => {
                const [cx, cy] = pt(r, i);
                return (
                  <circle key={r.y} cx={cx} cy={cy} r="4">
                    <title>{`${r.y}: ${num(r[s.key], s.dp)}${s.unit}`}</title>
                  </circle>
                );
              })}
              <text x={pt(a, 0)[0] - 4} y={pt(a, 0)[1] - 12}>
                {num(a[s.key], s.dp)}
                {s.unit}
              </text>
              <text x="296" y={pt(b, rows.length - 1)[1] - 12} textAnchor="end">
                {num(b[s.key], s.dp)}
                {s.unit}
              </text>
              <text x="4" y="142" className="yr">
                {a.y}
              </text>
              <text x="296" y="142" textAnchor="end" className="yr">
                {b.y}
              </text>
            </svg>
          </figure>
        );
      })}
      {partial && <p className="note">{partial}</p>}
    </div>
  );
}
