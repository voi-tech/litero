import './styles/main.css';
import categoryData from '../data/categories-v4.json';
import lexiconUrl from '../data/lexicon.json?url';
import { buildGameCategories, validateGameCategories } from './content.js';
import { ACTION_CARDS, LANGUAGE_CARDS } from './language-cards.js';
import { LETTER_SETS } from './letter-sets.js';
import { getCommonWords, loadLexicon } from './lexicon.js';
import {
  chooseUpgrade,
  closeShop,
  completeReveal,
  finalModifier,
  GUESS_INK,
  skipByGuess,
  skipWithoutGuess,
} from './litero-v4.js';
import { litery, odmien, punkty } from './polish.js';
import { localDateString } from './rng.js';
import { TRANSFER_KEY, TRANSFER_PREFIX, importTransfer, mergeProfiles } from './transfer.js';
import {
  forgetUnsavedRun,
  loadProfile,
  loadRunV4,
  runChangedElsewhere,
  saveProfile,
  saveRunV4,
} from './v4-persistence.js';
import { newUnlocks, recordCategory, recordPlay } from './v4-progress.js';
import { LETTER_VALUES } from './v4-scoring.js';
import {
  ACTION_LIMIT,
  LANGUAGE_LIMIT,
  buyOffer,
  createShop,
  purchaseBlock,
  rerollShop,
} from './v4-shop.js';
import {
  DIFFICULTIES,
  actionBlock,
  applyAction,
  beginChallenge,
  describePlay,
  discardIndices,
  playIndices,
  scoreHand,
  shuffleHand,
  startRun,
  totalScore,
} from './v4-table.js';

const $ = selector => document.querySelector(selector);
const app = $('#app-main');
const status = $('#live-region');
const categories = buildGameCategories(categoryData.categories);

let profile = loadProfile();
let run = null;
let selected = [];
let setup = { difficulty: 'standardowy', letterSetId: 'standardowy' };
let statusTimer = 0;
// Od razu, bo odnośnik do treści zmienia fragment, zanim wczyta się słownik.
let incomingHash = location.hash;

bindShell();
bootstrap();

async function bootstrap() {
  app.innerHTML = `<section class="card narrow"><div class="card-title"><h1>przygotowuję stół</h1></div>
    <div class="card-body"><p>Wczytuję słownik.</p></div></section>`;
  try {
    const check = validateGameCategories(categories);
    if (!check.valid) throw new Error(check.errors.join('; '));
    await loadLexicon(lexiconUrl);
  } catch (error) {
    console.error(error);
    app.innerHTML = `<section class="card narrow"><div class="card-title"><h1 tabindex="-1" data-focus>nie udało się wczytać gry</h1></div>
      <div class="card-body"><p>Słownik się nie pobrał. Sprawdź połączenie z internetem i spróbuj jeszcze raz. Twój zapis jest bezpieczny.</p>
      <div class="actions"><button class="btn primary" id="retry" type="button">Spróbuj ponownie</button></div></div></section>`;
    $('#retry').addEventListener('click', bootstrap);
    settle();
    return;
  }
  receiveTransfer();
  showStart();
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  }
}

/** Zapis przeniesiony ze starego adresu. */
function receiveTransfer() {
  if (!incomingHash.startsWith(TRANSFER_PREFIX)) return;
  let seenSeeds = [];
  try { seenSeeds = JSON.parse(localStorage.getItem(TRANSFER_KEY)) ?? []; } catch { /* brak pamięci */ }
  // Słownik mógł się długo pobierać, a w innej karcie przybyło postępu.
  syncProfile();
  const result = importTransfer(incomingHash, {
    profile, run: loadRunV4(categories), seenSeeds, categories,
  });
  incomingHash = '';
  history.replaceState(null, '', location.pathname + location.search);
  if (!result) return announce('Nie udało się odczytać zapisu ze starego adresu.');
  profile = result.profile;
  const profileSaved = saveProfile(profile);
  const runSaved = !result.runTaken || saveRunV4(result.run);
  if (!profileSaved || !runSaved) {
    return announce('Postęp ze starego adresu jest wczytany, ale przeglądarka nie pozwala go zapisać. Zniknie po zamknięciu karty.');
  }
  if (result.runTaken) {
    try { localStorage.setItem(TRANSFER_KEY, JSON.stringify([...seenSeeds, result.run.seed])); } catch { /* brak pamięci */ }
  }
  announce(`Postęp ze starego adresu został przeniesiony.${result.runSkipped
    ? ' Masz tu już podejście w toku, więc stare zostało pominięte.' : ''}`);
}

