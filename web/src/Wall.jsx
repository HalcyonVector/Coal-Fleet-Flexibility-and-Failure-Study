import { useEffect, useMemo, useRef, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Button } from '@astryxdesign/core/Button';
import { Slider } from '@astryxdesign/core/Slider';
import { FireSwitch, Radiance } from './Coal.jsx';
import { glowSprite } from './coal.js';
import { addDays, codeText, easeOut, getPalette, longDate, monthYear, parseDay, reducedMotion, unitName, useSize } from './util.js';

const ORDERS = {
  load: { label: 'Hardest run', sort: (a, b) => (b.lf ?? 0) - (a.lf ?? 0), ends: ['Runs near full load', 'Mostly idle'] },
  age: { label: 'Oldest', sort: (a, b) => (a.y ?? 9999) - (b.y ?? 9999), ends: ['Built in the 1970s', 'Built this year'] },
  leaks: { label: 'Most leaks', sort: (a, b) => b.lk / Math.max(b.on, 365) - a.lk / Math.max(a.on, 365), ends: ['Leaks most often', 'Never leaked'] },
};
const WEEKS_PER_SECOND = 9;

export default function Wall({ site, cells, open }) {
  const { units, weeks, leaks } = site;
  const n = units.length;
  const box = useRef(null);
  const canvas = useRef(null);
  const date = useRef(null);
  const stats = useRef(null);
  const width = useSize(box);
  const height = width < 640 ? 340 : 470;
  const [order, setOrder] = useState('load');
  const [mode, setMode] = useState('all');
  const [playing, setPlaying] = useState(false);
  const [week, setWeek] = useState(0);
  const [at, setAt] = useState(null);
  const week0 = useMemo(() => parseDay(site.week0), [site]);

  const leakAt = useMemo(() => {
    const m = Array.from({ length: weeks }, () => []);
    leaks.forEach(([u, w]) => w < weeks && m[w].push(u));
    return m;
  }, [leaks, weeks]);

  // One pixel per unit per week. Time rises, so week 0 is the bottom row.
  const fabric = useMemo(() => {
    const { table } = getPalette();
    const c = document.createElement('canvas');
    c.width = n; c.height = weeks;
    const g = c.getContext('2d');
    const img = g.createImageData(n, weeks);
    for (let u = 0; u < n; u++) {
      for (let w = 0; w < weeks; w++) {
        const k = 4 * ((weeks - 1 - w) * n + u);
        const [r, gr, b] = table[cells[u * weeks + w]];
        img.data[k] = r; img.data[k + 1] = gr; img.data[k + 2] = b; img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }, [cells, n, weeks]);

  const slot = useMemo(() => {
    const s = new Float32Array(n);
    units.map((_, i) => i).sort((a, b) => ORDERS[order].sort(units[a], units[b]) || a - b).forEach((u, i) => { s[u] = i; });
    return s;
  }, [order, units, n]);
  const unitAtSlot = useMemo(() => { const a = new Uint16Array(n); slot.forEach((s, u) => { a[s] = u; }); return a; }, [slot, n]);

  const live = useRef({ x: null, lit: 0, week: 0, puffs: [], mode: 'all' });

  useEffect(() => {
    if (!width) return undefined;
    const L = live.current;
    const el = canvas.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = width * dpr; el.height = height * dpr;
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pal = getPalette();
    const mist = glowSprite(pal.steamRgb);
    const tw = width / n;
    const gap = tw * dpr >= 2.4 ? 1 / dpr : 0;
    const still = reducedMotion();
    if (!L.x) L.x = Float32Array.from(slot);
    if (still) { L.lit = 1; }
    const from = Float32Array.from(L.x);
    const moving = !still && from.some((v, i) => v !== slot[i]);
    if (!moving) L.x.set(slot);
    const t0 = performance.now();
    const lit0 = L.lit;
    let last = t0; let raf; let shown = -1; let visible = true;

    const drawAll = (lit) => {
      const front = Math.floor(lit * weeks);
      g.fillStyle = pal.css[255]; g.fillRect(0, 0, width, height);
      if (!front) return;
      const y = height * (1 - front / weeks);
      g.imageSmoothingEnabled = !gap;
      if (moving || gap) {
        for (let u = 0; u < n; u++) g.drawImage(fabric, u, weeks - front, 1, front, L.x[u] * tw, y, tw - gap, height - y);
      } else {
        for (let u = 0; u < n; u++) g.drawImage(fabric, u, weeks - front, 1, front, L.x[u] * tw, y, tw + 0.5, height - y);
      }
      g.fillStyle = pal.steam;
      const mh = height / weeks;
      for (const [u, w] of leaks) if (w < front) g.fillRect(L.x[u] * tw, height - (w + 1) * mh - 1, Math.max(tw - gap, 1.2), 3);
      if (lit < 1) {
        const grad = g.createLinearGradient(0, y - 4, 0, y + 46);
        grad.addColorStop(0, 'transparent'); grad.addColorStop(0.1, pal.css[96]); grad.addColorStop(1, 'transparent');
        g.globalAlpha = 0.75; g.fillStyle = grad; g.fillRect(0, y - 4, width, 50); g.globalAlpha = 1;
      }
    };

    const drawWeek = (wf, dt) => {
      const w = Math.min(Math.floor(wf), weeks - 1);
      const w2 = Math.min(w + 1, weeks - 1);
      const t = wf - w;
      g.fillStyle = pal.css[255]; g.fillRect(0, 0, width, height);
      const full = height * 0.8;
      let sum = 0; let on = 0; let rsd = 0;
      for (let u = 0; u < n; u++) {
        const a = cells[u * weeks + w]; const b = cells[u * weeks + w2];
        if (a === 255) continue;
        const la = a <= 120 ? a : 0; const lb = b <= 120 ? b : 0;
        const v = la + (lb - la) * t;
        const x = L.x[u] * tw;
        if (a <= 120) { sum += a * units[u].mw; on += units[u].mw; } else if (a === 200) rsd++;
        if (a > 120) { g.fillStyle = pal.css[a]; g.fillRect(x, height - 14, Math.max(tw - gap, 0.6), 14); }
        if (v > 1) { const h = (v / 100) * full; g.fillStyle = pal.css[Math.round(v)]; g.fillRect(x, height - h, Math.max(tw - gap, 0.6), h); }
      }
      if (shown !== w) {
        const step = shown >= 0 && w - shown === 1;
        shown = w;
        if (step && !still) leakAt[w].forEach((u) => L.puffs.push({ u, y: height - (Math.min(cells[u * weeks + Math.max(w - 1, 0)], 100) / 100) * full, age: 0, s: Math.random() - 0.5 }));
        if (date.current) date.current.textContent = monthYear(addDays(week0, 7 * w));
        if (stats.current) stats.current.textContent = `Average load ${on ? Math.round(sum / on) : 0}%. ${rsd} units on reserve shutdown. ${leakAt[w].length} tube leaks this week.`;
      }
      if (still || !L.puffs.length) {
        g.fillStyle = pal.steam;
        if (still) leakAt[w].forEach((u) => g.fillRect(L.x[u] * tw - 1, 8, Math.max(tw, 3), 26));
        return;
      }
      g.fillStyle = pal.steam;
      L.puffs = L.puffs.filter((p) => p.age < 1);
      for (const p of L.puffs) {
        p.age += dt / 1.5;
        const e = Math.min(p.age, 1);
        g.globalAlpha = Math.min((1 - e) * 1.2, 0.8);
        const a = 9 + 26 * e;
        g.drawImage(mist, L.x[p.u] * tw + tw / 2 + p.s * 26 * e - a, p.y - 10 - 90 * easeOut(e) - a * 1.4, 2 * a, 2.8 * a);
      }
      g.globalAlpha = 1;
    };

    const frame = (now) => {
      const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1); last = now;
      let busy = false;
      if (moving) {
        const k = Math.min(Math.max(now - t0, 0) / 1100, 1);
        for (let u = 0; u < n; u++) {
          const d = 0.35 * (slot[u] / n);
          const e = easeOut(Math.min(Math.max((k - d) / 0.65, 0), 1));
          L.x[u] = from[u] + (slot[u] - from[u]) * e;
        }
        busy = k < 1;
      }
      if (mode === 'all') {
        if (L.lit < 1) { L.lit = Math.min(lit0 + Math.max(now - t0, 0) / 2600, 1); busy = true; }
        drawAll(L.lit === 1 ? 1 : 1 - (1 - L.lit) ** 2);
      } else {
        if (playing && visible) {
          L.week = Math.min(L.week + dt * WEEKS_PER_SECOND, weeks - 1);
          if (Math.floor(L.week) !== live.week) { live.week = Math.floor(L.week); setWeek(live.week); }
          if (L.week >= weeks - 1) setPlaying(false); else busy = true;
        }
        drawWeek(L.week, dt);
        busy ||= L.puffs.length > 0;
      }
      if (busy && visible) raf = requestAnimationFrame(frame); else raf = 0;
    };
    raf = requestAnimationFrame(frame);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    });
    io.observe(el);
    live.redraw = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [width, height, slot, mode, playing, fabric, cells, leaks, leakAt, n, weeks, units, week0]);

  // Load along the wall in the week on show, in 40 stretches, for the heat above it.
  const top = mode === 'week' ? week : weeks - 1;
  const heats = useMemo(() => Array.from({ length: 40 }, (_, k) => {
    let sum = 0; let c = 0;
    for (let i = Math.floor((k * n) / 40); i < ((k + 1) * n) / 40; i++) { const v = cells[unitAtSlot[i] * weeks + top]; if (v !== 255) { sum += v <= 100 ? v : 0; c++; } }
    return c ? sum / c : 0;
  }), [unitAtSlot, cells, n, weeks, top]);

  const pick = (e) => {
    const r = canvas.current.getBoundingClientRect();
    const s = Math.min(Math.max(Math.floor(((e.clientX - r.left) / r.width) * n), 0), n - 1);
    const w = mode === 'all' ? Math.min(Math.max(weeks - 1 - Math.floor(((e.clientY - r.top) / r.height) * weeks), 0), weeks - 1) : Math.floor(live.current.week);
    setAt({ s, w });
  };
  const key = (e) => {
    const cur = at ?? { s: 0, w: weeks - 1 };
    const big = e.shiftKey ? 10 : 1;
    const d = { ArrowLeft: [-big, 0], ArrowRight: [big, 0], ArrowUp: [0, 4 * big], ArrowDown: [0, -4 * big] }[e.key];
    if (d) { e.preventDefault(); setAt({ s: Math.min(Math.max(cur.s + d[0], 0), n - 1), w: Math.min(Math.max(cur.w + d[1], 0), weeks - 1) }); }
    if (e.key === 'Enter' && at) open(units[unitAtSlot[at.s]].id);
    if (e.key === 'Escape') setAt(null);
  };
  const seek = (w) => { setPlaying(false); setWeek(w); live.current.week = w; live.redraw?.(); };
  const change = (m) => {
    if (m === 'week' && !reducedMotion()) { live.current.week = 0; setWeek(0); setPlaying(true); } else setPlaying(false);
    live.current.puffs = [];
    setMode(m); setAt(null);
  };
  const u = at && units[unitAtSlot[at.s]];
  const w = at && (mode === 'all' ? at.w : week);
  const years = [];
  for (let y = 2020; y <= addDays(week0, weeks * 7).getUTCFullYear(); y++) years.push([y, (Date.UTC(y, 0, 1) - week0) / 6048e5 / weeks]);

  return (
    <figure className="wall" aria-labelledby="wall-title">
      <div className="wall-frame" ref={box}>
        <Radiance heats={heats} />
        <canvas ref={canvas} style={{ height }} tabIndex={0} role="application"
          aria-label={`${n} coal units side by side, ${weeks} weeks from bottom to top, coloured by load. Use the arrow keys to read a unit and Enter to open it.`}
          onPointerMove={pick} onPointerDown={pick} onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
          onClick={(e) => e.nativeEvent.pointerType !== 'touch' && at && open(units[unitAtSlot[at.s]].id)} onKeyDown={key} />
        {mode === 'all' && years.map(([y, k]) => <span key={y} className="wall-year" style={{ bottom: `${k * 100}%` }}>{y}</span>)}
        {mode === 'week' && <div className="wall-clock"><b ref={date} /><span ref={stats} /></div>}
        {at && <i className="wall-cursor" style={{ transform: `translateX(${((at.s + 0.5) / n) * width}px)` }} />}
      </div>
      <div className="wall-ends"><span>{ORDERS[order].ends[0]}</span><span>{ORDERS[order].ends[1]}</span></div>
      <div className="wall-controls">
        <SegmentedControl label="View" value={mode} onChange={change}>
          <SegmentedControlItem value="all" label="Whole record" />
          <SegmentedControlItem value="week" label="Week by week" />
        </SegmentedControl>
        <SegmentedControl label="Order of units, left to right" value={order} onChange={setOrder}>
          {Object.entries(ORDERS).map(([k, o]) => <SegmentedControlItem key={k} value={k} label={o.label} />)}
        </SegmentedControl>
      </div>
      {mode === 'week' && (
        <div className="wall-play">
          <Button variant="primary" label={playing ? 'Pause' : week >= weeks - 1 ? 'Play again' : 'Play'}
            onClick={() => { if (!playing && week >= weeks - 1) { live.current.week = 0; setWeek(0); } setPlaying(!playing); }} />
          <Slider label="Week" isLabelHidden min={0} max={weeks - 1} value={week} onChange={seek} valueDisplay="none"
            formatValue={(v) => longDate(addDays(week0, 7 * v))} width="100%" />
        </div>
      )}
      <div className="wall-note"><p className="wall-read" aria-live="polite">
        {u ? <><b>{unitName(u)}</b>, {u.st}, {u.mw} MW{u.y ? `, built ${u.y}` : ''}. Week of {longDate(addDays(week0, 7 * w))}: {codeText(cells[unitAtSlot[at.s] * weeks + w])}.{' '}
          <button type="button" className="textlink touch-only" onClick={() => open(u.id)}>Open this unit</button></>
          : 'Point at a tube to read it, or click to open that unit’s full record.'}
      </p><FireSwitch /></div>
      <figcaption>
        <span id="wall-title">Each vertical tube is one coal unit; time runs upward from April 2019.</span>
        <Legend />
      </figcaption>
    </figure>
  );
}

export function Legend() {
  return (
    <ul className="legend">
      <li className="legend-heat"><span>0%</span><i /><span>100% load</span></li>
      <li><i className="sw economic" />Reserve shutdown</li>
      <li><i className="sw planned" />Planned work</li>
      <li><i className="sw forced" />Forced out</li>
      <li><i className="sw leak" />Tube leak begins</li>
    </ul>
  );
}
