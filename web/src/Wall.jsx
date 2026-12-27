import { useEffect, useMemo, useRef, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Button } from '@astryxdesign/core/Button';
import { Slider } from '@astryxdesign/core/Slider';
import { FireSwitch, Radiance } from './Coal.jsx';
import { glowSprite } from './coal.js';
import {
  addDays,
  easeOut,
  getPalette,
  longDate,
  monthYear,
  parseDay,
  reducedMotion,
  unitName,
  useFire,
  useSize,
} from './util.js';

const ORDERS = {
  load: {
    label: 'Hardest run',
    sort: (a, b) => (b.lf ?? 0) - (a.lf ?? 0),
    ends: ['Runs near full load', 'Mostly idle'],
  },
  age: {
    label: 'Oldest',
    sort: (a, b) => (a.y ?? 9999) - (b.y ?? 9999),
    ends: ['Built in the 1970s', 'Built this year'],
  },
  leaks: {
    label: 'Most leaks',
    sort: (a, b) => b.lk / Math.max(b.on, 365) - a.lk / Math.max(a.on, 365),
    ends: ['Leaks most often', 'Never leaked'],
  },
};
const WEEKS_PER_SECOND = 9;
const STEP = 8; // weeks in one step up a tube
const VOID = 255;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Output of a group of units as a share of its capacity in weeks a to b. Stopped units count as zero. */
function output(group, units, cells, weeks, a, b) {
  let sum = 0;
  let cap = 0;
  for (const u of group)
    for (let w = a; w < b; w++) {
      const v = cells[u * weeks + w];
      if (v >= 254) continue;
      cap += units[u].mw;
      if (v <= 120) sum += Math.min(v, 100) * units[u].mw;
    }
  return cap ? sum / cap : VOID;
}

