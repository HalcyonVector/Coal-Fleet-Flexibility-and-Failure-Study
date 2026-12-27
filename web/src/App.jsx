import {
  startTransition,
  addTransitionType,
  ViewTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { boilerTheme } from './theme/boiler.js';
import Home from './Home.jsx';
import Unit from './Unit.jsx';
import Footer from './Footer.jsx';

export const readHash = () =>
  (window.location.hash.match(/^#\/unit\/([a-z0-9-]+)$/) || [])[1] || null;
const cache = new Map();
export const loadUnit = (id) => {
  if (!cache.has(id)) {
    cache.set(
      id,
      fetch(`./data/units/${id}.json`)
        .then((r) => {
          if (!r.ok) throw new Error(r.status);
          return r.json();
        })
        .catch((e) => {
          cache.delete(id);
          throw e;
        }),
    );
  }
  return cache.get(id);
};

/** `start` is the view the page opens on: the fleet, unless the address names a unit. */
export default function App({ site, cells, start = { id: null, data: null, missing: false } }) {
  const [view, setView] = useState(start);
  // Where to return to on the fleet page. Null on opening it, so the reader's own place is kept.
  const scroll = useRef(start.id ? 0 : null);
  const current = useRef(start.id);

  // Load the unit first, then switch, so the strip in the list can travel to the new page.
  const go = useCallback(async (id) => {
    let data = null;
    let missing = false;
    if (id) {
      try {
        data = await loadUnit(id);
      } catch {
        missing = true;
      }
    }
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
    const f = () => {
      const id = readHash();
      if (id !== current.current) go(id);
    };
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    window.addEventListener('hashchange', f);
    f();
    return () => window.removeEventListener('hashchange', f);
  }, [go]);

  const open = useCallback((id) => {
    window.location.hash = `/unit/${id}`;
  }, []);

  const slide = { 'nav-forward': 'nav-forward', 'nav-back': 'nav-back', default: 'none' };
  return (
    <Theme theme={boilerTheme} mode="light">
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main').focus();
        }}
      >
        Skip to content
      </a>
      {view.id ? (
        <ViewTransition key={view.id} enter={slide} exit={slide} default="none">
          <main id="main" tabIndex={-1}>
            <Unit site={site} {...view} open={open} />
          </main>
        </ViewTransition>
      ) : (
        <ViewTransition key="home" enter={slide} exit={slide} default="none">
          <main id="main" tabIndex={-1}>
            <Home site={site} cells={cells} open={open} restore={scroll.current} />
          </main>
        </ViewTransition>
      )}
      <Footer site={site} />
    </Theme>
  );
}
