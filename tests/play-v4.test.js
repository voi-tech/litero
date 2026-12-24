import { beforeEach, describe, expect, it } from 'vitest';
import { setLexicon } from '../src/lexicon.js';
import { analyzeSelection, scoreSelection } from '../src/v4-play.js';

const useWords = words => setLexicon({ common: { r: words } });

describe('analiza zagrania Litero v4', () => {
  beforeEach(() => {
    useWords('kot tok kottok');
  });

  it('wybiera całe najdłuższe słowo zamiast krótszego podziału', () => {
    expect(analyzeSelection('KOTTOK').words.map(item => item.word)).toEqual([
      'KOTTOK',
    ]);
  });

  it('rozpoznaje kolejne słowa od lewej', () => {
    useWords('kot tok');

    const result = analyzeSelection('KOTTOK');

    expect(result.words.map(item => item.word)).toEqual(['KOT', 'TOK']);
    expect(result.ignored).toBe('');
  });

  it('zatrzymuje analizę na pierwszym nierozpoznanym fragmencie', () => {
    useWords('kot tok');

    const result = analyzeSelection('KOTXYZTOK');

    expect(result.words.map(item => item.word)).toEqual(['KOT']);
    expect(result.ignored).toBe('XYZTOK');
  });

  it('bez słowa wybiera najwyżej wycenioną literę', () => {
    useWords('zzz');

    expect(analyzeSelection('ABĄF').letter).toMatchObject({
      letter: 'Ą',
      index: 2,
    });
  });

  it('przy remisie wybiera pierwszą najwyżej wycenioną literę', () => {
    useWords('zzz');

    expect(analyzeSelection('ABFJ').letter).toMatchObject({
      letter: 'B',
      index: 1,
    });
  });

  it('sumuje osobno punktowane słowa i zużywa Podwojenie tylko na pierwszym', () => {
    useWords('kot tok');

    const result = scoreSelection('KOTTOK', { doubleNext: true });

    expect(result.kind).toBe('words');
    expect(result.units.map(unit => unit.score)).toEqual([42, 21]);
    expect(result.score).toBe(63);
    expect(result.previousWord).toBe('TOK');
    expect(result.consumesDoubleNext).toBe(true);
  });

  it('punktuje pojedynczą literę mnożnikiem jeden bez zużycia Podwojenia', () => {
    useWords('zzz');

    const result = scoreSelection('ABFJ', {
      doubleNext: true,
      previousWord: 'KOT',
    });

    expect(result).toMatchObject({
      kind: 'letter',
      score: 3,
      previousWord: 'KOT',
      consumesDoubleNext: false,
    });
  });

  it('przy finale bez punktów za samogłoski liczy najlepszą spółgłoskę', () => {
    useWords('zzz');
    const boss = { vowelsGiveNoChips: true };

    expect(scoreSelection('ĄK', boss)).toMatchObject({ valid: true, score: 2 });
    // Same samogłoski też są zagraniem, tylko za zero punktów.
    expect(scoreSelection('ĄĘ', boss)).toMatchObject({ valid: true, score: 0 });
  });

  it('samogłoski bez punktów nie zależą od udziału spółgłosek ani od kart', () => {
    useWords('kot oko');
    const boss = { vowelsGiveNoChips: true };

    // K + T = 4, razy 1,5, razy 3.
    expect(scoreSelection('KOT', boss).score).toBe(18);
    // Tylko K = 2, razy 1,5, razy 3.
    expect(scoreSelection('OKO', boss).score).toBe(9);
    expect(scoreSelection('OKO', { ...boss, activeCardIds: ['samogloska'] }).score).toBe(9);
  });
});