export default function Wall({ site, cells, open }) {
  const { units, weeks, leaks } = site;
  const n = units.length;
  const box = useRef(null);
  const canvas = useRef(null);
  const date = useRef(null);
  const stats = useRef(null);
  const width = useSize(box);
  const height = width < 640 ? 360 : 500;
  const tubes = Math.max(Math.round(width / (width < 640 ? 13 : 19)), 12);
  const tw = width / tubes;
  const steps = Math.ceil(weeks / STEP);
  const [order, setOrder] = useState('load');
  const [mode, setMode] = useState('all');
  const [playing, setPlaying] = useState(false);
  const [week, setWeek] = useState(0);
  const [at, setAt] = useState(null);
  const [pinned, setPinned] = useState(false);
  const burning = useFire();
  const week0 = useMemo(() => parseDay(site.week0), [site]);

  const wall = useMemo(() => {
    const ids = units
      .map((_, i) => i)
      .sort((a, b) => ORDERS[order].sort(units[a], units[b]) || a - b);
    const groups = Array.from({ length: tubes }, (_, t) =>
      ids.slice(Math.floor((t * n) / tubes), Math.floor(((t + 1) * n) / tubes)),
    );
    const tubeOf = new Uint16Array(n);
    groups.forEach((g, t) =>
      g.forEach((u) => {
        tubeOf[u] = t;
      }),
    );
    return { groups, tubeOf };
  }, [order, units, n, tubes]);

  const leakAt = useMemo(() => {
    const m = Array.from({ length: weeks }, () => []);
    leaks.forEach(([u, w]) => w < weeks && m[w].push(u));
    return m;
  }, [leaks, weeks]);

  // Weeks with no published reports, drawn as one closed band.
  const missing = useMemo(() => {
    const out = [];
    for (let w = 0; w < weeks; w++) {
      let c = 0;
      for (let u = 0; u < n; u++) c += cells[u * weeks + w] === 254;
      if (c > n / 2) out.push(w);
    }
    return out.length ? [out[0], out[out.length - 1] + 1] : null;
  }, [cells, n, weeks]);

  const live = useRef({ lit: 0, week: 0, puffs: [], picture: null });

  useEffect(() => {
    if (!width) return undefined;
    const L = live.current;
    const el = canvas.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = width * dpr;
    el.height = height * dpr;
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pal = getPalette();
    const mist = glowSprite(pal.steamRgb);
    const still = reducedMotion();
    const yOf = (w) => height * (1 - w / weeks);

    // Round the tubes: dark at both edges, lit a little left of centre.
    const round = (c, top, h) => {
      for (let t = 0; t < tubes; t++) {
        const x = t * tw;
        const s = c.createLinearGradient(x, 0, x + tw, 0);
        s.addColorStop(0, 'rgb(0 0 0 / 0.9)');
        s.addColorStop(0.1, 'rgb(0 0 0 / 0.62)');
        s.addColorStop(0.34, 'rgb(0 0 0 / 0)');
        s.addColorStop(0.5, 'rgb(0 0 0 / 0.04)');
        s.addColorStop(0.86, 'rgb(0 0 0 / 0.6)');
        s.addColorStop(1, 'rgb(0 0 0 / 0.95)');
        c.fillStyle = s;
        c.fillRect(x, top(t), tw + 0.5, h(t));
        c.fillStyle = 'rgb(255 255 255 / 0.13)';
        c.fillRect(x + tw * 0.3, top(t), Math.max(tw * 0.1, 1), h(t));
      }
    };

    const paint = () => {
      const heat = document.createElement('canvas');
      heat.width = tubes;
      heat.height = steps;
      const hg = heat.getContext('2d');
      const img = hg.createImageData(tubes, steps);
      wall.groups.forEach((group, t) => {
        let prev = VOID;
        for (let s = 0; s < steps; s++) {
          let v = output(group, units, cells, weeks, s * STEP, Math.min((s + 1) * STEP, weeks));
          // Under the closed band there is nothing to show; carry the last value so its edges stay clean.
          if (v === VOID && missing && s * STEP >= missing[0] - STEP && s * STEP < missing[1])
            v = prev;
          prev = v;
          img.data.set([...pal.table[Math.round(v)], 255], 4 * ((steps - 1 - s) * tubes + t));
        }
      });
      hg.putImageData(img, 0, 0);
      const c = document.createElement('canvas');
      c.width = el.width;
      c.height = el.height;
      const p = c.getContext('2d');
      p.setTransform(dpr, 0, 0, dpr, 0, 0);
      const full = (height * steps * STEP) / weeks;
      p.imageSmoothingQuality = 'high';
      for (let t = 0; t < tubes; t++)
        p.drawImage(heat, t, 0, 1, steps, t * tw, height - full, tw + 0.5, full);
      round(
        p,
        () => 0,
        () => height,
      );
      // Straps across the wall, one at each new year.
      for (let y = 2020; ; y++) {
        const w = (Date.UTC(y, 0, 1) - week0) / 6048e5;
        if (w > weeks) break;
        p.fillStyle = 'rgb(0 0 0 / 0.5)';
        p.fillRect(0, yOf(w) - 1, width, 3);
        p.fillStyle = 'rgb(255 255 255 / 0.16)';
        p.fillRect(0, yOf(w) - 1, width, 1);
      }
      if (missing) {
        p.fillStyle = pal.css[254];
        p.fillRect(0, yOf(missing[1]), width, yOf(missing[0]) - yOf(missing[1]));
        p.fillStyle = 'rgb(255 255 255 / 0.12)';
        p.fillRect(0, yOf(missing[1]), width, 1);
      }
      return c;
    };

    const old =
      L.picture && L.picture.width === el.width && L.picture.height === el.height && L.wall !== wall
        ? L.picture
        : null;
    if (
      !L.picture ||
      L.wall !== wall ||
      L.picture.width !== el.width ||
      L.picture.height !== el.height
    )
      L.picture = paint();
    L.wall = wall;
    if (still) L.lit = 1;
    const sweep = old && !still && mode === 'all';
    const t0 = performance.now();
    const lit0 = L.lit;
    let last = t0;
    let raf = 0;
    let shown = -1;
    let visible = true;
    const blit = (img, x, y, w, h) => {
      if (w > 0 && h > 0) g.drawImage(img, x * dpr, y * dpr, w * dpr, h * dpr, x, y, w, h);
    };

    const puff = (u, y) =>
      L.puffs.push({ x: (wall.tubeOf[u] + 0.5) * tw, y, age: 0, s: Math.random() - 0.5 });
    const steam = (dt, life) => {
      L.puffs = L.puffs.filter((p) => p.age < 1);
      for (const p of L.puffs) {
        p.age += dt / life;
        const e = Math.min(p.age, 1);
        const a = 10 + 30 * e;
        g.globalAlpha = Math.min(e * 9, 1) * Math.sqrt(1 - e);
        g.drawImage(mist, p.x + p.s * 22 * e - a, p.y - 64 * easeOut(e) - a * 1.4, 2 * a, 2.8 * a);
        if (mode !== 'all') continue;
        g.globalAlpha = Math.max(1 - e * 1.6, 0);
        g.fillStyle = pal.steam;
        g.fillRect(p.x - tw * 0.3, p.y - 1.5, tw * 0.6, 3);
      }
      g.globalAlpha = 1;
    };

    const drawAll = (lit, k, dt, idle) => {
      g.fillStyle = pal.css[VOID];
      g.fillRect(0, 0, width, height);
      const y = height * (1 - lit);
      const edge = sweep ? k * (width + 80) : width;
      blit(L.picture, 0, y, Math.min(edge, width), height - y);
      if (sweep && edge < width) blit(old, edge, y, width - edge, height - y);
      const flare = (x0, y0, x1, y1, x, yy, w, h) => {
        const f = g.createLinearGradient(x0, y0, x1, y1);
        f.addColorStop(0, 'transparent');
        f.addColorStop(0.5, pal.css[92]);
        f.addColorStop(1, 'transparent');
        g.globalAlpha = 0.85;
        g.fillStyle = f;
        g.fillRect(x, yy, w, h);
        g.globalAlpha = 1;
      };
      if (sweep && k < 1) flare(edge - 70, 0, edge + 12, 0, edge - 70, 0, 82, height);
      if (lit < 1) flare(0, y - 12, 0, y + 60, 0, y - 12, width, 72);
      if (L.at) {
        const x = L.at.t * tw;
        g.fillStyle = 'rgb(0 0 0 / 0.42)';
        g.fillRect(0, 0, x, height);
        g.fillRect(x + tw, 0, width - x - tw, height);
        g.fillStyle = pal.steam;
        for (const [u, w] of leaks)
          if (wall.tubeOf[u] === L.at.t) g.fillRect(x + tw * 0.15, yOf(w + 0.5) - 1, tw * 0.7, 2);
      } else if (idle && Math.random() < dt * (width < 640 ? 1.6 : 3.5)) {
        const [u, w] = leaks[Math.floor(Math.random() * leaks.length)];
        puff(u, yOf(w + 0.5));
      }
      if (!L.at) steam(dt, 2.6);
    };

    const drawWeek = (wf, dt) => {
      const w = Math.min(Math.floor(wf), weeks - 1);
      const w2 = Math.min(w + 1, weeks - 1);
      const f = wf - w;
      g.fillStyle = pal.css[VOID];
      g.fillRect(0, 0, width, height);
      const full = height * 0.78;
      const tall = new Float32Array(tubes);
      wall.groups.forEach((group, t) => {
        const a = output(group, units, cells, weeks, w, w + 1);
        const b = output(group, units, cells, weeks, w2, w2 + 1);
        const la = a === VOID ? 0 : a;
        const v = la + ((b === VOID ? 0 : b) - la) * f;
        tall[t] = Math.max((v / 100) * full, 3);
        const x = t * tw;
        const top = height - tall[t];
        const c = g.createLinearGradient(0, top, 0, height);
        c.addColorStop(0, pal.css[Math.round(v)]);
        c.addColorStop(1, pal.css[Math.round(v * 0.62)]);
        g.fillStyle = c;
        g.fillRect(x, top, tw + 0.5, tall[t]);
      });
      round(
        g,
        (t) => height - tall[t],
        (t) => tall[t],
      );
      if (shown !== w) {
        const step = shown >= 0 && w - shown === 1;
        shown = w;
        if (step && !still) leakAt[w].forEach((u) => puff(u, height - tall[wall.tubeOf[u]]));
        let sum = 0;
        let on = 0;
        let rsd = 0;
        let seen = 0;
        for (let u = 0; u < n; u++) {
          const a = cells[u * weeks + w];
          if (a < 254) seen++;
          if (a <= 120) {
            sum += a * units[u].mw;
            on += units[u].mw;
          } else if (a === 200) rsd++;
        }
        if (date.current) date.current.textContent = monthYear(addDays(week0, 7 * w));
        if (stats.current)
          stats.current.textContent = seen
            ? `Average load ${on ? Math.round(sum / on) : 0}%. ${rsd} units on reserve shutdown. ${leakAt[w].length} tube leaks this week.`
            : 'No reports were published this week.';
      }
      if (still) {
        g.fillStyle = pal.steam;
        leakAt[w].forEach((u) =>
          g.fillRect((wall.tubeOf[u] + 0.2) * tw, height - tall[wall.tubeOf[u]] - 12, tw * 0.6, 8),
        );
      } else steam(dt, 1.5);
    };

    const frame = (now) => {
      const dt = clamp((now - last) / 1000, 0, 0.1);
      last = now;
      let busy = false;
      if (mode === 'all') {
        const k = sweep ? clamp((now - t0) / 1300, 0, 1) : 1;
        if (L.lit < 1) L.lit = Math.min(lit0 + Math.max(now - t0, 0) / 2400, 1);
        const idle = !still && burning && L.lit === 1 && k === 1;
        drawAll(1 - (1 - L.lit) ** 2, k * (2 - k), dt, idle);
        busy = L.lit < 1 || k < 1 || (idle && !L.at) || (L.puffs.length > 0 && !L.at);
      } else {
        if (playing && visible) {
          L.week = Math.min(L.week + dt * WEEKS_PER_SECOND, weeks - 1);
          if (Math.floor(L.week) !== L.shown) {
            L.shown = Math.floor(L.week);
            setWeek(L.shown);
          }
          if (L.week >= weeks - 1) setPlaying(false);
          else busy = true;
        }
        drawWeek(L.week, dt);
        busy ||= L.puffs.length > 0;
      }
      raf = busy && visible ? requestAnimationFrame(frame) : 0;
    };
    const wake = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    L.redraw = wake;
    wake();
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) wake();
    });
    io.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [
    width,
    height,
    tubes,
    tw,
    steps,
    wall,
    mode,
    playing,
    burning,
    cells,
    leaks,
    leakAt,
    missing,
    n,
    weeks,
    units,
    week0,
  ]);

  useEffect(() => {
    live.current.at = mode === 'all' ? at : null;
    live.current.redraw?.();
  }, [at, mode, wall]);
  // A new width or order regroups the units, so an old selection no longer means the same tube.
  useEffect(() => {
    setAt(null);
    setPinned(false);
  }, [wall]);

  // Output along the wall in the week on show, in 40 stretches, for the heat above it.
  const top = mode === 'week' ? week : weeks - 1;
  const heats = useMemo(
    () =>
      Array.from({ length: 40 }, (_, k) => {
        const v = output(
          wall.groups[Math.floor((k * tubes) / 40)],
          units,
          cells,
          weeks,
          top,
          top + 1,
        );
        return v === VOID ? 0 : v;
      }),
    [wall, tubes, units, cells, weeks, top],
  );

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return {
      t: clamp(Math.floor(((e.clientX - r.left) / r.width) * tubes), 0, tubes - 1),
      w: clamp(Math.floor((1 - (e.clientY - r.top) / r.height) * weeks), 0, weeks - 1),
    };
  };
  const click = (e) => {
    const p = point(e);
    if (pinned && at?.t === p.t) {
      setPinned(false);
      setAt(null);
    } else {
      setAt(p);
      setPinned(true);
    }
  };
  const key = (e) => {
    const cur = at ?? { t: 0, w: weeks - 1 };
    const big = e.shiftKey ? 10 : 1;
    const d = {
      ArrowLeft: [-big, 0],
      ArrowRight: [big, 0],
      ArrowUp: [0, STEP * big],
      ArrowDown: [0, -STEP * big],
    }[e.key];
    if (d) {
      e.preventDefault();
      setPinned(true);
      setAt({ t: clamp(cur.t + d[0], 0, tubes - 1), w: clamp(cur.w + d[1], 0, weeks - 1) });
    }
    if (e.key === 'Escape') {
      setAt(null);
      setPinned(false);
    }
  };
  const seek = (w) => {
    setPlaying(false);
    setWeek(w);
    live.current.week = w;
    live.current.redraw?.();
  };
  const change = (m) => {
    if (m === 'week' && !reducedMotion()) {
      live.current.week = 0;
      setWeek(0);
      setPlaying(true);
    } else setPlaying(false);
    live.current.puffs = [];
    setMode(m);
    setAt(null);
    setPinned(false);
  };

  const group = at && wall.groups[at.t];
  const s = at && (mode === 'all' ? at.w - (at.w % STEP) : week);
  const e = at && (mode === 'all' ? Math.min(s + STEP, weeks) : s + 1);
  const out = at && output(group, units, cells, weeks, s, e);
  const hits = at ? leaks.filter(([u]) => wall.tubeOf[u] === at.t) : [];
  const now = hits.filter(([, w]) => w >= s && w < e).length;
  const years = [];
  for (let y = 2020; y <= addDays(week0, weeks * 7).getUTCFullYear(); y++)
    years.push([y, (Date.UTC(y, 0, 1) - week0) / 6048e5 / weeks]);
  const each = Math.round(n / tubes);

  return (
    <figure className="wall" aria-labelledby="wall-title">
      <div className="wall-frame" ref={box}>
        <Radiance heats={heats} />
        <canvas
          ref={canvas}
          style={width ? { height } : undefined}
          tabIndex={0}
          role="application"
          aria-label={`${n} coal units${width ? ` in ${tubes} tubes` : ''}, ${weeks} weeks from bottom to top, coloured by output. Use the arrow keys to read a tube; its units are then listed below as links.`}
          onPointerMove={(ev) => !pinned && ev.pointerType === 'mouse' && setAt(point(ev))}
          onPointerLeave={() => !pinned && setAt(null)}
          onClick={click}
          onKeyDown={key}
        />
        {mode === 'all' &&
          years.map(([y, k]) => (
            <span key={y} className="wall-year" style={{ bottom: `${k * 100}%` }}>
              {y}
            </span>
          ))}
        {mode === 'week' && (
          <div className="wall-clock">
            <b ref={date} />
            <span ref={stats} />
          </div>
        )}
      </div>
      <div className="wall-ends">
        <span>{ORDERS[order].ends[0]}</span>
        <span>{ORDERS[order].ends[1]}</span>
      </div>
      <div className="wall-controls">
        <SegmentedControl label="View" value={mode} onChange={change}>
          <SegmentedControlItem value="all" label="Whole record" />
          <SegmentedControlItem value="week" label="Week by week" />
        </SegmentedControl>
        <SegmentedControl label="Order of units, left to right" value={order} onChange={setOrder}>
          {Object.entries(ORDERS).map(([k, o]) => (
            <SegmentedControlItem key={k} value={k} label={o.label} />
          ))}
        </SegmentedControl>
      </div>
      {mode === 'week' && (
        <div className="wall-play">
          <Button
            variant="primary"
            label={playing ? 'Pause' : week >= weeks - 1 ? 'Play again' : 'Play'}
            onClick={() => {
              if (!playing && week >= weeks - 1) {
                live.current.week = 0;
                setWeek(0);
              }
              setPlaying(!playing);
            }}
          />
          <Slider
            label="Week"
            isLabelHidden
            min={0}
            max={weeks - 1}
            value={week}
            onChange={seek}
            valueDisplay="none"
            formatValue={(v) => longDate(addDays(week0, 7 * v))}
            width="100%"
          />
        </div>
      )}
      <div className="wall-note">
        <div className="wall-read" aria-live="polite">
          {at ? (
            <>
              <p>
                {mode === 'all' ? 'Eight weeks' : 'Week'} from {longDate(addDays(week0, 7 * s))}:{' '}
                {out === VOID ? (
                  'no reports or not yet running'
                ) : (
                  <>
                    <b>{Math.round(out)}%</b> of capacity generated, {now} tube{' '}
                    {now === 1 ? 'leak' : 'leaks'}
                  </>
                )}
                . {hits.length} leaks since 2019.
              </p>
              {pinned && (
                <p className="wall-units">
                  {group.map((u) => (
                    <button
                      key={u}
                      type="button"
                      className="textlink"
                      onClick={() => open(units[u].id)}
                    >
                      {unitName(units[u])}
                    </button>
                  ))}
                </p>
              )}
            </>
          ) : (
            <p>Point at a tube to read it. Click or tap to see its units.</p>
          )}
        </div>
        <FireSwitch />
      </div>
      <figcaption>
        <span id="wall-title">
          Each tube is {width ? `about ${each}` : 'a few'} coal units that sit together in this
          order. Time runs upward from April 2019; the closed band in 2020 is missing reports.
        </span>
        <ul className="legend">
          <li className="legend-heat">
            <span>0%</span>
            <i />
            <span>100% of capacity generated</span>
          </li>
          <li>
            <i className="sw leak" />
            Steam: a recorded tube leak
          </li>
        </ul>
      </figcaption>
    </figure>
  );
}

export function Legend({ marks = true }) {
  return (
    <ul className="legend">
      <li className="legend-heat">
        <span>0%</span>
        <i />
        <span>100% load</span>
      </li>
      <li>
        <i className="sw economic" />
        Reserve shutdown
      </li>
      <li>
        <i className="sw planned" />
        Planned work
      </li>
      <li>
        <i className="sw forced" />
        Forced out
      </li>
      {marks && (
        <li>
          <i className="sw leak" />
          Tube leak begins
        </li>
      )}
    </ul>
  );
}
