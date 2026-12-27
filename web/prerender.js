// Writes the fleet page's text and tables into dist/index.html, so they show before any script has loaded.
import { readFileSync, writeFileSync } from 'node:fs';
import { render } from './node_modules/.prerender/prerender.js';

const at = (path) => new URL(path, import.meta.url);
const html = readFileSync(at('./dist/index.html'), 'utf8');
const empty = '<div id="root"></div>';
if (!html.includes(empty)) throw new Error('dist/index.html has no empty root to fill');
const site = JSON.parse(readFileSync(at('./dist/data/site.json'), 'utf8'));
const page = render(site, new Uint8Array(readFileSync(at('./dist/data/wall.bin'))));
for (const part of ['<h1', 'id="finding"', 'id="fleet"', 'id="method"', '<footer']) {
  if (!page.includes(part)) throw new Error(`The rendered page is missing ${part}`);
}
writeFileSync(
  at('./dist/index.html'),
  html.replace(empty, () => `<div id="root">${page}</div>`),
);
console.log(`Wrote ${page.length} characters of page into dist/index.html`);
