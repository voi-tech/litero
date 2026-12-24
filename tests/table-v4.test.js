import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import categoriesData from '../data/categories-v4.json';
import { buildGameCategories } from '../src/content.js';
import { getCommonWords, setLexicon } from '../src/lexicon.js';
import { BOSS_MODIFIERS } from '../src/litero-v4.js';
import {
  actionBlock,
  applyAction,
  beginChallenge,
  describePlay,
  discardIndices,
  playIndices,
  scoreHand,
  shuffleHand,
  startRun,
} from '../src/v4-table.js';

const categories = buildGameCategories(categoriesData.categories);
const start = options => beginChallenge(
  startRun({ categories, seed: '2026-12-24', mode: 'daily', ...options }),
  getCommonWords(),
);
const withHand = (run, letters) => ({ ...run, hand: [...letters] });

beforeAll(() => setLexicon(JSON.parse(readFileSync('data/lexicon.json', 'utf8'))));

describe('wyzwanie dzienne', () => {
  it('po odrzuceniu i zagraniu daje wszystkim te same litery', () => {
    const playthrough = () => {
      let run = discardIndices(start(), [0, 1, 2]);
      run = playIndices(run, [0]).run;
      return run.hand;
    };
    expect(playthrough()).toEqual(playthrough());
  });

  it('kolejne dobrania różnią się od siebie', () => {
    const once = discardIndices(start(), [0, 1, 2, 3, 4, 5, 6, 7]);
    const twice = discardIndices(once, [0, 1, 2, 3, 4, 5, 6, 7]);
    expect(twice.hand).not.toEqual(once.hand);
  });

  it('ma te same warunki niezależnie od ustawień gracza', () => {
    const day = { categories, seed: '2026-12-24', mode: 'daily' };
    expect(startRun({ ...day, difficulty: 'spokojny', letterSetId: 'duzy' })).toEqual(startRun(day));
    expect(startRun(day)).toMatchObject({ difficulty: 'standardowy', letterSetId: 'standardowy' });
  });

  it('losuje inną kategorię lub hasła innego dnia', () => {
    const days = Array.from({ length: 14 }, (_, day) => (
      startRun({ categories, seed: `2026-12-${day + 10}`, mode: 'daily' }).categories[0].id
    ));
    expect(new Set(days).size).toBeGreaterThan(3);
  });
});

describe('stół', () => {
  it('zagranie zużywa próbę i wszystkie wybrane kafelki', () => {
    const run = withHand(start(), 'KOTXŻĄĘĆ');
    const { run: next, play } = playIndices(run, [0, 1, 2, 3]);
    expect(play.score).toBe(21);
    expect(next.playsLeft).toBe(run.playsLeft - 1);
    expect(next.hand).toHaveLength(8);
    expect(next.hand.slice(0, 4)).toEqual(['Ż', 'Ą', 'Ę', 'Ć']);
    expect(next.lastPlay).toMatchObject({ score: 21, units: [{ word: 'KOT', chips: 7, mult: 3 }] });
  });

  it('nagroda liczy zagrania i oszczędności', () => {
    const run = { ...withHand(start(), 'KOTXŻĄĘĆ'), runningScore: 119, ink: 10 };
    const { run: next } = playIndices(run, [0, 1, 2]);
    expect(next.phase).toBe('word-reveal');
    expect(next.lastReward).toBe(4 + (run.playsLeft - 1) + 2);
    expect(next.ink).toBe(10 + next.lastReward);
  });

  it('utrudnienie z połową punktów dotyczy tylko pierwszego słowa', () => {
    const base = withHand(start(), 'KOTKOTŻĄ');
    const boss = BOSS_MODIFIERS.find(item => item.id === 'weaker-first-play');
    const run = {
      ...base,
      runningScore: 0,
      challenge: { ...base.challenge, kind: 'category', targetScore: 999, bossModifier: boss },
    };
    const first = playIndices(run, [0, 1, 2]);
    expect(first.play.score).toBe(10);
    expect(playIndices(withHand(first.run, 'KOTŻŻŻŻŻ'), [0, 1, 2]).play.score).toBe(21);
  });
});

