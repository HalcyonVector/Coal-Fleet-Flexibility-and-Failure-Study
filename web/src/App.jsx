import { startTransition, addTransitionType, ViewTransition, useCallback, useEffect, useRef, useState } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { boilerTheme } from './theme/boiler.js';
import Home from './Home.jsx';
import Unit from './Unit.jsx';
import Footer from './Footer.jsx';

const readHash = () => (window.location.hash.match(/^#\/unit\/([a-z0-9-]+)$/) || [])[1] || null;
const cache = new Map();
const loadUnit = (id) => {
  if (!cache.has(id)) {
    cache.set(id, fetch(`./data/units/${id}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch((e) => { cache.delete(id); throw e; }));
  }
  return cache.get(id);
};

export default function App() {
  const [site, setSite] = useState(null);
  const [cells, setCells] = useState(null);
  const [error, setError] = useState(false);
  const [view, setView] = useState({ id: null, data: null, missing: false });
  const scroll = useRef(0);
  const current = useRef(null);

  useEffect(() => {
    Promise.all([fetch('./data/site.json').then((r) => r.json()), fetch('./data/wall.bin').then((r) => r.arrayBuffer())])
      .then(([s, b]) => { setSite(s); setCells(new Uint8Array(b)); }).catch(() => setError(true));
  }, []);

  // Load the unit first, then switch, so the strip in the list can travel to the new page.
  const go = useCallback(async (id) => {
    let data = null; let missing = false;
    if (id) { try { data = await loadUnit(id); } catch { missing = true; } }
    if (readHash() !== id) return;
    if (!current.current && id) scroll.current = window.scrollY;
    const back = !id;
    current.current = id;
    startTransition(() => {
      addTransitionType(back ? 'nav-back' : 'nav-forward');
      setView({ id, data, missing });
    });
  }, []);

  useEffect(() => {
    const f = () => { const id = readHash(); if (id !== current.current) go(id); };
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    window.addEventListener('hashchange', f);
    f();
    return () => window.removeEventListener('hashchange', f);
  }, [go]);

  const open = useCallback((id) => { window.location.hash = `/unit/${id}`; }, []);

  if (error) {
    return <main className="load-fail"><h1>The fleet record did not load</h1><p>Check your connection, then reload the page.</p></main>;
  }
  if (!site || !cells) return <main className="loading" aria-busy="true"><p>Loading the fleet record…</p></main>;
  const slide = { 'nav-forward': 'nav-forward', 'nav-back': 'nav-back', default: 'none' };
  return (
    <Theme theme={boilerTheme} mode="light">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main').focus(); }}>Skip to content</a>
      {view.id
        ? <ViewTransition key={view.id} enter={slide} exit={slide} default="none"><main id="main" tabIndex={-1}><Unit site={site} {...view} open={open} /></main></ViewTransition>
        : <ViewTransition key="home" enter={slide} exit={slide} default="none"><main id="main" tabIndex={-1}><Home site={site} cells={cells} open={open} restore={scroll.current} /></main></ViewTransition>}
      <Footer site={site} />
    </Theme>
  );
}
