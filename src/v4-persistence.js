import { ACTION_CARDS, LANGUAGE_CARDS } from './language-cards.js';
import { LETTER_SETS } from './letter-sets.js';
import {
  DEFAULT_SKIP_EFFECTS,
  UPGRADES,
  buildChallenge,
  nextKind,
  upgradeOfferFor,
} from './litero-v4.js';
import { createEmptyProfile } from './profile.js';
import { ACTION_LIMIT, LANGUAGE_LIMIT } from './v4-shop.js';
import { LETTER_VALUES } from './v4-scoring.js';
import { DIFFICULTIES } from './v4-table.js';

export const RUN_KEY = 'litero_run_v4';
export const PROFILE_KEY = 'litero_profile_v1';
export const PROFILE_BACKUP_KEY = `${PROFILE_KEY}.nieczytelny`;

const ACTIVE_PHASES = new Set([
  'definition-select',
  'playing',
  'word-reveal',
  'shop',
  'upgrade',
  'category-reveal',
]);
const STAT_KEYS = ['vowelRichWords', 'consonantRichWords', 'eightLetterWords', 'diminutivesPlayed'];
// Hasła poprawione po wydaniu 4.0.0: stare zapisy trafiają na nową formę.
const RENAMED_WORDS = { MAZURKA: 'MAZUREK' };

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const list = value => (Array.isArray(value) ? value : []);
const int = (value, max, fallback = 0) => (
  Number.isInteger(value) && value >= 0 ? Math.min(value, max) : fallback
);
const has = (items, id) => typeof id === 'string' && Object.hasOwn(items, id);
const known = (ids, items, limit = Infinity) => list(ids).filter(id => has(items, id)).slice(0, limit);

/** Hasło z danych gry; szuka najpierw w kategorii, potem we wszystkich. */
export function findEntry(categories, word, category = null) {
  const wanted = RENAMED_WORDS[word] ?? word;
  for (const item of [category, ...categories]) {
    const found = item && [...item.easyWords, ...item.hardWords].find(entry => entry.word === wanted);
    if (found) return found;
  }
  return null;
}

function restoreCategories(raw, all) {
  const result = list(raw.categories).map(saved => {
    const category = all.find(item => item.id === saved?.id);
    const easy = category && findEntry(all, saved.easyWords?.[0]?.word, category);
    const hard = category && findEntry(all, saved.hardWords?.[0]?.word, category);
    return easy && hard ? { ...category, easyWords: [easy], hardWords: [hard] } : null;
  });
  return result.length && result.length <= 3 && result.every(Boolean) ? result : null;
}

function restoreShop(shop) {
  if (!isObject(shop)) return null;
  const offers = list(shop.offers).slice(0, 3).map(offer => {
    const items = offer?.type === 'language' ? LANGUAGE_CARDS : offer?.type === 'action' ? ACTION_CARDS : {};
    const id = offer?.item?.id;
    return has(items, id) ? { type: offer.type, item: items[id] } : null;
  }).filter(Boolean);
  return { offers, rerolls: int(shop.rerolls, 999), rerollCost: 2 };
}

/** Czy etap pasuje do miejsca w podejściu; inaczej następny krok by się wywrócił. */
function phaseFits({ phase, challengeIndex, categoryIndex, shopContext }, categoryCount) {
  const final = challengeIndex === 2;
  const hasNextCategory = categoryIndex < categoryCount - 1;
  switch (phase) {
    case 'word-reveal': return !final;
    case 'category-reveal': return final;
    case 'upgrade': return final && hasNextCategory;
    case 'shop': return shopContext === 'category' ? final && hasNextCategory : !final;
    default: return true;
  }
}

/**
 * Odbudowuje podejście z zapisu. Z zapisu brane są tylko liczby i identyfikatory,
 * a treści zawsze z danych gry, więc uszkodzony, stary albo podrobiony zapis
 * nie wywraca gry ani nie podstawia tekstu. Zwraca null, gdy nie da się go użyć.
 */
