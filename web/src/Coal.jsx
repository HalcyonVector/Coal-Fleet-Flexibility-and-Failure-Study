import { useEffect, useMemo, useRef, useState } from 'react';
import { Embers, Pile, facets, glowSprite, lumpSprites, rng } from './coal.js';
import {
  CLS,
  getPalette,
  reducedMotion,
  setFire,
  unitName,
  useFire,
  useSize,
  useStill,
} from './util.js';

const rgbOf = (s) => {
  const c = document.createElement('canvas').getContext('2d');
  c.fillStyle = s;
  c.fillRect(0, 0, 1, 1);
  return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
};
const token = (name) =>
  rgbOf(getComputedStyle(document.documentElement).getPropertyValue(name).trim());

export function FireSwitch() {
  const on = useFire();
  if (useStill()) return null;
  return (
    <button type="button" className="textlink fire-switch" onClick={() => setFire(!on)}>
      {on ? 'Pause the fire' : 'Light the fire'}
    </button>
  );
}

/** The fleet as a coal fire: one lump per unit, sized by capacity, burning at its latest weekly load. */
export function FirePile({ site, cells, open }) {
  const { units, weeks } = site;
  const box = useRef(null);
  const canvas = useRef(null);
  const still = useRef(false);
  const api = useRef({});
  const w = useSize(box);
  const h = w < 640 ? 440 : 480;
  const [at, setAt] = useState(null);
  const paused = !useFire();
  const lumps = useMemo(
    () =>
      units
        .map((u, i) => {
          const code = cells[(i + 1) * weeks - 1];
          const heat = u.now ? null : code <= 120 ? Math.min(code, 100) : 25;
          return {
            u,
            heat,
            skip: u.now === 'admin' || (!u.now && code >= 206),
            text: u.now
              ? (CLS[u.now]?.label.toLowerCase() ?? 'off')
              : code <= 120
                ? `${code}% load last week`
                : 'back in service this week',
          };
        })
        .filter((l) => !l.skip),
    [units, cells, weeks],
  );
  still.current = paused;

  useEffect(() => {
    if (!w) return undefined;
    const el = canvas.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = w * dpr;
    el.height = h * dpr;
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { table, steam } = getPalette();
    const white = token('--steam');
    const coal = token('--coal');
    const cold = { economic: token('--off-economic'), planned: token('--off-planned') };
    const rand = rng(7);
    const area = lumps.reduce((a, l) => a + l.u.mw, 0) * Math.PI;
    const k = Math.sqrt((w * h * 0.62 * 0.84) / area);
    // Stopped units go in first, then the fire from its coolest lump to its hottest, so the cold layer shows how much is standing still.
    const items = [...lumps]
      .sort((a, b) => (a.heat ?? -1) - (b.heat ?? -1) || a.u.mw - b.u.mw)
      .map((l, i, all) => {
        const r = Math.sqrt(l.u.mw) * k;
        const x = r + rand() * (w - 2 * r);
        const y = -r - rand() * 60;
        return {
          l,
          r,
          x,
          y,
          px: x,
          py: y - 2,
          rot: rand() * 6.28,
          wait: (i / all.length) * 2.2,
          fl: rand() * 6.28,
          stoke: 0,
          ...lumpSprites(
            r,
            facets(r, rand),
            dpr,
            cold[l.u.now] ?? coal,
            l.heat === null ? null : table[l.heat],
            white,
            table[Math.max(l.heat - 45, 12)],
          ),
        };
      });
    const glows = {};
    const glow = (v) => {
      const b = Math.round(v / 10) * 10;
      glows[b] ??= glowSprite(table[b]);
      return glows[b];
    };
    const mist = glowSprite(white);
    const pile = new Pile(items, w, h);
    const embers = new Embers(table, w < 640 ? 34 : 80);
    let puffs = [];
    const hot = items.filter((p) => p.l.heat > 55);
    const leaking = items.filter((p) => p.l.u.now === 'tube');
    const L = {
      mouse: null,
      pick: null,
      calm: 0,
      settled: false,
      started: 0,
      seen: false,
      last: 0,
    };
    const quiet = reducedMotion();

    const draw = (dt, now) => {
      g.clearRect(0, 0, w, h);
      const lit = quiet ? 1e9 : pile.t - 1.2;
      g.globalCompositeOperation = 'lighter';
      for (const p of items) {
        const e = p.l.heat === null ? 0 : Math.min(Math.max((lit - p.wait * 0.8) / 1.6, 0), 1);
        const near = L.mouse
          ? Math.max(0, 1 - Math.hypot(p.x - L.mouse[0], p.y - L.mouse[1]) / 90)
          : 0;
        p.stoke += (near - p.stoke) * Math.min(dt * 6, 1);
        p.e = e * (0.86 + 0.14 * Math.sin(now / 420 + p.fl) * Math.sin(now / 1130 + p.fl * 3));
        if (e > 0) {
          const s = p.r * (3.1 + p.stoke * 1.6);
          g.globalAlpha = p.e * (p.l.heat / 100) * (0.75 + p.stoke * 0.25);
          g.drawImage(glow(p.l.heat), p.x - s, p.y - s, 2 * s, 2 * s);
        }
      }
      g.globalCompositeOperation = 'source-over';
      for (const p of items) {
        const s = p.size / dpr;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.globalAlpha = 1;
        g.drawImage(p.cold, -s / 2, -s / 2, s, s);
        if (p.hot && p.e > 0) {
          g.globalAlpha = Math.min(p.e * (0.94 + p.stoke * 0.1), 1);
          g.drawImage(p.hot, -s / 2, -s / 2, s, s);
        }
        g.restore();
      }
      // Bloom: the heat of the hottest lumps spills over their neighbours.
      g.globalCompositeOperation = 'lighter';
      for (const p of items)
        if (p.e > 0 && p.l.heat > 60) {
          const s = p.r * (2.1 + p.stoke);
          g.globalAlpha = p.e * ((p.l.heat - 50) / 50) * (0.2 + p.stoke * 0.4);
          g.drawImage(glow(p.l.heat), p.x - s, p.y - s, 2 * s, 2 * s);
        }
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      if (L.pick) {
        g.strokeStyle = steam;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(L.pick.x, L.pick.y, L.pick.r + 4, 0, 7);
        g.stroke();
      }
      if (quiet) return;
      if (lit > 1.5) {
        if (hot.length && Math.random() < dt * (w < 640 ? 9 : 22)) {
          const p = hot[Math.floor(Math.random() * hot.length)];
          if (p.y < h * 0.75) embers.add(p.x, p.y - p.r * 0.5, p.l.heat, 1.5);
        }
        if (leaking.length && Math.random() < dt * 5) {
          const p = leaking[Math.floor(Math.random() * leaking.length)];
          puffs.push({ x: p.x, y: p.y, a: 0, s: Math.random() - 0.5 });
        }
      }
      embers.draw(g, dt);
      puffs = puffs.filter((p) => p.a < 1);
      for (const p of puffs) {
        p.a += dt / 2.6;
        g.globalAlpha = Math.max(0, Math.sin(Math.min(p.a, 1) * 3.14) * 0.8);
        const a = 12 + 34 * p.a;
        g.drawImage(mist, p.x + p.s * 44 * p.a - a, p.y - 140 * p.a - a * 1.3, 2 * a, 2.6 * a);
      }
      g.globalAlpha = 1;
    };
    const advance = (dt) => {
      const m = pile.step(dt);
      L.calm = m < 0.12 ? L.calm + 1 : 0;
      if (L.calm > 40 || pile.t > 9) L.settled = true;
    };
    let raf = 0;
    let visible = false;
    const frame = (now) => {
      const dt = Math.min(Math.max(now - L.last, 0) / 1000, 0.034);
      L.last = now;
      if (!L.settled) {
        advance(dt / 2);
        advance(dt / 2);
      } else pile.t += dt;
      draw(dt, now);
      raf = visible && !still.current ? requestAnimationFrame(frame) : 0;
    };
    const wake = () => {
      if (!quiet && !raf && visible && !still.current) {
        L.last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    if (quiet) {
      while (!L.settled) advance(1 / 120);
      draw(0, 0);
    }
    const io = new IntersectionObserver(
      ([e]) => {
        visible = e.isIntersecting;
        wake();
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    api.current = {
      wake,
      point: (e) => {
        const r = el.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        L.mouse = [x, y];
        let best = null;
        let bd = 18;
        for (const p of items) {
          const d = Math.hypot(p.x - x, p.y - y) - p.r;
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
        L.pick = best;
        setAt(best?.l ?? null);
        if (quiet || !raf) draw(0, 0);
      },
      leave: () => {
        L.mouse = null;
        L.pick = null;
        setAt(null);
        if (quiet || !raf) draw(0, 0);
      },
    };
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [w, h, lumps]);
  useEffect(() => {
    api.current.wake?.();
  }, [paused]);

  const cold = lumps.filter((l) => l.heat === null).length;
  return (
    <figure className="pile">
      <div ref={box}>
        <canvas
          ref={canvas}
          style={w ? { height: h } : undefined}
          role="img"
          aria-label={`A coal fire with one lump for each of ${lumps.length} units. ${lumps.length - cold} are burning, ${cold} are cold at the bottom of the heap. Every unit can also be found by name below.`}
          onPointerMove={(e) => api.current.point?.(e)}
          onPointerDown={(e) => api.current.point?.(e)}
          onPointerLeave={(e) => e.pointerType === 'mouse' && api.current.leave?.()}
          onClick={(e) => e.nativeEvent.pointerType !== 'touch' && at && open(at.u.id)}
        />
      </div>
      <p className="pile-read">
        {at ? (
          <>
            <b>{unitName(at.u)}</b>, {at.u.mw} MW: {at.text}.{' '}
            <button type="button" className="textlink touch-only" onClick={() => open(at.u.id)}>
              Open this unit
            </button>
          </>
        ) : (
          'Each lump is one unit, sized by capacity. Cold lumps at the bottom are stopped; steam marks a tube leak.'
        )}
      </p>
      <FireSwitch />
    </figure>
  );
}

/** A ragged edge of cold coal between two sections. Lumps near the pointer warm up and cool again. */
export function Seam({ seed = 3, flip = false }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const w = useSize(box);
  const h = w < 640 ? 74 : 120;
  useEffect(() => {
    if (!w) return undefined;
    const el = canvas.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = w * dpr;
    el.height = h * dpr;
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { table } = getPalette();
    const coal = token('--coal');
    const white = token('--steam');
    const rand = rng(seed);
    const base = h / 5.2;
    const items = [];
    for (let row = 0; row < 4; row++) {
      for (let x = -base; x < w + base; x += base * (0.95 + rand() * 0.75)) {
        const r = base * (0.62 + rand() * 0.62);
        const y = h - row * base * 1.02 - rand() * base * 0.5;
        if (row === 3 && rand() < 0.55) continue;
        items.push({
          x,
          y,
          r,
          rot: rand() * 6.28,
          heat: 0,
          ...lumpSprites(
            r,
            facets(r, rand),
            dpr,
            coal,
            table[62 + Math.floor(rand() * 30)],
            white,
            table[30],
          ),
        });
      }
    }
    items.sort((a, b) => a.y - b.y);
    let mouse = null;
    let raf = 0;
    let last = 0;
    const draw = (now) => {
      const dt = Math.min(Math.max(now - last, 0) / 1000, 0.05);
      last = now;
      let busy = false;
      g.clearRect(0, 0, w, h);
      g.fillStyle = `rgb(${coal.map((v) => v * 0.6).join(' ')})`;
      g.fillRect(0, h * 0.62, w, h);
      for (const p of items) {
        const t = mouse ? Math.max(0, 1 - Math.hypot(p.x - mouse[0], p.y - mouse[1]) / 110) : 0;
        p.heat += (t - p.heat) * Math.min(dt * (t > p.heat ? 7 : 1.1), 1);
        if (!t && p.heat < 0.01) p.heat = 0;
        else busy = true;
        const s = p.size / dpr;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.drawImage(p.cold, -s / 2, -s / 2, s, s);
        if (p.heat) {
          g.globalAlpha = p.heat;
          g.drawImage(p.hot, -s / 2, -s / 2, s, s);
        }
        g.restore();
      }
      raf = busy ? requestAnimationFrame(draw) : 0;
    };
    draw(0);
    const move = (e) => {
      const r = el.getBoundingClientRect();
      mouse = [e.clientX - r.left, flip ? r.bottom - e.clientY : e.clientY - r.top];
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    };
    const out = () => {
      mouse = null;
    };
    if (!reducedMotion()) {
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', out);
    }
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', out);
    };
  }, [w, h, seed, flip]);
  return (
    <div className={flip ? 'seam flip' : 'seam'} ref={box} aria-hidden="true">
      <canvas ref={canvas} style={w ? { height: h } : undefined} />
    </div>
  );
}

/** Heat coming off the top of the wall: glow and sparks follow the load of the units standing under them. */
export function Radiance({ heats }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const now = useRef(heats);
  const lit = useRef(null);
  const w = useSize(box);
  const h = 230;
  const on = useFire();
  now.current = heats;
  useEffect(() => {
    if (!w) return undefined;
    const el = canvas.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = w * dpr;
    el.height = h * dpr;
    const g = el.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { table } = getPalette();
    const embers = new Embers(table, w < 640 ? 22 : 54);
    const glows = {};
    const quiet = reducedMotion();
    const cur = lit.current ?? (lit.current = Float32Array.from(now.current, () => 0));
    let raf = 0;
    let last = performance.now();
    let visible = true;
    const frame = (t) => {
      const dt = Math.min(Math.max(t - last, 0) / 1000, 0.05);
      last = t;
      g.clearRect(0, 0, w, h);
      const H = now.current;
      const s = (w / H.length) * 2.6;
      g.globalCompositeOperation = 'lighter';
      H.forEach((v, i) => {
        cur[i] += (v / 100 - cur[i]) * (quiet ? 1 : Math.min(dt * 0.9, 1));
        const b = Math.round((cur[i] * 100) / 10) * 10;
        glows[b] ??= glowSprite(table[b]);
        const f = 0.85 + 0.15 * Math.sin(t / 510 + i * 1.7) * Math.sin(t / 1270 + i);
        const tall = (60 + 120 * cur[i]) * f;
        g.globalAlpha = 0.6 * cur[i] ** 1.5;
        g.drawImage(glows[b], (i + 0.5) * (w / H.length) - s, h - tall, 2 * s, 2 * tall);
      });
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      if (quiet) return;
      if (Math.random() < dt * (w < 640 ? 5 : 13)) {
        const i = Math.floor(Math.random() * H.length);
        if (cur[i] > 0.45 && Math.random() < cur[i])
          embers.add(((i + Math.random()) / H.length) * w, h, H[i], 1.3);
      }
      embers.draw(g, dt);
      raf = visible && on ? requestAnimationFrame(frame) : 0;
    };
    raf = requestAnimationFrame(frame);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf && !quiet && on) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
    io.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [w, on]);
  return (
    <div className="radiance" ref={box} aria-hidden="true">
      <canvas ref={canvas} style={{ height: h }} />
    </div>
  );
}
