import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

export const REPO = 'https://github.com/HalcyonVector/Coal-Fleet-Flexibility-and-Failure-Study';
export const CLS = {
  tube: { label: 'Boiler tube leak', code: 202 },
  mechanical: { label: 'Boiler or turbine fault', code: 203 },
  electrical: { label: 'Electrical fault', code: 204 },
  external: { label: 'Fuel, water or grid', code: 205 },
  economic: { label: 'Reserve shutdown', code: 200 },
  planned: { label: 'Planned maintenance', code: 201 },
};
export const CLASS_KEYS = Object.keys(CLS);

const DAY = 864e5;
export const parseDay = (s) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
export const addDays = (d, n) => new Date(d.getTime() + n * DAY);
export const daysBetween = (a, b) => Math.round((b - a) / DAY);
const f = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o });
const LONG = f({ day: 'numeric', month: 'long', year: 'numeric' });
const SHORT = f({ day: 'numeric', month: 'short', year: 'numeric' });
const MONTH = f({ month: 'long', year: 'numeric' });
export const longDate = (d) => LONG.format(d);
export const shortDate = (d) => SHORT.format(d);
export const monthYear = (d) => MONTH.format(d);
export const num = (n, dp = 0) =>
  Number(n).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const pct = (rr) => `${Math.abs(Math.round((rr - 1) * 100))}%`;
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const unitName = (u) => `${u.s} ${u.u}`;
export const sentence = (s) => {
  const t = s
    .toLowerCase()
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\bi\.d\./g, 'I.D.')
    .replace(/\brsd\b/g, 'RSD')
    .replace(/\btube lkg\. at low temp\. superheater zone/, 'low temperature superheater tube leak')
    .replace(/promlems/, 'problems')
    .replace(/transormer/, 'transformer')
    .replace(/misc?llaneous/, 'miscellaneous')
    .replace(/vaccum/, 'vacuum');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function decode(b64) {
  const s = atob(b64);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

// Colours are declared once in page.css; canvases read them from there.
const HEAT_STOPS = [0, 30, 50, 65, 80, 100];
let palette;
export function getPalette() {
  if (palette) return palette;
  const css = getComputedStyle(document.documentElement);
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgb = (name) => {
    c.fillStyle = css.getPropertyValue(name).trim();
    c.fillRect(0, 0, 1, 1);
    return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  const stops = HEAT_STOPS.map((_, i) => rgb(`--heat-${i}`));
  const table = new Array(256).fill(rgb('--wall-void'));
  for (let v = 0; v <= 120; v++) {
    const x = Math.min(v, 100);
    let k = HEAT_STOPS.findIndex((s) => s >= x);
    if (k < 1) k = 1;
    const t = (x - HEAT_STOPS[k - 1]) / (HEAT_STOPS[k] - HEAT_STOPS[k - 1]);
    table[v] = stops[k].map((b, i) => Math.round(stops[k - 1][i] + (b - stops[k - 1][i]) * t));
  }
  table[200] = rgb('--off-economic');
  table[201] = rgb('--off-planned');
  for (const k of [202, 203, 204, 205, 206]) table[k] = rgb('--off-forced');
  table[254] = rgb('--wall-missing');
  palette = {
    table,
    css: table.map((x) => `rgb(${x.join(' ')})`),
    steam: css.getPropertyValue('--steam').trim(),
    steamRgb: rgb('--steam'),
  };
  return palette;
}

export const codeText = (v) =>
  v <= 120
    ? `${v}% load`
    : {
        200: 'reserve shutdown',
        201: 'planned maintenance',
        202: 'out, boiler tube leak',
        203: 'out, boiler or turbine fault',
        204: 'out, electrical fault',
        205: 'out, fuel, water or grid',
        206: 'not in service',
        254: 'no report',
        255: 'not in service',
      }[v] || 'off';

const never = () => () => {};
/** False in the built page and while the browser takes it over, then true. For anything that reads colours from the page. */
export const useDrawn = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
export const useStill = () => useSyncExternalStore(never, reducedMotion, () => false);

/** Width of an element, or 0 in the built page, where nothing can be measured. */
export function useSize(ref) {
  const [w, setW] = useState(0);
  // Measured before the first paint, so nothing jumps and a page transition sees the finished layout.
  useLayoutEffect(() => {
    setW(Math.round(ref.current.getBoundingClientRect().width));
    const o = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, [ref]);
  return w;
}

/** True once the element has come into view. Content is already laid out; only the drawing-in waits. */
export function useSeen(ref, margin = '-15%') {
  const still = useStill();
  const [come, set] = useState(false);
  const seen = still || come;
  useEffect(() => {
    if (seen) return undefined;
    const o = new IntersectionObserver(([e]) => e.isIntersecting && set(true), {
      rootMargin: `0px 0px ${margin} 0px`,
    });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [seen, ref, margin]);
  return seen;
}

// One switch stops every looping flame on the page.
let burning = true;
const watchers = new Set();
export const useFire = () =>
  useSyncExternalStore(
    (f) => {
      watchers.add(f);
      return () => watchers.delete(f);
    },
    () => burning,
    () => true,
  );
export const setFire = (v) => {
  burning = v;
  watchers.forEach((f) => f());
};

export const easeOut = (t) => 1 - (1 - t) ** 4;

/** Tween an array of numbers to its new value. */
export function useTween(target, ms = 650) {
  const [now, set] = useState(target);
  const from = useRef(target);
  const key = target.join();
  useEffect(() => {
    if (reducedMotion()) {
      from.current = target;
      set(target);
      return undefined;
    }
    const a = from.current.length === target.length ? from.current : target;
    let raf;
    const t0 = performance.now();
    const step = (t) => {
      const e = easeOut(Math.min(Math.max((t - t0) / ms, 0), 1));
      const v = target.map((b, i) => a[i] + (b - a[i]) * e);
      from.current = v;
      set(v);
      if (e < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [key, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return now;
}
