import { describe, expect, it } from 'vitest';
import {
  buildPlayableHand,
  refillPlayableHand,
} from '../src/v4-letters.js';
import { seededRandom } from '../src/v4-table.js';

const words = ['kot', 'dom', 'atom', 'neutron'];

describe('ręka Litero v4', () => {
  it('ma rozmiar wybranego Zestawu liter i zawiera przynajmniej jedno słowo', () => {
    const result = buildPlayableHand(words, {
      handSize: 7,
      vowelWeight: 1,
      consonantWeight: 1,
      polishLetterWeight: 1,
    }, () => 0.25);

    expect(result.hand).toHaveLength(7);
    expect(result.guaranteedWord).toBeTruthy();
    for (const letter of [...result.guaranteedWord.toUpperCase()]) {
      expect(result.hand).toContain(letter);
    }
  });

  it('jest deterministyczna dla tego samego generatora', () => {
    const rng = () => 0.5;
    expect(buildPlayableHand(words, { handSize: 8 }, rng)).toEqual(
      buildPlayableHand(words, { handSize: 8 }, rng),
    );
  });

  it('uzupełnia rękę do limitu po zagraniu lub odrzuceniu', () => {
    const result = refillPlayableHand(
      ['K', 'O', 'T', 'A'],
      8,
      () => 0.1,
    );
    expect(result).toHaveLength(8);
    expect(result.slice(0, 4)).toEqual(['K', 'O', 'T', 'A']);
  });

  it('zachowuje rozkład wybranego Zestawu przy każdym uzupełnieniu', () => {
    const result = refillPlayableHand(
      [],
      8,
      () => 0.1,
      { vowelWeight: 1, consonantWeight: 0, polishLetterWeight: 1 },
    );
    expect(result.every(letter => ['A', 'Ą', 'E', 'Ę', 'I', 'O', 'Ó', 'U', 'Y'].includes(letter)))
      .toBe(true);
  });

  it('nie ucina liter z ręki większej niż limit (karta Dobranie)', () => {
    const hand = [...'KOTADOMNERS'];
    expect(refillPlayableHand(hand, 8, () => 0.1)).toEqual(hand);
  });

  it.each([
    ['samogłoski częściej o połowę', { vowelWeight: 1.5 }, 'AĄEĘIOÓUY', 1.5],
    ['spółgłoski częściej o ćwierć', { consonantWeight: 1.25 }, 'BCĆDFGHJKLŁMNŃPRSŚTWZŹŻ', 1.25],
  ])('zestaw z wagą ułamkową ma opisaną częstość: %s', (_name, rules, group, factor) => {
    const share = current => {
      const random = seededRandom('czestosc');
      const drawn = Array.from({ length: 4000 }, () => refillPlayableHand([], 8, random, current)).flat();
      return drawn.filter(letter => group.includes(letter)).length / drawn.length;
    };
    const base = share({});
    const expected = (base * factor) / (base * factor + (1 - base));
    expect(Math.abs(share(rules) - expected)).toBeLessThan(0.015);
  });
});
