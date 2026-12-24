import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import categoriesData from '../data/categories-v4.json';
import {
  getCommonWords,
  getLexiconEntry,
  isAcceptedWord,
  setLexicon,
} from '../src/lexicon.js';

const payload = JSON.parse(readFileSync('data/lexicon.json', 'utf8'));
const allWords = [payload.common, payload.rare]
  .flatMap(groups => Object.values(groups)).flatMap(words => words.split(' '));

describe('słownik gry', () => {
  beforeAll(() => setLexicon(payload));

  it('podaje źródła i licencje', () => {
    expect(payload.license).toContain('BSD');
    expect(payload.sourceLinks).toEqual(expect.arrayContaining([
      'https://morfeusz.sgjp.pl/doc/license/',
      'https://github.com/rspeer/wordfreq/',
    ]));
    expect(payload.notice).toContain('THIRD_PARTY_NOTICES.md');
  });

  it('ma tylko polskie formy długości 2-8, bez powtórzeń', () => {
    expect(allWords.length).toBeGreaterThan(100_000);
    expect(allWords.filter(word => !/^[a-ząćęłńóśźż]{2,8}$/u.test(word))).toEqual([]);
    expect(new Set(allWords).size).toBe(allWords.length);
    expect(getCommonWords()).toHaveLength(20_000);
  });

  it('przyjmuje wszystkie hasła kategorii', () => {
    const targets = categoriesData.categories
      .flatMap(category => [...category.easyWords, ...category.hardWords])
      .map(entry => entry.word);
    expect(targets.filter(word => !isAcceptedWord(word))).toEqual([]);
  });

  it('przyjmuje zwykłe polskie słowa', () => {
    const words = ['byk', 'byki', 'kot', 'tok', 'jeż', 'pszczoła', 'łyżka', 'gęś', 'bocian', 'źrebię', 'żółw', 'ćma'];
    expect(words.filter(word => !isAcceptedWord(word))).toEqual([]);
  });

  it('odrzuca obce ciągi, skróty i słowa bez polskich znaków', () => {
    const words = ['the', 'fbi', 'bb', 'panstwa', 'and', 'you'];
    expect(words.filter(isAcceptedWord)).toEqual([]);
  });

  it('pomija formy nieodpowiednie dla rodzinnej gry 10+', () => {
    const words = ['porno', 'seks', 'seksu', 'gwałt', 'gwałtu', 'kurwa', 'jebać', 'chuj', 'dupa', 'cipa', 'dziwka', 'pedał', 'sperma'];
    expect(words.filter(isAcceptedWord)).toEqual([]);
  });

  it('nie uznaje zwykłych słów za zdrobnienia', () => {
    const isDiminutive = word => getLexiconEntry(word).analyses[0].features.includes('zdrobnienie');
    expect(['kotek', 'domek', 'kwiatek'].every(isDiminutive)).toBe(true);
    expect(['kwiat', 'serce', 'dziecko', 'książka', 'zamek'].some(isDiminutive)).toBe(false);
  });

  it('podaje część mowy tylko dla form jednoznacznych', () => {
    expect(getLexiconEntry('neutron').analyses[0].partOfSpeech).toBe('rzeczownik');
    expect(getLexiconEntry('mam').analyses[0].partOfSpeech).toBeNull();
  });

  it('wyszukuje bez rozróżniania wielkości liter i odstępów', () => {
    expect(isAcceptedWord(' Kot ')).toBe(true);
    expect(getLexiconEntry('ŻÓŁW').surface).toBe('żółw');
  });

  it('zgłasza pusty plik zamiast gry bez słów', () => {
    expect(() => setLexicon({ common: {} })).toThrow('pusty');
  });
});
