import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

// Relative asset URLs: the demo works at the root of a site and under a project
// path such as https://<user>.github.io/<repo>/ (GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [{
    // Vite writes the stylesheet's link at the end of the head, after the inline scripts:
    // the one that reads the stylesheet's fonts goes back behind it.
    name: 'after-styles',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/\s*(<script data-after-styles>.*?<\/script>)([\s\S]*?)(\s*<\/head>)/, '$2\n  $1$3'),
    },
  }, {
    name: 'demo-loader-styles',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!html.includes('id="demo-loader"')) return html;
        // Let the inline loader paint while the browser fetches Vite's hashed CSS.
        return html
          .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, (_, src) =>
            `<link rel="modulepreload" crossorigin data-demo-entry href="${src}">`)
          .replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, link =>
            link.replace('rel="stylesheet"', 'rel="preload" as="style" data-demo-css') + '<noscript>' + link + '</noscript>');
      },
    },
  }],
  // Agents work in git worktrees under .claude/ (each with its own node_modules):
  // watching them would make the dev server reload and re-optimize for every change there.
  server: { watch: { ignored: ['**/.claude/**'] } },
  // Scan every page and test fixture at start. With build inputs set, Vite would scan only
  // those, and a dependency first met elsewhere (vue in a fixture) would make it re-optimize
  // mid-session and serve chunks with stale hashes (504 Outdated Optimize Dep).
  optimizeDeps: { entries: ['*.html', 'guide/*.html', 'test/fixtures/*.html'] },
  build: {
    target: 'es2022',
    // The demo and the guide's pages.
    rollupOptions: {
      input: Object.fromEntries(['index.html', ...readdirSync('guide').filter((f) => f.endsWith('.html')).map((f) => `guide/${f}`)]
        .map((file) => [file.replace(/\.html$/, '').replace('/', '-'), file])),
    },
    assetsInlineLimit: (file) => file.endsWith('.woff2') ? false : undefined,
  },
});
