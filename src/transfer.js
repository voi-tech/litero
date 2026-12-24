// Przeniesienie zapisu ze starego adresu (literogame.vercel.app). Strona
// w katalogu przekierowanie/ dokleja zapis do fragmentu adresu, który nie
// trafia na serwer: #zapis=<base64url z JSON {profile, run, highScore}>.
import { findEntry, normalizeProfile, restoreRun } from './v4-persistence.js';

export const TRANSFER_PREFIX = '#zapis=';
export const TRANSFER_KEY = 'litero_przeniesiono';
const MAX_LENGTH = 400_000;

export function decodeTransfer(hash) {
  if (!hash?.startsWith(TRANSFER_PREFIX) || hash.length > MAX_LENGTH) return null;
  try {
    const base64 = hash.slice(TRANSFER_PREFIX.length).replaceAll('-', '+').replaceAll('_', '/');
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/** Dane z linku są obce: teksty Słownika bierzemy z danych gry, nie z linku. */
function trustedDictionary(dictionary, categories) {
  const result = {};
  for (const category of categories) {
    const section = Object.hasOwn(dictionary, category.id) ? dictionary[category.id] : null;
    if (!section) continue;
    result[category.id] = {
      id: category.id,
      name: category.name,
      definition: category.definition,
      words: section.words.map(item => findEntry(categories, item.word, category))
        .filter(Boolean).map(entry => ({ ...entry, categoryId: category.id })),
    };
  }
  return result;
}

const union = (first, second) => [...new Set([...first, ...second])];

/** Suma postępu: nic, co gracz ma już pod nowym adresem, nie znika. */
export function mergeProfiles(local, incoming) {
  const dictionary = { ...incoming.dictionary, ...local.dictionary };
  for (const id of Object.keys(dictionary)) {
    const words = [local, incoming].flatMap(item => item.dictionary[id]?.words ?? []);
    dictionary[id] = {
      ...dictionary[id],
      words: words.filter((entry, index) => (
        words.findIndex(other => other.word === entry.word) === index
      )).slice(0, 2),
    };
  }
  const stats = { ...local.stats };
  for (const [key, value] of Object.entries(incoming.stats)) {
    if (Number.isInteger(value)) stats[key] = Math.max(value, stats[key] ?? 0);
  }
  stats.usedPolishLetters = union(
    local.stats.usedPolishLetters ?? [],
    incoming.stats.usedPolishLetters ?? [],
  );
  const merged = {
    ...local,
    dictionary,
    stats,
    unlockedCardIds: union(local.unlockedCardIds, incoming.unlockedCardIds),
    unlockedLetterSetIds: union(local.unlockedLetterSetIds, incoming.unlockedLetterSetIds),
  };
  const highScore = Math.max(local.highScore ?? 0, incoming.highScore ?? 0);
  if (highScore > 0) merged.highScore = highScore;
  return merged;
}

/**
 * Łączy zapis z linku z lokalnym. Podejście w toku przechodzi tylko wtedy, gdy
 * pod nowym adresem żadnego nie ma i tego samego jeszcze nie przenoszono.
 */
export function importTransfer(hash, { profile, run, seenSeeds, categories }) {
  const data = decodeTransfer(hash);
  if (!data) return null;
  let incoming = normalizeProfile(data.profile);
  const highScore = Number(data.highScore);
  if (incoming) {
    incoming = { ...incoming, dictionary: trustedDictionary(incoming.dictionary, categories) };
  } else if (Number.isInteger(highScore) && highScore > 0) {
    incoming = normalizeProfile({ version: 1, highScore });
  }
  const incomingRun = restoreRun(data.run, categories);
  if (!incoming && !incomingRun) return null;
  const isNew = Boolean(incomingRun) && !seenSeeds.includes(incomingRun.seed);
  const takeRun = isNew && !run;
  return {
    profile: incoming ? mergeProfiles(profile, incoming) : profile,
    run: takeRun ? incomingRun : run,
    runTaken: takeRun,
    runSkipped: isNew && Boolean(run) && run.seed !== incomingRun.seed,
  };
}
