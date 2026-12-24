import { buildPool, shufflePool } from './letters.js';

const VOWELS = new Set(['A', 'Ą', 'E', 'Ę', 'I', 'O', 'Ó', 'U', 'Y']);
const POLISH_LETTERS = new Set(['Ą', 'Ć', 'Ę', 'Ł', 'Ń', 'Ó', 'Ś', 'Ź', 'Ż']);

// Wagi ułamkowe (1,25 i 1,5) wymagają gęstszej puli: zaokrąglanie pojedynczych
// kafelków podwajało litery zamiast zwiększyć ich częstość o opisaną wartość.
const FRACTION_SCALE = 4;

function weightedPool(rules = {}) {
  const weights = [rules.vowelWeight, rules.consonantWeight, rules.polishLetterWeight];
  const scale = weights.every(weight => Number.isInteger(weight ?? 1)) ? 1 : FRACTION_SCALE;
  const result = [];
  for (const letter of buildPool()) {
    let weight = VOWELS.has(letter)
      ? (rules.vowelWeight ?? 1)
      : (rules.consonantWeight ?? 1);
    if (POLISH_LETTERS.has(letter)) weight *= rules.polishLetterWeight ?? 1;
    const copies = Math.round(weight * scale);
    for (let copy = 0; copy < copies; copy += 1) result.push(letter);
  }
  return result;
}

export function buildPlayableHand(words, rules = {}, rng = Math.random) {
  const handSize = rules.handSize ?? 8;
  const candidates = (words ?? []).filter(
    word => word.length >= 2 && word.length <= handSize,
  );
  const picked = candidates[Math.floor(rng() * candidates.length)] ?? 'as';
  const guaranteedWord = picked.toLocaleUpperCase('pl-PL');
  const hand = [...guaranteedWord];
  const pool = shufflePool(weightedPool(rules), rng);
  while (hand.length < handSize) {
    hand.push(pool.shift() ?? 'A');
  }
  return {
    hand: shufflePool(hand.slice(0, handSize), rng),
    guaranteedWord,
  };
}

/** Dobiera litery do rozmiaru ręki. Ręka już większa (karta Dobranie) zostaje cała. */
export function refillPlayableHand(hand, handSize = 8, rng = Math.random, rules = {}) {
  const result = [...hand];
  const pool = shufflePool(weightedPool(rules), rng);
  while (result.length < handSize) result.push(pool.shift() ?? 'A');
  return result;
}
