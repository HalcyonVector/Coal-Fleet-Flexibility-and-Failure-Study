import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@fontsource/khand/latin-500.css';
import '@fontsource/khand/latin-600.css';
import '@fontsource/hind/latin-400.css';
import '@fontsource/hind/latin-600.css';
import './theme/boiler.css';
import './page.css';
import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App, { loadUnit, readHash } from './App.jsx';

const root = document.getElementById('root');
const site = JSON.parse(document.getElementById('site').textContent);

async function loadCells() {
  const r = await fetch('./data/wall.bin');
  if (!r.ok) throw new Error(r.status);
  return new Uint8Array(await r.arrayBuffer());
}

try {
  const id = readHash();
  const [cells, data] = await Promise.all([loadCells(), id && loadUnit(id).catch(() => null)]);
  if (id)
    flushSync(() =>
      createRoot(root).render(
        <App site={site} cells={cells} start={{ id, data, missing: !data }} />,
      ),
    );
  // The published page already holds the fleet view. The development server sends an empty one.
  else if (root.hasChildNodes()) hydrateRoot(root, <App site={site} cells={cells} />);
  else createRoot(root).render(<App site={site} cells={cells} />);
} catch (e) {
  console.error(e);
  const note = document.createElement('p');
  note.className = 'load-note';
  note.role = 'alert';
  note.textContent =
    'The weekly record did not load, so the drawings are missing. Reload the page to try again.';
  root.prepend(note);
}
document.documentElement.classList.remove('elsewhere');