function bindShell() {
  window.addEventListener('scroll', placeStatus, { passive: true });
  // Zanim zadziała przycisk gry: karta ze starym stanem nie może nadpisać nowszego.
  app.addEventListener('click', event => {
    if (!run || !runChangedElsewhere()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    showNewerRun();
  }, true);
  app.addEventListener('keydown', typeOnTable);
  $('#home-button').addEventListener('click', showStart);
  $('#dictionary-button').addEventListener('click', showDictionary);
  $('#cards-button').addEventListener('click', showCards);
  $('#sets-button').addEventListener('click', showSets);
  $('#rules-button').addEventListener('click', () => $('#rules-dialog').showModal());
}

/* ── Wspólne ── */

function markNav(id = null) {
  for (const button of document.querySelectorAll('.nav-tab')) {
    if (button.id === id) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

/** Po zmianie ekranu: początek strony i fokus na nagłówku nowego widoku. */
function settle() {
  window.scrollTo(0, 0);
  (app.querySelector('[data-focus]') ?? app).focus({ preventScroll: true });
  expose();
}

function expose() {
  window.__litero = { run, profile };
}

/** Gdy początek treści jest poza ekranem, komunikat przechodzi na dół okna. */
function placeStatus() {
  status.classList.toggle('low', app.getBoundingClientRect().top < 0);
}

/** Komunikat dla czytnika ekranu; `quiet`, gdy ekran i tak pokazuje to samo. */
function announce(message, { quiet = false } = {}) {
  clearTimeout(statusTimer);
  status.classList.toggle('visually-hidden', quiet);
  status.textContent = '';
  requestAnimationFrame(() => {
    status.textContent = message;
    placeStatus();
  });
  statusTimer = setTimeout(() => { status.textContent = ''; }, 8000);
}

function setRun(next) {
  run = next;
  $('#storage-note').hidden = saveRunV4(run);
  expose();
}

/** Dołącza postęp zapisany w innej otwartej karcie, żeby go nie nadpisać. */
function syncProfile() {
  profile = mergeProfiles(profile, loadProfile());
}

function updateProfile(change) {
  syncProfile();
  const next = change(profile);
  const unlocked = newUnlocks(profile, next);
  profile = next;
  return { unlocked, saved: saveProfile(profile) };
}

function on(selector, handler) {
  app.querySelectorAll(selector).forEach(node => node.addEventListener('click', event => handler(node, event)));
}

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
})[char]);
const capitalize = value => value[0].toLocaleUpperCase('pl-PL') + value.slice(1);
const number = value => String(value).replace('.', ',');
const wordInfo = item => `${capitalize(item.partOfSpeech)}, ${litery(item.letterCount ?? [...item.word].length)}`;

/* ── Ekran startowy ── */