describe('karty działań', () => {
  const holding = (id, letters = 'KOTDOMYŻ') => ({ ...withHand(start(), letters), actionCardIds: [id] });

  it('Dobranie daje trzy litery, które zostają po zagraniu', () => {
    const drawn = applyAction(holding('dobranie'), 'dobranie');
    expect(drawn.hand).toHaveLength(11);
    expect(drawn.actionCardIds).toEqual([]);
    const kept = drawn.hand.slice(1);
    expect(playIndices(drawn, [0]).run.hand).toEqual(kept);
  });

  it('drugiego Podwojenia nie da się zmarnować', () => {
    const run = { ...holding('podwojenie'), doubleNext: true };
    expect(actionBlock(run, 'podwojenie')).toBeTruthy();
    expect(applyAction(run, 'podwojenie')).toBe(run);
  });

  it('Wymiana wymaga zaznaczenia i zmienia najwyżej trzy litery', () => {
    const run = holding('wymiana');
    expect(applyAction(run, 'wymiana')).toBe(run);
    const next = applyAction(run, 'wymiana', [0, 1, 2, 3]);
    expect(next.hand.slice(0, 5)).toEqual(['D', 'O', 'M', 'Y', 'Ż']);
    expect(next.hand).toHaveLength(8);
  });

  it('nie zużywa kart poza stołem', () => {
    const run = { ...holding('dodatkowe-zagranie'), phase: 'shop' };
    expect(applyAction(run, 'dodatkowe-zagranie')).toBe(run);
  });

  it('po Dobraniu odrzucenie wymienia litery, zamiast zmniejszać rękę', () => {
    const drawn = applyAction(holding('dobranie'), 'dobranie');
    const next = discardIndices(drawn, [0, 1]);
    expect(next.hand).toHaveLength(11);
    expect(next.hand.slice(0, 9)).toEqual(drawn.hand.slice(2));
  });

  it('podgląd zagrania zgadza się z wynikiem przy każdym utrudnieniu i kartach', () => {
    const base = startRun({ categories, seed: 'podglad' });
    for (const bossModifier of BOSS_MODIFIERS) {
      const run = {
        ...withHand(beginChallenge(base, getCommonWords()), 'KOTOKOŻA'),
        challenge: { ...base.challenge, kind: 'category', targetScore: 99999, bossModifier },
        languageCardIds: ['samogloska', 'palindrom', 'aliteracja', 'hiperbola'],
        upgrades: ['letter-value'],
        previousWord: 'KURA',
        doubleNext: true,
      };
      for (const indices of [[0, 1, 2], [0, 1, 2, 4, 3], [2, 1, 0, 6], [6], [5, 4, 0]]) {
        const { score } = scoreHand(run, indices);
        expect(playIndices(run, indices).run.runningScore, `${bossModifier.id} ${indices}`).toBe(score);
      }
    }
  });

  it('mieszanie nie zmienia liter, zaznaczenia ani kolejnych dobrań', () => {
    const run = start();
    const { run: mixed, indices } = shuffleHand(run, [2, 0, 5], 'x');
    expect(mixed.hand).not.toEqual(run.hand);
    expect([...mixed.hand].sort()).toEqual([...run.hand].sort());
    expect(indices.map(index => mixed.hand[index])).toEqual([2, 0, 5].map(index => run.hand[index]));
    expect([...discardIndices(mixed, indices).hand].sort()).toEqual([...discardIndices(run, [2, 0, 5]).hand].sort());
  });

  it('poziom Spokojny ma cele o 40% niższe niż Standardowy', () => {
    const targets = difficulty => startRun({ categories, seed: 'x', difficulty }).targets;
    expect(targets('spokojny')).toEqual({ easy: [72, 120, 168], hard: [144, 240, 336], category: [252, 414, 576] });
    expect(targets('standardowy').easy).toEqual([120, 200, 280]);
  });

  it('Lakonizm podnosi mnożnik krótkich słów, a sumy liter nie', () => {
    const run = { ...withHand(start({ mode: 'normal' }), 'KOTŻĄĘĆŹ'), languageCardIds: ['lakonizm'] };
    // KOT: suma 5 razy 1,5 jak za 3 litery, mnożnik 6 jak za 5 liter.
    expect(describePlay(scoreHand(run, [0, 1, 2])).units[0]).toMatchObject({ chips: 7, mult: 6, score: 42 });
  });
});
