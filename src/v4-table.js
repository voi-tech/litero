import { getLexiconEntry } from './lexicon.js';
import { ACTION_CARDS } from './language-cards.js';
import { getLetterSetRules } from './letter-sets.js';
import { createRun, enterCurrentChallenge, playValidWord } from './litero-v4.js';
import { hashSeed, nextRandom } from './rng.js';
import { buildPlayableHand, refillPlayableHand } from './v4-letters.js';
import { scoreSelection } from './v4-play.js';
import { getInterest } from './v4-shop.js';

export const DIFFICULTIES = {
  spokojny: { name: 'Spokojny', multiplier: 0.6 },
  standardowy: { name: 'Standardowy', multiplier: 1 },
  wymagajacy: { name: 'Wymagający', multiplier: 1.15 },
};

const BASE_TARGETS = {
  easy: [120, 200, 280],
  hard: [240, 400, 560],
  category: [420, 690, 960],
};

export function seededRandom(seedText) {
  let state = hashSeed(seedText);
  return () => {
    const next = nextRandom(state);
    state = next.state;
    return next.value;
  };
}

function shuffled(items, seed) {
  const result = [...items];
  const random = seededRandom(seed);
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

function pickWords(category, seed, index) {
  const random = seededRandom(`${seed}:${category.id}:${index}`);
  const pick = pool => pool[Math.floor(random() * pool.length)];
  return {
    ...category,
    easyWords: [pick(category.easyWords)],
    hardWords: [pick(category.hardWords)],
  };
}

/** Wyzwanie dzienne pomija ustawienia gracza, żeby wszyscy mieli te same warunki. */
export function startRun({ categories, seed, mode = 'normal', ...setup }) {
  const daily = mode === 'daily';
  const { difficulty = 'standardowy', letterSetId = 'standardowy' } = daily ? {} : setup;
  const count = daily ? 1 : 3;
  const { multiplier } = DIFFICULTIES[difficulty];
  const targets = Object.fromEntries(Object.entries(BASE_TARGETS).map(
    ([kind, values]) => [kind, values.slice(0, count).map(value => Math.round(value * multiplier))],
  ));
  return {
    ...createRun({
      categories: shuffled(categories, seed).slice(0, count)
        .map((category, index) => pickWords(category, seed, index)),
      seed,
      mode,
      difficulty,
      targets,
    }),
    letterSetId,
    languageCardIds: [],
    actionCardIds: [],
    previousWord: null,
    aliterationStreak: 0,
    maxWordLengthInCategory: 0,
    drawCount: 0,
  };
}

/** Losowanie zależy tylko od ziarna i numeru dobrania, więc wyzwanie dzienne
 *  daje wszystkim te same litery, a odświeżenie strony niczego nie zmienia. */
function drawRandom(run) {
  return seededRandom(`${run.seed}:draw:${run.categoryIndex}:${run.challengeIndex}:${run.drawCount ?? 0}`);
}

function redraw(run, hand, handSize) {
  return {
    ...run,
    hand: refillPlayableHand(hand, handSize, drawRandom(run), getLetterSetRules(run.letterSetId)),
    drawCount: (run.drawCount ?? 0) + 1,
  };
}

export function beginChallenge(run, commonWords) {
  const rules = getLetterSetRules(run.letterSetId);
  const entered = { ...enterCurrentChallenge(run, rules), drawCount: 0 };
  return {
    ...entered,
    hand: buildPlayableHand(commonWords, { ...rules, handSize: entered.handSize }, drawRandom(entered)).hand,
    drawCount: 1,
    wordsPlayedInChallenge: 0,
    doubleNext: false,
    lastPlay: null,
  };
}

function bossOf(run) {
  return run.challenge.kind === 'category' ? run.challenge.bossModifier : null;
}

export function scoreHand(run, indices, lookup = getLexiconEntry) {
  const boss = bossOf(run);
  return scoreSelection(indices.map(index => run.hand[index]).join(''), {
    activeCardIds: run.languageCardIds,
    letterSetId: run.letterSetId,
    previousWord: run.previousWord,
    aliterationStreak: run.aliterationStreak,
    doubleNext: run.doubleNext,
    vowelsGiveNoChips: Boolean(boss?.vowelsGiveNoChips),
  }, {
    lookup,
    adjustScore: ({ result, index, isWord }) => {
      let score = Math.floor(result.score * (run.upgrades.includes('letter-value') ? 1.25 : 1));
      if (isWord && boss?.firstPlayMultiplier && run.wordsPlayedInChallenge + index === 0) {
        score = Math.floor(score * boss.firstPlayMultiplier);
      }
      return score;
    },
  });
}

/** Opis zagrania do pokazania na ekranie, przed nim i po nim. */
export function describePlay(play) {
  return {
    kind: play.kind,
    score: play.score,
    ignored: play.kind === 'words' ? play.ignored : '',
    units: play.units.map(({ word, rawScore, score }) => ({
      word, score, chips: rawScore.chips, mult: rawScore.mult, rawScore: rawScore.score,
    })),
  };
}

/** Zwraca nowy stan i opis zagrania; zwycięstwo dolicza nagrodę. */
export function playIndices(run, indices, lookup) {
  if (run.phase !== 'playing' || !indices.length) return null;
  const play = scoreHand(run, indices, lookup);
  if (!play.valid) return null;

  let next = playValidWord(run, { valid: true, score: play.score });
  if (play.kind === 'words') {
    next = {
      ...next,
      previousWord: play.previousWord,
      aliterationStreak: play.aliterationStreak,
      wordsPlayedInChallenge: run.wordsPlayedInChallenge + play.units.length,
      doubleNext: false,
      maxWordLengthInCategory: Math.max(
        run.maxWordLengthInCategory ?? 0,
        ...play.units.map(unit => [...unit.word].length),
      ),
    };
  }
  next = redraw(next, run.hand.filter((_, index) => !indices.includes(index)), run.handSize);
  next.lastPlay = describePlay(play);
  if (next.phase === 'word-reveal' || next.phase === 'category-reveal') {
    const lastReward = 4 + Math.max(0, next.playsLeft) + getInterest(next.ink)
      + (next.upgrades.includes('larger-reward') ? 2 : 0);
    next = { ...next, lastReward, ink: next.ink + lastReward };
  }
  return { run: next, play };
}

/** Miesza kolejność liter w ręce; zaznaczone zostają zaznaczone. */
export function shuffleHand(run, indices, seed = String(Math.random())) {
  const order = shuffled([...run.hand.keys()], seed);
  return {
    run: { ...run, hand: order.map(index => run.hand[index]) },
    indices: indices.map(index => order.indexOf(index)),
  };
}

export function discardIndices(run, indices) {
  if (run.phase !== 'playing' || !indices.length || run.discardsLeft <= 0) return run;
  return redraw(
    { ...run, discardsLeft: run.discardsLeft - 1 },
    run.hand.filter((_, index) => !indices.includes(index)),
    // Po karcie Dobranie ręka jest większa niż zwykle i taka zostaje.
    Math.max(run.handSize, run.hand.length),
  );
}

/** Powód, dla którego karty działań nie można teraz użyć, albo null. */
export function actionBlock(run, id, indices = []) {
  if (run.phase !== 'playing') return 'Użyjesz jej podczas wyzwania.';
  const { effect } = ACTION_CARDS[id];
  if (effect === 'double-next' && run.doubleNext) return 'Podwojenie już czeka na następne słowo.';
  if (effect === 'exchange' && !indices.length) return 'Najpierw zaznacz litery do wymiany.';
  return null;
}

export function applyAction(run, id, indices = []) {
  const position = run.actionCardIds.indexOf(id);
  if (position < 0 || actionBlock(run, id, indices)) return run;
  const { effect, amount } = ACTION_CARDS[id];
  let next = {
    ...run,
    actionCardIds: run.actionCardIds.filter((_, index) => index !== position),
  };
  if (effect === 'play') next.playsLeft += amount;
  else if (effect === 'discard') next.discardsLeft += amount;
  else if (effect === 'double-next') next.doubleNext = true;
  else if (effect === 'draw') next = redraw(next, run.hand, run.hand.length + amount);
  else if (effect === 'exchange') {
    const exchanged = indices.slice(0, amount);
    next = redraw(next, run.hand.filter((_, index) => !exchanged.includes(index)), run.hand.length);
  }
  return next;
}

export function totalScore(run) {
  return run.completedChallenges.reduce((sum, item) => sum + (item.score ?? 0), 0)
    + (run.phase === 'defeat' ? run.runningScore : 0);
}