function showStart() {
  run = null;
  selected = [];
  syncProfile();
  markNav();
  const saved = loadRunV4(categories);
  const sets = Object.values(LETTER_SETS).filter(item => profile.unlockedLetterSetIds.includes(item.id));
  const option = (id, name, current) => `<option value="${id}" ${id === current ? 'selected' : ''}>${name}</option>`;
  app.innerHTML = `<section class="start">
    <div class="intro">
      <h1 class="page-title" tabindex="-1" data-focus>litero</h1>
      <p class="lead">Układasz słowa z liter, zbierasz punkty i odkrywasz hasła, które zostają w Twoim Słowniku.</p>
      <div class="actions">
        ${saved ? '<button class="btn primary lg" id="continue-run" type="button">Kontynuuj</button>' : ''}
        <button class="btn lg ${saved ? '' : 'primary'}" id="start-full" type="button">Nowa gra</button>
        <button class="btn lg" id="start-daily" type="button">Wyzwanie dzienne</button>
      </div>
      ${saved ? `<p class="muted">W toku: ${saved.mode === 'daily' ? 'wyzwanie dzienne' : `kategoria ${saved.categoryIndex + 1} z ${saved.categories.length}`}, ${escapeHTML(saved.categories[saved.categoryIndex].name)}, ${saved.challenge.label.toLowerCase()}.</p>` : ''}
    </div>
    <section class="card">
      <div class="card-title"><h2>jak to działa</h2></div>
      <ol class="card-body steps">
        <li>Przed każdym wyzwaniem widzisz definicję hasła. Możesz je odgadnąć i pominąć wyzwanie.</li>
        <li>Zaznaczaj litery w takiej kolejności, w jakiej mają tworzyć słowo. Dłuższe słowa dają dużo więcej punktów.</li>
        <li>Zdobądź cel punktowy, zanim skończą się zagrania. Za wygraną dostajesz atrament na karty.</li>
      </ol>
    </section>
    <section class="card">
      <div class="card-title"><h2>ustawienia nowej gry</h2></div>
      <div class="card-body fields">
        <label>Poziom trudności<select id="difficulty">${Object.entries(DIFFICULTIES).map(([id, item]) => option(id, item.name, setup.difficulty)).join('')}</select></label>
        <label>Zestaw liter<select id="letter-set">${sets.map(item => option(item.id, item.name, setup.letterSetId)).join('')}</select></label>
        <p class="muted">Nowa gra ma 3 kategorie po 3 wyzwania, a wyzwanie dzienne jedną, wylosowaną na dany dzień. Dzienne pomija te ustawienia: wszyscy grają na poziomie Standardowym, z zestawem Standardowym i kartami dostępnymi od początku.</p>
      </div>
    </section>
  </section>`;
  $('#difficulty').addEventListener('change', event => { setup.difficulty = event.target.value; });
  $('#letter-set').addEventListener('change', event => { setup.letterSetId = event.target.value; });
  on('#start-full', () => begin('normal'));
  on('#start-daily', () => begin('daily'));
  on('#continue-run', () => {
    // Inna karta mogła już to podejście skończyć.
    run = loadRunV4(categories);
    if (run) showRun();
    else showStart();
  });
  settle();
}

function showNewerRun() {
  forgetUnsavedRun();
  showStart();
  announce('Ta gra zmieniła się w innej karcie. Możesz kontynuować od najnowszego stanu.');
}

/** Nowe podejście zastępuje zapisane, więc najpierw pytamy. */
function begin(mode) {
  if (!loadRunV4(categories)) return startNew(mode);
  const dialog = $('#confirm-dialog');
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'replace') return;
    // Zgoda dotyczyła podejścia sprzed otwarcia okna.
    if (runChangedElsewhere()) showNewerRun();
    else startNew(mode);
  }, { once: true });
  dialog.returnValue = '';
  dialog.showModal();
}

function startNew(mode) {
  setRun(startRun({
    categories,
    seed: mode === 'daily' ? localDateString() : `${Date.now()}:${Math.random()}`,
    mode,
    ...setup,
  }));
  showRun();
}

/* ── Podejście ── */

function showRun() {
  selected = [];
  markNav();
  ({
    'definition-select': showChallenge,
    playing: () => showTable(),
    'word-reveal': showWordReveal,
    'category-reveal': showCategoryReveal,
    shop: showShop,
    upgrade: showUpgrade,
    victory: () => showEnd(true),
    defeat: () => showEnd(false),
  })[run.phase]();
}

function go(next) {
  setRun(next);
  showRun();
}

function layout(center) {
  const category = run.categories[run.categoryIndex];
  const steps = run.categories.map((item, index) => {
    const active = index === run.categoryIndex;
    const done = index < run.categoryIndex || (active && run.categoryWon);
    const state = done ? 'odkryta' : active ? run.challenge.label.toLowerCase() : 'przed Tobą';
    return `<li class="${active ? 'active' : ''}" ${active ? 'aria-current="step"' : ''}><strong>${escapeHTML(item.name)}</strong><span>${state}</span></li>`;
  }).join('');
  const upgrades = run.upgrades.length ? `, ulepszenia: ${run.upgrades.length}` : '';
  const cards = (ids, items, empty, actionable) => (ids.length
    ? ids.map(id => ownedCard(items[id], actionable)).join('')
    : `<p class="muted">${empty}</p>`);
  app.innerHTML = `<section class="run">
    <header class="run-header">
      <div><p class="muted">${run.mode === 'daily' ? 'Wyzwanie dzienne' : `Kategoria ${run.categoryIndex + 1} z ${run.categories.length}`}</p>
      <h1 class="page-title" tabindex="-1" data-focus>${escapeHTML(category.name.toLowerCase())}</h1></div>
      <p class="ink">Atrament <strong>${run.ink}</strong></p>
    </header>
    <div class="center">${center}</div>
    <aside class="card side-cards" aria-label="Karty">
      <div class="card-title"><h2>karty językowe</h2><span>${run.languageCardIds.length}/${LANGUAGE_LIMIT}</span></div>
      <div class="card-body">${cards(run.languageCardIds, LANGUAGE_CARDS, 'Kupisz je w sklepie po wygranym wyzwaniu.', false)}</div>
      <div class="card-title"><h2>karty działań</h2><span>${run.actionCardIds.length}/${ACTION_LIMIT}</span></div>
      <div class="card-body">${cards(run.actionCardIds, ACTION_CARDS, 'Jednorazowa pomoc, też ze sklepu.', run.phase === 'playing')}</div>
    </aside>
    <aside class="card side-progress" aria-label="Postęp">
      <div class="card-title"><h2>postęp</h2></div>
      <div class="card-body"><ol class="progress">${steps}</ol>
      <p class="muted">Zestaw: ${escapeHTML(LETTER_SETS[run.letterSetId].name)}${upgrades}</p></div>
    </aside>
  </section>`;
}