export function restoreRun(raw, all) {
  if (!isObject(raw) || raw.version !== 4 || !ACTIVE_PHASES.has(raw.phase)) return null;
  const categories = restoreCategories(raw, all);
  if (!categories || !(Number.isInteger(raw.categoryIndex) && categories[raw.categoryIndex])) return null;
  const kind = nextKind(raw.challengeIndex);
  if (!kind || !phaseFits(raw, categories.length)) return null;
  const targets = {};
  for (const name of ['easy', 'hard', 'category']) {
    const values = list(raw.targets?.[name]).slice(0, 3);
    if (!values.length || !values.every(value => Number.isInteger(value) && value > 0)) return null;
    targets[name] = values;
  }
  const hand = known(raw.hand, LETTER_VALUES, 24);
  if (raw.phase === 'playing' && (!hand.length || !int(raw.playsLeft, 50))) return null;

  const discoveries = list(raw.discoveries).map(item => {
    const category = categories.find(entry => entry.id === item?.categoryId);
    const entry = category && findEntry(all, item.word, category);
    return entry ? { ...entry, categoryId: category.id } : null;
  }).filter(Boolean);
  if (raw.phase === 'word-reveal' && !discoveries.length) return null;

  const run = {
    version: 4,
    phase: raw.phase,
    mode: raw.mode === 'daily' ? 'daily' : 'normal',
    difficulty: has(DIFFICULTIES, raw.difficulty) ? raw.difficulty : 'standardowy',
    seed: String(raw.seed ?? '').slice(0, 80),
    categories,
    targets,
    categoryIndex: raw.categoryIndex,
    challengeIndex: raw.challengeIndex,
    completedChallenges: list(raw.completedChallenges).filter(isObject).slice(0, 9).map(item => ({
      kind: ['easy', 'hard', 'category'].includes(item.kind) ? item.kind : 'easy',
      skipped: item.skipped === true,
      discovered: item.discovered === true,
      score: int(item.score, 1e7),
    })),
    discoveries,
    pendingEffects: list(raw.pendingEffects).slice(0, 6)
      .map(effect => Object.values(DEFAULT_SKIP_EFFECTS).find(item => item.id === effect?.id))
      .filter(Boolean),
    runningScore: int(raw.runningScore, 1e7),
    playsLeft: int(raw.playsLeft, 50),
    discardsLeft: int(raw.discardsLeft, 50),
    handSize: Math.max(4, int(raw.handSize, 16, 8)),
    hand,
    categoryWon: raw.categoryWon === true,
    upgrades: known(raw.upgrades, Object.fromEntries(UPGRADES.map(item => [item.id, item])), 2),
    upgradeOffer: [],
    ink: int(raw.ink, 9999),
    lastReward: int(raw.lastReward, 999),
    letterSetId: has(LETTER_SETS, raw.letterSetId) ? raw.letterSetId : 'standardowy',
    languageCardIds: [...new Set(known(raw.languageCardIds, LANGUAGE_CARDS))].slice(0, LANGUAGE_LIMIT),
    actionCardIds: known(raw.actionCardIds, ACTION_CARDS, ACTION_LIMIT),
    previousWord: /^[A-ZĄĆĘŁŃÓŚŹŻ]{2,8}$/u.test(raw.previousWord ?? '') ? String(raw.previousWord) : null,
    aliterationStreak: int(raw.aliterationStreak, 999),
    maxWordLengthInCategory: int(raw.maxWordLengthInCategory, 8),
    wordsPlayedInChallenge: int(raw.wordsPlayedInChallenge, 999),
    drawCount: int(raw.drawCount, 9999),
    doubleNext: raw.doubleNext === true,
    committedCategoryIds: known(
      raw.committedCategoryIds,
      Object.fromEntries(categories.map(item => [item.id, item])),
    ),
    shopContext: raw.shopContext === 'category' ? 'category' : raw.phase === 'shop' ? 'word' : null,
    shop: restoreShop(raw.shop),
    lastPlay: null,
  };
  if (run.phase === 'upgrade') run.upgradeOffer = upgradeOfferFor(run);
  run.challenge = buildChallenge(run, kind);
  return run;
}

// Ostatni stan pamięci znany tej karcie: inny oznacza grę w drugiej karcie.
let seenRun = null;
// Podejście, którego nie dało się zapisać; żyje do zamknięcia karty.
let unsavedRun = null;

