import { describe, expect, it } from 'vitest';
import { litery, punkty } from '../src/polish.js';

describe('odmiana po liczebniku', () => {
  it.each([
    [0, '0 punktów'], [1, '1 punkt'], [2, '2 punkty'], [4, '4 punkty'], [5, '5 punktów'],
    [12, '12 punktów'], [14, '14 punktów'], [21, '21 punktów'], [22, '22 punkty'],
    [112, '112 punktów'], [124, '124 punkty'],
  ])('%i', (count, text) => expect(punkty(count)).toBe(text));

  it('litery', () => expect([1, 3, 8].map(litery)).toEqual(['1 litera', '3 litery', '8 liter']));
});
