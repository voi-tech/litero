import { beforeEach, describe, expect, it } from 'vitest';
import {
  PROFILE_BACKUP_KEY,
  PROFILE_KEY,
  RUN_KEY,
  clearRunV4,
  loadProfile,
  loadRunV4,
  runChangedElsewhere,
  saveProfile,
  saveRunV4,
} from '../src/v4-persistence.js';
import categoriesData from '../data/categories-v4.json';
import { buildGameCategories } from '../src/content.js';
import { createEmptyProfile } from '../src/profile.js';
import { beginChallenge, startRun } from '../src/v4-table.js';

const categories = buildGameCategories(categoriesData.categories);
const playing = () => beginChallenge(startRun({ categories, seed: 'test' }), ['kot', 'dom']);
const store = value => localStorage.setItem(RUN_KEY, JSON.stringify(value));

globalThis.localStorage = {
  _data: {},
  getItem(key) { return this._data[key] ?? null; },
  setItem(key, value) { this._data[key] = String(value); },
  removeItem(key) { delete this._data[key]; },
};

beforeEach(() => {
  localStorage._data = {};
});

describe('zapis podejścia v4', () => {
  it('przywraca podejście w tym samym stanie', () => {
    const run = playing();
    saveRunV4(run);
    const { lastPlay, ...restored } = loadRunV4(categories);
    expect(restored).toMatchObject({
      phase: 'playing', hand: run.hand, playsLeft: 5, discardsLeft: 3, seed: 'test',
    });
    expect(restored.challenge).toEqual(run.challenge);
    expect(restored.categories.map(item => item.id)).toEqual(run.categories.map(item => item.id));
  });

  it('odrzuca starszy schemat, śmieci i nieznane kategorie', () => {
    for (const value of [
      { version: 3, phase: 'game', categories: [] },
      { version: 4, phase: 'playing', categories: [{ id: 'nauka' }], hand: ['K'] },
      { ...playing(), categories: [{ id: 'nie-ma-takiej' }] },
      { ...playing(), hand: [] },
      { ...playing(), categoryIndex: 7 },
      { ...playing(), targets: null },
      [], 'tekst', 5, null,
    ]) {
      store(value);
      expect(loadRunV4(categories)).toBeNull();
    }
    localStorage.setItem(RUN_KEY, '{');
    expect(loadRunV4(categories)).toBeNull();
  });

  it('uzupełnia brakujące pola i pomija nieznane karty', () => {
    const { languageCardIds, actionCardIds, completedChallenges, upgrades, ...partial } = playing();
    store({ ...partial, languageCardIds: ['rzeczownik', 'dawna-karta', '__proto__'], ink: 'dużo' });
    expect(loadRunV4(categories)).toMatchObject({
      languageCardIds: ['rzeczownik'], actionCardIds: [], completedChallenges: [], upgrades: [], ink: 0,
    });
  });

  it('bierze treści z danych gry, nie z zapisu', () => {
    const run = playing();
    run.categories = run.categories.map(item => ({ ...item, name: '<img src=x>' }));
    run.challenge = { ...run.challenge, targetScore: 1 };
    store(run);
    const restored = loadRunV4(categories);
    expect(JSON.stringify(restored)).not.toContain('<img');
    expect(restored.challenge.targetScore).toBe(120);
  });

  it('usuwa zapis po zwycięstwie lub porażce', () => {
    saveRunV4(playing());
    expect(localStorage.getItem(RUN_KEY)).toBeTruthy();
    saveRunV4({ ...playing(), phase: 'defeat' });
    expect(localStorage.getItem(RUN_KEY)).toBeNull();
    clearRunV4();
    expect(loadRunV4(categories)).toBeNull();
  });
});

