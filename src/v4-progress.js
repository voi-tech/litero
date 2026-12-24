import { LANGUAGE_CARDS, updateUnlockProgress } from './language-cards.js';
import { LETTER_SETS, updateLetterSetProgress } from './letter-sets.js';
import { getCompletedCategoryResult } from './litero-v4.js';
import { commitCompletedCategory } from './profile.js';
import { POLISH_LETTERS, VOWELS } from './v4-scoring.js';

function modeOf(run) {
  return { mode: run.mode, seeded: run.mode !== 'normal' };
}

/** Postęp odblokowań za słowa z jednego zagrania. */
export function recordPlay(profile, run, play) {
  if (play.kind !== 'words') return profile;
  return play.units.reduce((current, unit) => {
    const letters = [...unit.word];
    const vowels = letters.filter(letter => VOWELS.has(letter)).length;
    const palindrome = unit.word === [...letters].reverse().join('');
    const diminutive = unit.entry.analyses.some(item => item.features.includes('zdrobnienie'));
    const event = {
      ...modeOf(run),
      aliterationStreak: unit.rawScore.aliterationStreak,
      palindromeLength: palindrome ? letters.length : 0,
      diminutivesPlayed: diminutive ? 1 : 0,
      singleWordScore: unit.score,
      vowelRichWords: vowels >= Math.ceil(letters.length / 2) ? 1 : 0,
      consonantRichWords: letters.length - vowels >= Math.ceil(letters.length * 2 / 3) ? 1 : 0,
      eightLetterWords: letters.length === 8 ? 1 : 0,
      usedPolishLetters: letters.filter(letter => POLISH_LETTERS.includes(letter)),
    };
    return updateLetterSetProgress(updateUnlockProgress(current, event), event);
  }, profile);
}

/** Zapis działu Słownika i odblokowania za pokonaną kategorię. */
export function recordCategory(profile, run) {
  const event = { ...modeOf(run), categoryWonWithMaxWordLength: run.maxWordLengthInCategory };
  const committed = commitCompletedCategory(profile, getCompletedCategoryResult(run));
  return updateLetterSetProgress(updateUnlockProgress(committed, event), event);
}

export function newUnlocks(before, after) {
  const added = (key, items) => after[key]
    .filter(id => !before[key].includes(id)).map(id => items[id]?.name).filter(Boolean);
  return [
    ...added('unlockedCardIds', LANGUAGE_CARDS).map(name => `karta ${name}`),
    ...added('unlockedLetterSetIds', LETTER_SETS).map(name => `zestaw ${name}`),
  ];
}
