import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  publicDir: false,
  server: {
    host: 'localhost',
    port: 8000,
    strictPort: true,
    open: false,
  },
  plugins: [{
    name: 'playground-library-sources',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html
          .replace(/(href=")(?:\.\.\/)?dist\/styles\/(core-css|layout-dock)\.css(?=">)/g, '$1/src/styles/$2.scss')
          .replace(/(src=")(?:\.\.\/)?dist\/scripts\/(my-layout|layout-dock)\.js/g, '$1/src/scripts/$2.js');
      },
    },
  }],
});