function ownedCard(item, actionable) {
  return `<div class="owned"><div><strong>${escapeHTML(item.name)}</strong><span>${escapeHTML(item.description)}</span></div>
    ${actionable ? `<button class="btn sm" type="button" data-action-id="${item.id}" aria-label="Użyj karty ${escapeHTML(item.name)}">Użyj</button>` : ''}</div>`;
}

/** Znane wcześniej, bo wpływa na pomijanie wyzwań i zakupy. */
function finalNotice() {
  const { description } = finalModifier(run);
  return `<p class="muted" id="final-notice">W finale tej kategorii: ${escapeHTML(description[0].toLowerCase() + description.slice(1))}</p>`;
}

function showChallenge() {
  const { challenge } = run;
  const boss = challenge.kind === 'category' ? challenge.bossModifier : null;
  const pending = run.pendingEffects.map(effect => effect.label).join(', ');
  layout(`<article class="card">
    <div class="card-title"><h2>${challenge.label.toLowerCase()}</h2><span>cel: ${punkty(challenge.targetScore)}</span></div>
    <div class="card-body stack">
      ${boss ? `<p>Finał kategorii. Jej definicję poznasz po wygranej.</p>
        <div class="callout warn"><strong>Utrudnienie: ${escapeHTML(boss.label.toLowerCase())}</strong><p>${escapeHTML(boss.description)}</p></div>`
    : `<p class="word-info">${wordInfo(challenge)}</p><blockquote>${escapeHTML(challenge.definition)}.</blockquote>${finalNotice()}`}
      ${pending ? `<p class="muted">Skutek pominięcia działa teraz: ${escapeHTML(pending.toLowerCase())}.</p>` : ''}
      <button class="btn primary lg wide" id="enter" type="button">${boss ? 'Rozpocznij finał' : 'Rozpocznij wyzwanie'}</button>
    </div>
  </article>
  ${challenge.canSkip ? `<article class="card">
    <div class="card-title"><h2>albo pomiń</h2></div>
    <div class="card-body stack">
      <form id="guess-form"><label for="guess">Znasz hasło? Dobra odpowiedź daje ${GUESS_INK} atramentu, a w następnym wyzwaniu: ${challenge.positiveEffect.label.toLowerCase()}.</label>
        <div class="inline"><input id="guess" autocomplete="off" autocapitalize="characters" spellcheck="false" required><button class="btn">Sprawdź</button></div></form>
      <p class="muted">Zła odpowiedź albo pominięcie bez odpowiedzi: ${challenge.negativeEffect.label.toLowerCase()}. Po pominięciu nie ma nagrody za wygraną ani sklepu.</p>
      <div><button class="btn sm" id="skip" type="button">Pomiń bez odpowiedzi</button></div>
    </div>
  </article>` : ''}`);
  on('#enter', () => go(beginChallenge(run, getCommonWords())));
  on('#skip', () => {
    announce(`Pominięte. W następnym wyzwaniu: ${challenge.negativeEffect.label.toLowerCase()}.`);
    go(skipWithoutGuess(run));
  });
  $('#guess-form')?.addEventListener('submit', event => {
    event.preventDefault();
    const next = skipByGuess(run, $('#guess').value);
    const correct = next.discoveries.length > run.discoveries.length;
    const effect = correct ? challenge.positiveEffect : challenge.negativeEffect;
    announce(`${correct ? `Dobrze, hasło odkryte. Dostajesz ${GUESS_INK} atramentu.` : 'To nie to hasło.'} W następnym wyzwaniu: ${effect.label.toLowerCase()}.`);
    go(next);
  });
  settle();
}

