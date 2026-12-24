const PARTS = { r: 'rzeczownik', c: 'czasownik', p: 'przymiotnik', i: 'inna' };

let index = new Map();
let commonWords = [];

function normalize(word) {
  return String(word ?? '').trim().toLocaleLowerCase('pl-PL');
}

/** Wczytuje plik zbudowany przez scripts/build-lexicon.py. */
export function setLexicon(payload) {
  const nextIndex = new Map();
  const diminutives = new Set((payload.diminutives ?? '').split(' ').filter(Boolean));
  const add = groups => Object.entries(groups ?? {}).flatMap(([code, joined]) => {
    const words = joined.split(' ').filter(Boolean);
    for (const word of words) {
      nextIndex.set(word, { part: PARTS[code] ?? null, diminutive: diminutives.has(word) });
    }
    return words;
  });
  const nextCommon = add(payload.common);
  add(payload.rare);
  if (!nextIndex.size) throw new Error('Słownik jest pusty');
  index = nextIndex;
  commonWords = nextCommon;
}

export async function loadLexicon(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Nie udało się wczytać słownika (${response.status})`);
  }
  setLexicon(await response.json());
}

/** Najczęstsze formy: z nich gra losuje słowo gwarantowane w ręce. */
export function getCommonWords() {
  return commonWords;
}

export function getLexiconEntry(word) {
  const surface = normalize(word);
  const found = index.get(surface);
  if (!found) return null;
  return {
    surface,
    analyses: [{
      partOfSpeech: found.part,
      features: found.diminutive ? ['zdrobnienie'] : [],
    }],
  };
}

export function isAcceptedWord(word) {
  return index.has(normalize(word));
}
