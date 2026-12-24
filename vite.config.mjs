import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const NOT_CACHED = new Set(['_headers', 'og.png']);

/** Wypisuje do sw.js dokładną listę plików, więc gra działa bez sieci. */
function serviceWorker() {
  return {
    name: 'litero-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter(name => !name.endsWith('.html'));
      const copied = readdirSync('public').filter(name => !NOT_CACHED.has(name));
      const files = ['/', ...[...built, ...copied].sort().map(name => `/${name}`)];
      const hash = createHash('sha256').update(JSON.stringify(files));
      for (const name of copied) hash.update(readFileSync(`public/${name}`));
      hash.update(readFileSync('index.html'));
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: readFileSync('src/sw.js', 'utf8')
          .replace('__CACHE__', `litero-${version}-${hash.digest('hex').slice(0, 8)}`)
          .replace('__FILES__', JSON.stringify(files, null, 2)),
      });
    },
  };
}

export default defineConfig({
  build: { rollupOptions: { input: ['index.html', '404.html'] } },
  test: { include: ['tests/**/*.test.js'] },
  plugins: [
    { name: 'litero-version', transformIndexHtml: html => html.replace('%APP_VERSION%', version) },
    serviceWorker(),
  ],
});
