import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('src/sw.js', 'utf8')
  .replace('__CACHE__', 'litero-test').replace('__FILES__', '["/"]');

/** Uruchamia service worker z podstawioną siecią i jedną stroną w pamięci. */
async function navigate(fetch, cached = 'z pamięci') {
  const handlers = {};
  const self = {
    addEventListener: (name, handler) => { handlers[name] = handler; },
    location: { origin: 'https://gra.test' },
  };
  const caches = { match: async () => cached };
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch);
  let response;
  handlers.fetch({
    request: { method: 'GET', url: 'https://gra.test/', mode: 'navigate' },
    respondWith: value => { response = value; },
  });
  return response;
}

describe('service worker', () => {
  it('przy awarii serwera i bez sieci daje zapisaną stronę', async () => {
    expect(await navigate(async () => ({ status: 503 }))).toBe('z pamięci');
    expect(await navigate(async () => { throw new TypeError('brak sieci'); })).toBe('z pamięci');
  });

  it('bez kopii oddaje odpowiedź serwera, a sprawny serwer ma pierwszeństwo', async () => {
    expect(await navigate(async () => ({ status: 503 }), null)).toEqual({ status: 503 });
    expect(await navigate(async () => ({ status: 200 }))).toEqual({ status: 200 });
  });
});