/* ── Stół ── */

function playView(play) {
  if (!play) return '<p>Zaznaczaj litery po kolei. Punktują słowa od lewej, a gdy nie ma żadnego, najlepsza litera.</p>';
  if (play.kind === 'letter') {
    return `<p>To nie jest słowo ze słownika. Punktuje litera <strong>${play.units[0].word}</strong>: <strong>${punkty(play.score)}</strong>.</p>`;
  }
  const rows = play.units.map(unit => `<li><strong>${unit.word}</strong>
    <span>${unit.chips} × ${number(unit.mult)} = ${unit.rawScore}${unit.score === unit.rawScore ? '' : `, po zmianach ${unit.score}`}</span></li>`).join('');
  return `<ul class="play-result">${rows}</ul><p>Razem <strong>${punkty(play.score)}</strong>.${play.ignored ? ` Bez punktów: ${play.ignored}.` : ''}</p>`;
}

/** Zaznaczone litery; te bez punktów są przygaszone. */
function selectionView(play) {
  const letters = selected.map(index => run.hand[index]);
  const used = play.kind === 'words'
    ? (_, index) => index < letters.length - [...play.ignored].length
    : (_, index) => index === play.letter.index;
  return letters.map((letter, index) => (
    used(letter, index) ? letter : `<span class="unused">${letter}</span>`
  )).join('');
}

function showTable({ focus = null } = {}) {
  const { challenge } = run;
  const preview = selected.length ? scoreHand(run, selected) : null;
  layout(`<article class="card">
    <div class="card-title"><h2>${challenge.label.toLowerCase()}</h2><span>cel: ${punkty(challenge.targetScore)}</span></div>
    <div class="card-body stack scoreboard">
      <p class="score"><strong>${run.runningScore}</strong> / ${challenge.targetScore}</p>
      <progress max="${challenge.targetScore}" value="${Math.min(run.runningScore, challenge.targetScore)}" aria-label="Wynik wyzwania">${run.runningScore}</progress>
      <dl class="counters">
        <div><dt>${odmien(run.playsLeft, 'zagranie', 'zagrania', 'zagrań')}</dt><dd id="plays-left">${run.playsLeft}</dd></div>
        <div><dt>${odmien(run.discardsLeft, 'odrzucenie', 'odrzucenia', 'odrzuceń')}</dt><dd id="discards-left">${run.discardsLeft}</dd></div>
      </dl>
      ${challenge.bossModifier ? `<p class="warn-text">${escapeHTML(challenge.bossModifier.description)}</p>` : ''}
      ${run.doubleNext ? '<p class="warn-text good">Podwojenie czeka na następne słowo.</p>' : ''}
    </div>
  </article>
  <section class="table" aria-label="Twoje litery">
    <p class="selection" id="selection" tabindex="-1">${preview ? selectionView(preview) : '<span class="muted">Zaznacz litery</span>'}</p>
    <div class="hand">${run.hand.map((letter, index) => {
    const order = selected.indexOf(index) + 1;
    const value = LETTER_VALUES[letter];
    return `<button class="tile" type="button" data-letter-index="${index}" aria-pressed="${order > 0}">${letter} <small>${value}<span class="visually-hidden"> ${odmien(value, 'punkt', 'punkty', 'punktów')}</span></small>${order ? ` <span class="order"><span class="visually-hidden">wybrana jako </span>${order}</span>` : ''}</button>`;
  }).join('')}</div>
    <div class="table-actions">
      <button class="btn lg" id="discard" type="button" ${!selected.length || run.discardsLeft <= 0 ? 'disabled' : ''}>Odrzuć</button>
      <button class="btn lg" id="shuffle" type="button">Mieszaj</button>
      <button class="btn primary lg" id="play" type="button" ${preview ? '' : 'disabled'}>Zagraj${preview ? ` za ${preview.score}` : ''}</button>
    </div>
    <div class="last-play" id="last-play">${preview ? `<p class="muted">Podgląd zagrania</p>${playView(describePlay(preview))}` : playView(run.lastPlay)}</div>
  </section>`);
  on('[data-letter-index]', node => {
    const index = Number(node.dataset.letterIndex);
    selected = selected.includes(index) ? selected.filter(item => item !== index) : [...selected, index];
    redrawTable(tile(index));
  });
  on('#play', play);
  on('#shuffle', () => {
    const mixed = shuffleHand(run, selected);
    selected = mixed.indices;
    setRun(mixed.run);
    redrawTable('#shuffle');
  });
  on('#discard', () => {
    const count = selected.length;
    setRun(discardIndices(run, selected));
    selected = [];
    announce(`Wymienione: ${litery(count)}.`);
    redrawTable(tile(0));
  });
  on('[data-action-id]', node => {
    const id = node.dataset.actionId;
    const block = actionBlock(run, id, selected);
    if (block) return announce(block);
    const exchange = ACTION_CARDS[id].effect === 'exchange';
    setRun(applyAction(run, id, selected));
    // Dobranie dokłada litery na końcu, więc zaznaczenie zostaje aktualne.
    if (exchange) selected = [];
    announce(`Użyta karta: ${ACTION_CARDS[id].name}.`);
    redrawTable(tile(0));
  });
  if (focus == null) settle();
  else app.querySelector(focus)?.focus({ preventScroll: true });
}

