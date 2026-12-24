import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const NOT_CACHED = new Set(['404.html', '_headers', 'og.png', 'sw.js']);

/** Wypisuje do sw.js dokładną listę plików, więc gra działa bez sieci. */
function serviceWorker() {
  return {
    name: 'litero-service-worker',
    apply: 'build',
    // Po zapisie, bo Vite usuwa puste pliki dopiero na końcu, a jeden
    // brakujący adres na liście blokuje całą instalację.
    writeBundle({ dir }) {
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(dir, join(entry.parentPath, entry.name)))
        .filter(name => !NOT_CACHED.has(name)).sort();
      const hash = createHash('sha256');
      for (const name of files) hash.update(name).update(readFileSync(join(dir, name)));
      const urls = ['/', ...files.filter(name => name !== 'index.html').map(name => `/${name}`)];
      writeFileSync(join(dir, 'sw.js'), readFileSync('src/sw.js', 'utf8')
        .replace('__CACHE__', `litero-${version}-${hash.digest('hex').slice(0, 8)}`)
        .replace('__FILES__', JSON.stringify(urls, null, 2)));
    },
  };
}

export default defineConfig({
  // Podgląd ma zwracać 404 za brakujące pliki, tak jak hosting.
  appType: 'mpa',
  build: { rollupOptions: { input: ['index.html', '404.html'] } },
  test: { include: ['tests/**/*.test.js'] },
  plugins: [
    { name: 'litero-version', transformIndexHtml: html => html.replace('%APP_VERSION%', version) },
    serviceWorker(),
  ],
});
