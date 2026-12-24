import { describe, expect, it } from 'vitest';
import categoriesData from '../data/categories-v4.json';
import { buildGameCategories, validateGameCategories } from '../src/content.js';

describe('treści kategorii v4', () => {
  it('buduje osobne pule łatwych i trudnych słów z metadanymi', () => {
    const categories = buildGameCategories(categoriesData.categories);

    expect(categories.length).toBeGreaterThanOrEqual(3);
    for (const category of categories) {
      expect(category.definition.length).toBeGreaterThan(20);
      expect(category.easyWords.length).toBeGreaterThan(0);
      expect(category.hardWords.length).toBeGreaterThan(0);

      for (const entry of category.easyWords) {
        expect([...entry.word].length).toBeGreaterThanOrEqual(4);
        expect([...entry.word].length).toBeLessThanOrEqual(5);
        expect(entry.partOfSpeech).toBe('rzeczownik');
        expect(entry.definition.length).toBeGreaterThan(20);
      }
      for (const entry of category.hardWords) {
        expect([...entry.word].length).toBeGreaterThanOrEqual(6);
        expect([...entry.word].length).toBeLessThanOrEqual(8);
        expect(entry.partOfSpeech).toBe('rzeczownik');
        expect(entry.definition.length).toBeGreaterThan(20);
      }
    }
  });

  it('nie przepuszcza kategorii bez definicji lub właściwych pul', () => {
    expect(validateGameCategories([
      {
        id: 'bledna',
        name: 'Błędna',
        definition: '',
        easyWords: [],
        hardWords: [],
      },
    ])).toEqual({
      valid: false,
      errors: expect.arrayContaining([
        expect.stringContaining('definicji'),
        expect.stringContaining('łatwych'),
        expect.stringContaining('trudnych'),
      ]),
    });
  });

  it('nie wystawia dawnych nazw etapów w danych użytkowych', () => {
    const serialized = JSON.stringify(buildGameCategories(categoriesData.categories));
    expect(serialized).not.toMatch(/Szkic|Esej|Artykuł|Traktat|blind/i);
  });

  it('każde słowo ma definicję pozwalającą odróżnić je od innych słów kategorii', () => {
    expect(JSON.stringify(categoriesData)).not.toContain('Termin związany z kategorią');
  });

  it('żadne hasło nie powtarza się między kategoriami', () => {
    const words = categoriesData.categories
      .flatMap(category => [...category.easyWords, ...category.hardWords])
      .map(entry => entry.word);
    expect(words.filter((word, index) => words.indexOf(word) !== index)).toEqual([]);
  });

  it('definicja nie zdradza hasła', () => {
    for (const category of categoriesData.categories) {
      for (const entry of [...category.easyWords, ...category.hardWords]) {
        const stem = entry.word.slice(0, Math.max(4, entry.word.length - 2)).toLocaleLowerCase('pl-PL');
        expect(entry.definition.toLocaleLowerCase('pl-PL'), entry.word).not.toContain(stem);
      }
    }
  });
});