const tile = index => `[data-letter-index="${index}"]`;

/** Odświeża stół w miejscu: bez przewijania, z fokusem na podanym elemencie. */
function redrawTable(focus) {
  const { scrollX, scrollY } = window;
  showTable({ focus });
  window.scrollTo(scrollX, scrollY);
}

/** Pisanie słowa z klawiatury. Działa, gdy fokus jest w obszarze gry. */
function typeOnTable(event) {
  if (run?.phase !== 'playing' || event.metaKey) return;
  // Ctrl z Altem to AltGr, czyli polskie litery na Windowsie.
  if (event.ctrlKey && !event.altKey) return;
  const letter = event.key.length === 1 ? event.key.toLocaleUpperCase('pl-PL') : null;
  let next = selected;
  if (letter) {
    const index = run.hand.findIndex((item, position) => item === letter && !selected.includes(position));
    if (event.repeat || index < 0) return;
    next = [...selected, index];
  } else if (event.key === 'Backspace') next = selected.slice(0, -1);
  else if (event.key === 'Escape') next = [];
  // Enter na przycisku ma wcisnąć ten przycisk.
  else if (event.key !== 'Enter' || event.repeat || event.target.closest('button, a')) return;

  if (!letter && !selected.length) return;
  event.preventDefault();
  if (runChangedElsewhere()) return showNewerRun();
  if (event.key === 'Enter') return play();
  selected = next;
  redrawTable('#selection');
}

function play() {
  const result = playIndices(run, selected);
  if (!result) return;
  const before = run;
  const { unlocked } = updateProfile(current => recordPlay(current, before, result.play));
  setRun(result.run);
  if (run.phase === 'category-reveal') unlocked.push(...commitCategory());
  selected = [];
  const { lastPlay } = run;
  const summary = lastPlay.kind === 'words'
    ? `${lastPlay.units.map(unit => unit.word).join(' i ')}: ${punkty(lastPlay.score)}.`
    : `Litera ${lastPlay.units[0].word}: ${punkty(lastPlay.score)}.`;
  announce([summary, unlockText(unlocked)].filter(Boolean).join(' '), { quiet: !unlocked.length });
  if (run.phase === 'playing') redrawTable(tile(0));
  else showRun();
}

function unlockText(unlocked) {
  return unlocked.length ? `Odblokowane: ${unlocked.join(', ')}.` : '';
}

/* ── Po wyzwaniu ── */

function discovery(entry) {
  return entry
    ? `<li><strong>${escapeHTML(entry.word)}</strong><span>${escapeHTML(entry.definition)}.</span></li>`
    : '<li class="empty"><strong>Nieodkryte hasło</strong><span>Możesz je uzupełnić w następnym podejściu.</span></li>';
}

function showWordReveal() {
  const entry = run.discoveries.at(-1);
  layout(`<article class="card">
    <div class="card-title"><h2>hasło odkryte</h2><span>${punkty(run.runningScore)}</span></div>
    <div class="card-body stack">
      <p class="big-word">${escapeHTML(entry.word)}</p><p class="word-info">${wordInfo(entry)}</p>
      <blockquote>${escapeHTML(entry.definition)}.</blockquote>
      <p>Nagroda: <strong>${run.lastReward} atramentu</strong>. Hasło trafi do Słownika, gdy pokonasz kategorię.</p>
      <button class="btn primary lg wide" id="next" type="button">Przejdź do sklepu</button>
    </div></article>`);
  on('#next', () => go(completeReveal(run)));
  settle();
}

