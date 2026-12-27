import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Puts the site data at the end of the page, after its text. */
const site = {
  name: 'site',
  transformIndexHtml() {
    const file = new URL('./public/data/site.json', import.meta.url);
    if (!existsSync(file))
      throw new Error(
        'web/public/data/site.json is missing. Run python analysis/export_site.py first.',
      );
    return [
      {
        tag: 'script',
        attrs: { type: 'application/json', id: 'site' },
        children: readFileSync(file, 'utf8').replaceAll('<', '\\u003c'),
        injectTo: 'body',
      },
    ];
  },
};

// Relative base, so the build works from any GitHub Pages path.
export default defineConfig({
  base: './',
  plugins: [react(), site],
  ssr: { noExternal: [/^@astryxdesign/, /^@stylexjs/] },
  build: { chunkSizeWarningLimit: 900 },
});