/** Zwraca false, gdy przeglądarka nie pozwoliła zapisać. */
export function saveRunV4(run) {
  if (!run || !ACTIVE_PHASES.has(run.phase)) return clearRunV4();
  const raw = JSON.stringify(run);
  try {
    localStorage.setItem(RUN_KEY, raw);
    seenRun = raw;
    unsavedRun = null;
    return true;
  } catch {
    unsavedRun = raw;
    return false;
  }
}

export function loadRunV4(categories) {
  try {
    if (!unsavedRun) seenRun = localStorage.getItem(RUN_KEY);
    return restoreRun(JSON.parse(unsavedRun ?? seenRun ?? 'null'), categories);
  } catch {
    return null;
  }
}

export function clearRunV4() {
  unsavedRun = null;
  try {
    localStorage.removeItem(RUN_KEY);
    seenRun = null;
    return true;
  } catch {
    return false;
  }
}

/** Porzuca niezapisany stan, gdy nowsze podejście jest w innej karcie. */
export function forgetUnsavedRun() {
  unsavedRun = null;
}

/** Czy inna karta zmieniła podejście, odkąd ta je ostatnio czytała lub zapisała. */
export function runChangedElsewhere() {
  try {
    return localStorage.getItem(RUN_KEY) !== seenRun;
  } catch {
    return false;
  }
}

/** Zwraca false, gdy przeglądarka nie pozwoliła zapisać. */
export function saveProfile(profile) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

/** Uzupełnia brakujące pola i odrzuca uszkodzone, zamiast gubić cały profil. */
export function normalizeProfile(raw) {
  const empty = createEmptyProfile();
  if (!isObject(raw) || raw.version !== 1) return null;
  const dictionary = {};
  for (const [id, section] of Object.entries(isObject(raw.dictionary) ? raw.dictionary : {})) {
    if (!isObject(section) || typeof section.name !== 'string') continue;
    dictionary[id] = {
      id,
      name: section.name,
      definition: String(section.definition ?? ''),
      words: list(section.words).filter(item => typeof item?.word === 'string').slice(0, 2),
    };
  }
  const stats = {};
  for (const key of STAT_KEYS) {
    if (Number.isInteger(raw.stats?.[key])) stats[key] = int(raw.stats[key], 1e6);
  }
  stats.usedPolishLetters = [...new Set(list(raw.stats?.usedPolishLetters)
    .filter(letter => /^[ĄĆĘŁŃÓŚŹŻ]$/u.test(letter) && typeof letter === 'string'))];
  const profile = {
    version: 1,
    dictionary,
    unlockedCardIds: [...new Set([...empty.unlockedCardIds, ...known(raw.unlockedCardIds, LANGUAGE_CARDS)])],
    unlockedLetterSetIds: [...new Set(['standardowy', ...known(raw.unlockedLetterSetIds, LETTER_SETS)])],
    stats,
  };
  if (int(raw.highScore, 1e9) > 0) profile.highScore = int(raw.highScore, 1e9);
  return profile;
}

function legacyHighScore(profile) {
  try {
    const highScore = int(Number(localStorage.getItem('litero_highscore')), 1e9);
    if (highScore > 0) profile.highScore = highScore;
  } catch {
    // Brak dostępu do starego rekordu.
  }
  return profile;
}

export function loadProfile() {
  let raw = null;
  try {
    raw = localStorage.getItem(PROFILE_KEY);
  } catch {
    return createEmptyProfile();
  }
  if (!raw) return legacyHighScore(createEmptyProfile());
  let profile = null;
  try {
    profile = normalizeProfile(JSON.parse(raw));
  } catch {
    // Niżej: kopia nieczytelnego zapisu i czysty profil.
  }
  if (profile) return profile;
  try {
    // Następny zapis nadpisałby jedyną kopię, więc odkładamy ją obok.
    localStorage.setItem(PROFILE_BACKUP_KEY, raw);
  } catch {
    // Brak miejsca: gra działa dalej na czystym profilu.
  }
  return legacyHighScore(createEmptyProfile());
}