/** Zapisuje pokonaną kategorię w Słowniku, dokładnie raz. Zwraca odblokowania. */
function commitCategory() {
  const { id } = run.categories[run.categoryIndex];
  if (run.committedCategoryIds?.includes(id)) return [];
  const { unlocked, saved } = updateProfile(current => recordCategory(current, run));
  // Bez zapisanego profilu próba powtórzy się po odświeżeniu.
  if (saved) setRun({ ...run, committedCategoryIds: [...(run.committedCategoryIds ?? []), id] });
  return unlocked;
}

function showCategoryReveal() {
  const category = run.categories[run.categoryIndex];
  // Zwykle zrobione już przy zagraniu; tu dla zapisu przerwanego w tym miejscu.
  const unlocked = commitCategory();
  if (unlocked.length) announce(unlockText(unlocked));
  const saved = run.committedCategoryIds?.includes(category.id);
  const words = run.discoveries.filter(item => item.categoryId === category.id);
  layout(`<article class="card">
    <div class="card-title"><h2>kategoria pokonana</h2><span>${punkty(run.runningScore)}</span></div>
    <div class="card-body stack">
      <blockquote>${escapeHTML(category.definition)}</blockquote>
      <ul class="words">${discovery(words[0])}${discovery(words[1])}</ul>
      <p>Nagroda: <strong>${run.lastReward} atramentu</strong>.${saved ? ' Dział jest już w Twoim Słowniku.' : ''}</p>
      ${saved ? '' : '<p class="warn-text">Przeglądarka nie zapisała działu w Słowniku. Zanim przejdziesz dalej, zwolnij miejsce i odśwież stronę.</p>'}
      <button class="btn primary lg wide" id="next" type="button">${run.categoryIndex === run.categories.length - 1 ? 'Zakończ podejście' : 'Wybierz ulepszenie'}</button>
    </div></article>`);
  on('#next', () => go(completeReveal(run)));
  settle();
}

function showShop() {
  const seed = `${run.seed}:shop:${run.categoryIndex}:${run.challengeIndex}`;
  if (!run.shop) setRun({ ...run, shop: createShop({ profile, mode: run.mode, seed }) });
  const offers = run.shop.offers.map((offer, index) => {
    const block = purchaseBlock(run, offer);
    return `<li class="offer"><p class="muted">${offer.type === 'language' ? 'karta językowa, działa do końca podejścia' : 'karta działań, jednorazowa'}</p>
      <h3>${escapeHTML(offer.item.name)}</h3><p>${escapeHTML(offer.item.description)}</p>
      <button class="btn" type="button" data-buy="${index}" ${block ? 'disabled' : ''} aria-label="Kup za ${offer.item.cost}: ${escapeHTML(offer.item.name)}">Kup za ${offer.item.cost}</button>
      ${block ? `<p class="warn-text">${block}.</p>` : ''}</li>`;
  }).join('');
  layout(`<article class="card">
    <div class="card-title"><h2>sklep</h2><span>masz ${run.ink} atramentu</span></div>
    <div class="card-body stack">
      ${offers ? `<ul class="offers">${offers}</ul>` : '<p>Wszystko kupione.</p>'}
      ${run.shopContext === 'category' ? '' : finalNotice()}
      <p class="muted">Za każde 5 niewydanego atramentu dostaniesz 1 więcej po następnej wygranej, najwyżej 5.</p>
      <div class="actions"><button class="btn primary lg" id="next" type="button">Dalej</button>
      <button class="btn lg" id="reroll" type="button" ${run.ink < run.shop.rerollCost ? 'disabled' : ''}>Nowe oferty za ${run.shop.rerollCost}</button></div>
    </div></article>`);
  on('[data-buy]', node => {
    const offer = run.shop.offers[Number(node.dataset.buy)];
    const { bought, ...next } = buyOffer(run, offer);
    if (!bought) return;
    announce(`Kupione: ${offer.item.name}.`);
    go({ ...next, shop: { ...run.shop, offers: run.shop.offers.filter(item => item !== offer) } });
  });
  on('#reroll', () => {
    announce('Nowe oferty.');
    go({ ...run, ...rerollShop({ shop: run.shop, ink: run.ink, profile, mode: run.mode, seed }) });
  });
  on('#next', () => {
    const next = closeShop({ ...run, shop: null });
    go(next.challengeIndex === 0 ? { ...next, maxWordLengthInCategory: 0 } : next);
  });
  settle();
}

