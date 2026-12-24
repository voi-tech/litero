import { describe, expect, it } from 'vitest';
import categoriesData from '../data/categories-v4.json';
import { buildGameCategories } from '../src/content.js';
import { createEmptyProfile } from '../src/profile.js';
import { TRANSFER_PREFIX, decodeTransfer, importTransfer } from '../src/transfer.js';
import { beginChallenge, startRun } from '../src/v4-table.js';

const categories = buildGameCategories(categoriesData.categories);
const [first, second] = categories;
const encode = data => TRANSFER_PREFIX + Buffer.from(JSON.stringify(data)).toString('base64url');
const section = (category, words) => ({
  id: category.id, name: category.name, definition: category.definition, words,
});
const newRun = seed => beginChallenge(startRun({ categories, seed }), ['kot', 'dom']);
const local = (profile = createEmptyProfile(), run = null, seenSeeds = []) => ({
  profile, run, seenSeeds, categories,
});

describe('przeniesienie zapisu ze starego adresu', () => {
  it('przenosi Słownik, odblokowania, rekord i podejście w toku', () => {
    const profile = {
      ...createEmptyProfile(),
      dictionary: { [first.id]: section(first, [first.easyWords[0]]) },
      unlockedLetterSetIds: ['standardowy', 'duzy'],
      stats: { vowelRichWords: 7, usedPolishLetters: ['Ą'] },
      highScore: 1234,
    };
    const result = importTransfer(encode({ profile, run: newRun('stary') }), local());
    expect(result.profile.dictionary[first.id].words[0].word).toBe(first.easyWords[0].word);
    expect(result.profile).toMatchObject({
      unlockedLetterSetIds: ['standardowy', 'duzy'], highScore: 1234,
      stats: { vowelRichWords: 7, usedPolishLetters: ['Ą'] },
    });
    expect(result).toMatchObject({ runTaken: true, run: { seed: 'stary', phase: 'playing' } });
  });

  it('nie cofa postępu zdobytego pod nowym adresem', () => {
    const mine = {
      ...createEmptyProfile(),
      dictionary: { [first.id]: section(first, [first.easyWords[0], first.hardWords[0]]) },
      unlockedCardIds: [...createEmptyProfile().unlockedCardIds, 'hiperbola'],
      stats: { vowelRichWords: 15 },
      highScore: 2000,
    };
    const old = {
      ...createEmptyProfile(),
      dictionary: {
        [first.id]: section(first, [first.easyWords.at(-1)]),
        [second.id]: section(second, []),
      },
      stats: { vowelRichWords: 7 },
      highScore: 10,
    };
    const { profile } = importTransfer(encode({ profile: old }), local(mine));
    expect(profile.dictionary[first.id].words.map(item => item.word))
      .toEqual([first.easyWords[0].word, first.hardWords[0].word]);
    expect(Object.keys(profile.dictionary)).toContain(second.id);
    expect(profile.unlockedCardIds).toContain('hiperbola');
    expect(profile).toMatchObject({ highScore: 2000, stats: { vowelRichWords: 15 } });
  });

  it('nie zastępuje podejścia w toku i nie przywraca już przeniesionego', () => {
    const mine = newRun('nowy');
    expect(importTransfer(encode({ run: newRun('stary') }), local(undefined, mine)))
      .toMatchObject({ runTaken: false, runSkipped: true, run: { seed: 'nowy' } });
    expect(importTransfer(encode({ run: newRun('stary') }), local(undefined, null, ['stary'])))
      .toMatchObject({ runTaken: false, runSkipped: false, run: null });
  });

  it('ponowne przejście z tym samym zapisem niczego nie zmienia', () => {
    const link = encode({ profile: { ...createEmptyProfile(), stats: { vowelRichWords: 7 }, highScore: 5 } });
    const once = importTransfer(link, local()).profile;
    expect(importTransfer(link, local(once)).profile).toEqual(once);
  });

  it('nie wpuszcza obcego tekstu z linku do Słownika', () => {
    const profile = {
      ...createEmptyProfile(),
      dictionary: {
        [first.id]: { name: 'Podmieniona', definition: '<b>reklama</b>', words: [{ word: 'OBCE', definition: 'x' }] },
        obcy: { name: 'Obcy dział', definition: 'x', words: [] },
      },
    };
    const { dictionary } = importTransfer(encode({ profile }), local()).profile;
    expect(dictionary).toEqual({ [first.id]: section(first, []) });
  });

  it('odrzuca uszkodzony, pusty i zbyt długi link', () => {
    for (const hash of [
      '', '#inne', '#zapis=', '#zapis=%%%', encode(null), encode({}), encode({ profile: 5, run: [] }),
      TRANSFER_PREFIX + 'A'.repeat(500_000),
    ]) expect(importTransfer(hash, local())).toBeNull();
    expect(decodeTransfer(encode({ a: 'zażółć' }))).toEqual({ a: 'zażółć' });
  });

  it('przenosi sam stary rekord, gdy profilu nie ma', () => {
    expect(importTransfer(encode({ profile: null, run: null, highScore: 777 }), local()).profile.highScore).toBe(777);
  });

  it('nie wskrzesza żadnego z wcześniej przeniesionych podejść', () => {
    const again = importTransfer(encode({ run: newRun('A') }), local(undefined, null, ['A', 'B']));
    expect(again).toMatchObject({ runTaken: false, run: null });
  });
});