describe('profil v1', () => {
  it('przechowuje Słownik i odblokowania niezależnie od podejścia', () => {
    const profile = createEmptyProfile();
    profile.dictionary.nauka = {
      name: 'Nauka',
      definition: 'Definicja kategorii.',
      words: [],
    };
    saveProfile(profile);

    expect(loadProfile()).toMatchObject({
      version: 1,
      dictionary: { nauka: { name: 'Nauka' } },
      unlockedLetterSetIds: ['standardowy'],
    });
    expect(localStorage.getItem(PROFILE_KEY)).toBeTruthy();
  });

  it('wraca do bezpiecznego profilu po uszkodzonych danych', () => {
    localStorage.setItem(PROFILE_KEY, '{');
    const profile = loadProfile();
    expect(profile.dictionary).toEqual({});
    expect(profile.unlockedCardIds).toHaveLength(8);
  });

  it('odkłada nieczytelny profil, zamiast go nadpisać', () => {
    localStorage.setItem(PROFILE_KEY, '{uszkodzony');
    saveProfile(loadProfile());
    expect(localStorage.getItem(PROFILE_BACKUP_KEY)).toBe('{uszkodzony');
  });

  it('naprawia profil z brakującymi polami i zachowuje resztę', () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({
      version: 1,
      dictionary: { nauka: { name: 'Nauka', definition: 'Opis.' }, zepsuty: null },
      unlockedCardIds: ['hiperbola', 'dawna-karta'],
      highScore: 900,
    }));
    const profile = loadProfile();
    expect(profile.dictionary).toEqual({ nauka: { id: 'nauka', name: 'Nauka', definition: 'Opis.', words: [] } });
    expect(profile.unlockedCardIds).toContain('hiperbola');
    expect(profile.unlockedCardIds).not.toContain('dawna-karta');
    expect(profile.unlockedLetterSetIds).toEqual(['standardowy']);
    expect(profile.highScore).toBe(900);
  });

  it('ze statystyk bierze tylko znane liczniki i pojedyncze litery', () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({
      version: 1,
      stats: { vowelRichWords: 3, obcy: 5, usedPolishLetters: ['Ą', ['Ą'], 'ĄĆ', 'A', 'Ą'] },
    }));
    expect(loadProfile().stats).toEqual({ vowelRichWords: 3, usedPolishLetters: ['Ą'] });
  });

  it('odrzuca etap niezgodny z miejscem w podejściu', () => {
    const run = { ...playing(), discoveries: [] };
    const word = { ...run.categories[0].easyWords[0], categoryId: run.categories[0].id };
    const last = run.categories.length - 1;
    for (const change of [
      { phase: 'word-reveal', challengeIndex: 2, discoveries: [word] },
      { phase: 'category-reveal', challengeIndex: 0 },
      { phase: 'upgrade', challengeIndex: 1 },
      { phase: 'upgrade', challengeIndex: 2, categoryIndex: last },
      { phase: 'shop', challengeIndex: 2, shopContext: 'word' },
      { phase: 'shop', challengeIndex: 0, shopContext: 'category' },
      { phase: 'shop', challengeIndex: 2, categoryIndex: last, shopContext: 'category' },
    ]) {
      store({ ...run, ...change });
      expect(loadRunV4(categories), JSON.stringify(change).slice(0, 80)).toBeNull();
    }
    for (const change of [
      { phase: 'word-reveal', challengeIndex: 1, discoveries: [word] },
      { phase: 'category-reveal', challengeIndex: 2, categoryIndex: last },
      { phase: 'upgrade', challengeIndex: 2 },
      { phase: 'shop', challengeIndex: 1, shopContext: 'word' },
      { phase: 'shop', challengeIndex: 2, shopContext: 'category' },
    ]) {
      store({ ...run, ...change });
      expect(loadRunV4(categories)?.phase).toBe(change.phase);
    }
  });

  it('pomija litery i ustawienia podane jako zagnieżdżone listy', () => {
    store({ ...playing(), hand: ['K', ['O'], 'T'], letterSetId: ['duzy'], difficulty: ['spokojny'] });
    expect(loadRunV4(categories)).toMatchObject({
      hand: ['K', 'T'], letterSetId: 'standardowy', difficulty: 'standardowy',
    });
  });

  it('wykrywa podejście zmienione w innej karcie', () => {
    saveRunV4(playing());
    expect(runChangedElsewhere()).toBe(false);
    store({ ...playing(), playsLeft: 2 });
    expect(runChangedElsewhere()).toBe(true);
    expect(loadRunV4(categories).playsLeft).toBe(2);
    expect(runChangedElsewhere()).toBe(false);
  });

  it('odrzuca zapis z liczbą zagrań podaną jako tekst', () => {
    store({ ...playing(), playsLeft: '3' });
    expect(loadRunV4(categories)).toBeNull();
  });
});