function showUpgrade() {
  layout(`<article class="card">
    <div class="card-title"><h2>wybierz ulepszenie</h2></div>
    <div class="card-body stack"><p>Działa do końca tego podejścia.</p>
      <ul class="offers">${run.upgradeOffer.map(item => `<li class="offer"><h3>${escapeHTML(item.name)}</h3><p>${escapeHTML(item.description)}</p>
        <button class="btn" type="button" data-upgrade="${item.id}" aria-label="Wybierz: ${escapeHTML(item.name)}">Wybierz</button></li>`).join('')}</ul>
    </div></article>`);
  on('[data-upgrade]', node => go(chooseUpgrade(run, node.dataset.upgrade)));
  settle();
}

function showEnd(victory) {
  const missing = run.challenge.targetScore - run.runningScore;
  app.innerHTML = `<section class="narrow stack">
    <h1 class="page-title" tabindex="-1" data-focus>${victory ? 'podejście ukończone' : 'zabrakło punktów'}</h1>
    <article class="card"><div class="card-title"><h2>łączny wynik</h2></div><div class="card-body stack">
      <p class="score"><strong>${totalScore(run)}</strong></p>
      ${victory ? '<p>Pokonane kategorie i odkryte hasła są w Twoim Słowniku.</p>'
    : `<p>W wyzwaniu ${escapeHTML(run.challenge.label.toLowerCase())} do celu zabrakło ${missing} ${odmien(missing, 'punktu', 'punktów', 'punktów')}.</p>${playView(run.lastPlay)}
         <p class="muted">Hasła z niedokończonej kategorii nie trafiają do Słownika. Wcześniejsze kategorie są zapisane.</p>`}
      <div class="actions"><button class="btn primary lg" id="again" type="button">Zagraj jeszcze raz</button><button class="btn lg" id="see-dictionary" type="button">Słownik</button></div>
    </div></article></section>`;
  on('#again', showStart);
  on('#see-dictionary', showDictionary);
  settle();
}

/* ── Kolekcje ── */

function collection(navId, title, lead, body) {
  run = null;
  markNav(navId);
  app.innerHTML = `<section class="stack"><h1 class="page-title" tabindex="-1" data-focus>${title}</h1><p class="lead">${lead}</p>${body}</section>`;
  settle();
}

function showDictionary() {
  syncProfile();
  const sections = Object.values(profile.dictionary);
  collection('dictionary-button', 'słownik', 'Dział trafia tutaj po pokonaniu finału kategorii i zostaje na stałe.', sections.length
    ? `<div class="grid">${sections.map(section => `<article class="card"><div class="card-title"><h2>${escapeHTML(section.name.toLowerCase())}</h2></div>
      <div class="card-body stack"><p>${escapeHTML(section.definition)}</p><ul class="words">${discovery(section.words[0])}${discovery(section.words[1])}</ul></div></article>`).join('')}</div>`
    : `<article class="card narrow"><div class="card-body stack"><p>Tu jest jeszcze pusto. Pokonaj finał kategorii, żeby zapisać pierwszy dział.</p>
      <div><button class="btn primary" id="empty-start" type="button">Wróć do gry</button></div></div></article>`);
  on('#empty-start', showStart);
}

function catalog(items, unlockedIds, openText) {
  const unlocked = new Set(unlockedIds);
  return `<div class="grid">${Object.values(items).map(item => {
    const open = unlocked.has(item.id);
    return `<article class="card ${open ? '' : 'locked'}"><div class="card-title"><h2>${escapeHTML(item.name)}</h2><span>${open ? openText : 'zablokowane'}</span></div>
      <div class="card-body stack"><p>${escapeHTML(item.description)}</p>${open ? '' : `<p class="muted">Jak odblokować: ${escapeHTML(item.unlockDescription)}</p>`}</div></article>`;
  }).join('')}</div>`;
}

function showCards() {
  syncProfile();
  collection('cards-button', 'karty językowe', 'Kupujesz je w sklepie za atrament. Odblokowania liczą się tylko w zwykłej grze, nie w wyzwaniu dziennym.',
    catalog(LANGUAGE_CARDS, profile.unlockedCardIds, 'w sklepie'));
}

function showSets() {
  syncProfile();
  collection('sets-button', 'zestawy liter', 'Zestaw zmienia rozkład liter albo zasady ręki. Wybierasz go przed nową grą.',
    catalog(LETTER_SETS, profile.unlockedLetterSetIds, 'dostępny'));
}
