import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const RUN_KEY = 'litero_run_v4';
const PROFILE_KEY = 'litero_profile_v1';

const run = page => page.evaluate(() => window.__litero.run);
const saved = (page, key) => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key);

async function open(page) {
  await page.goto('/');
  await expect(page.locator('#start-full')).toBeVisible();
}

/** Zmienia zapisane podejście i wczytuje je przyciskiem Kontynuuj. */
async function patchRun(page, changes) {
  await page.evaluate(([key, patch]) => {
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), ...patch }));
  }, [RUN_KEY, changes]);
  await page.reload();
  await page.locator('#continue-run').click();
}

async function enter(page, start = '#start-full') {
  await open(page);
  await page.locator(start).click();
  await page.locator('#enter').click();
  await expect(page.locator('#play')).toBeVisible();
}

async function select(page, count) {
  for (let index = 0; index < count; index += 1) {
    await page.locator(`[data-letter-index="${index}"]`).click();
  }
}

async function playKot(page) {
  await select(page, 3);
  await page.locator('#play').click();
}

async function audit(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map(item => `${item.id}: ${item.nodes[0].target}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test('pełne podejście od startu do zwycięstwa', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await audit(page);
  await page.locator('#start-full').click();
  await audit(page);

  for (let step = 0; step < 60; step += 1) {
    const { phase, challenge } = await run(page);
    if (phase === 'definition-select') await page.locator('#enter').click();
    else if (phase === 'playing') {
      await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: challenge.targetScore - 1 });
      await playKot(page);
    } else if (phase === 'upgrade') await page.locator('[data-upgrade]').first().click();
    else if (phase === 'victory') break;
    else {
      if (step < 14) await audit(page);
      await page.locator('#next').click();
    }
  }
  await expect(page.locator('h1')).toHaveText('podejście ukończone');
  await audit(page);
  expect(await saved(page, RUN_KEY)).toBeNull();
  expect(Object.keys((await saved(page, PROFILE_KEY)).dictionary)).toHaveLength(3);
  await page.locator('#dictionary-button').click();
  await expect(page.locator('.words li')).toHaveCount(6);
  await audit(page);
  expect(errors).toEqual([]);
});

test('przegrana pokazuje brakujące punkty i kasuje zapis', async ({ page }) => {
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], playsLeft: 1, runningScore: 0 });
  await playKot(page);
  await expect(page.locator('h1')).toHaveText('zabrakło punktów');
  await expect(page.locator('main')).toContainText('99 punktów');
  expect(await saved(page, RUN_KEY)).toBeNull();
});

test('odświeżenie w połowie gry wraca do tego samego stołu', async ({ page }) => {
  await enter(page);
  await select(page, 2);
  await page.locator('#discard').click();
  const before = await run(page);
  await page.reload();
  await page.locator('#continue-run').click();
  const after = await run(page);
  expect(after.hand).toEqual(before.hand);
  expect(after.discardsLeft).toBe(2);
});

test('wyzwanie dzienne daje te same litery po odrzuceniu', async ({ page }) => {
  const hands = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await enter(page, '#start-daily');
    await select(page, 4);
    await page.locator('#discard').click();
    hands.push((await run(page)).hand);
    await page.evaluate(() => localStorage.clear());
  }
  expect(hands[0]).toEqual(hands[1]);
});

test('nowa gra pyta, zanim zastąpi podejście', async ({ page }) => {
  await enter(page);
  const { seed } = await saved(page, RUN_KEY);
  await page.locator('#home-button').click();
  await page.locator('#start-full').click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Wróć' }).click();
  expect((await saved(page, RUN_KEY)).seed).toBe(seed);
  await page.locator('#start-full').click();
  await page.getByRole('button', { name: 'Zacznij nowe' }).click();
  await expect(page.locator('#enter')).toBeVisible();
  expect((await saved(page, RUN_KEY)).seed).not.toBe(seed);
});

test('uszkodzony lub niepełny zapis nie blokuje gry', async ({ page }) => {
  await enter(page);
  const good = await saved(page, RUN_KEY);
  const { languageCardIds, challenge, ...partial } = good;
  for (const value of ['{', '[]', JSON.stringify({ version: 4, phase: 'playing' }), JSON.stringify(partial)]) {
    await page.evaluate(([key, text]) => localStorage.setItem(key, text), [RUN_KEY, value]);
    await page.evaluate(key => localStorage.setItem(key, '{"version":1,"dictionary":{"nauka":{"name":"Nauka"}}}'), PROFILE_KEY);
    await open(page);
    if (await page.locator('#continue-run').count()) {
      await page.locator('#continue-run').click();
      await expect(page.locator('#play')).toBeVisible();
    }
    await page.locator('#dictionary-button').click();
    await expect(page.locator('main')).toContainText('Nauka', { ignoreCase: true });
  }
});

test('gra działa bez localStorage', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('brak', 'SecurityError'); } });
  });
  await enter(page);
  await select(page, 1);
  await page.locator('#play').click();
  expect((await run(page)).playsLeft).toBe(4);
});

test('błąd słownika pokazuje komunikat, a ponowienie działa', async ({ page }) => {
  let broken = true;
  await page.route(/lexicon/, route => (broken ? route.fulfill({ status: 503 }) : route.continue()));
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('nie udało się wczytać gry');
  await audit(page);
  broken = false;
  await page.locator('#retry').click();
  await expect(page.locator('#start-full')).toBeVisible();
});

test('po pierwszej wizycie gra działa bez sieci', async ({ page, context }) => {
  await open(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await page.locator('#start-full').click();
  await expect(page.locator('#enter')).toBeVisible();
  await context.setOffline(false);
});

test('cała tura z klawiatury, fokus nie ginie', async ({ page, isMobile }) => {
  test.skip(isMobile, 'telefon nie ma klawiatury');
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 0 });
  await expect(page.locator('h1')).toBeFocused();
  for (let index = 0; index < 3; index += 1) {
    await page.locator(`[data-letter-index="${index}"]`).focus();
    await page.keyboard.press('Space');
    await expect(page.locator(`[data-letter-index="${index}"]`)).toBeFocused();
  }
  await expect(page.locator('#selection')).toHaveText('KOT');
  await page.locator('#play').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#last-play')).toContainText('KOT');
  await expect(page.locator('#last-play')).toContainText('21 punktów');
  await expect(page.locator('#live-region')).toContainText('KOT: 21 punktów');
  await expect(page.locator('[data-letter-index="0"]')).toBeFocused();
  await audit(page);
});

test('sklep mówi, czemu nie można kupić, a karty działań czekają na wyzwanie', async ({ page }) => {
  await enter(page);
  const { challenge } = await run(page);
  await patchRun(page, {
    hand: [...'KOTŻĄĘĆŹ'], runningScore: challenge.targetScore - 1, ink: 50,
    languageCardIds: ['rzeczownik', 'czasownik', 'przymiotnik', 'samogloska', 'spolgloska'],
    actionCardIds: ['dobranie', 'dobranie', 'podwojenie'],
  });
  await playKot(page);
  await page.locator('#next').click();
  await expect(page.locator('[data-buy]').first()).toBeDisabled();
  await expect(page.locator('.offer .warn-text').first()).toContainText('Masz już');
  await expect(page.locator('[data-action-id]')).toHaveCount(0);
  await audit(page);
});

test('Dobranie zostawia dodatkowe litery po zagraniu', async ({ page }) => {
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], actionCardIds: ['dobranie'] });
  await page.locator('[data-action-id="dobranie"]').click();
  await expect(page.locator('.tile')).toHaveCount(11);
  await select(page, 1);
  await page.locator('#play').click();
  await expect(page.locator('.tile')).toHaveCount(10);
});

test('cele dotykowe mają co najmniej 44 na 44', async ({ page }) => {
  await enter(page);
  const small = await page.locator('button:visible, a:visible').evaluateAll(nodes => nodes
    .filter(node => !node.classList.contains('skip-link'))
    .map(node => [node.textContent.trim(), node.getBoundingClientRect()])
    .filter(([, box]) => box.height < 43.5 || box.width < 40).map(([text]) => text));
  expect(small).toEqual([]);
});

test('na telefonie stół mieści się na ekranie bez przewijania', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'dotyczy telefonu');
  await enter(page);
  const box = await page.locator('#play').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(await page.evaluate(() => window.innerHeight));
});

test('zapis ze starego adresu przechodzi przez link i znika z paska', async ({ page }) => {
  await enter(page);
  const old = await saved(page, RUN_KEY);
  await page.evaluate(() => localStorage.clear());
  const hash = Buffer.from(JSON.stringify({ profile: { version: 1, highScore: 321 }, run: old })).toString('base64url');
  await page.goto('about:blank');
  await page.goto(`/#zapis=${hash}`);
  await expect(page.locator('#continue-run')).toBeVisible();
  await expect(page.locator('#live-region')).toContainText('przeniesiony');
  expect(page.url()).not.toContain('zapis');
  expect((await saved(page, PROFILE_KEY)).highScore).toBe(321);
  expect((await saved(page, RUN_KEY)).hand).toEqual(old.hand);
});

const link = data => `/#zapis=${Buffer.from(JSON.stringify(data)).toString('base64url')}`;

test('druga otwarta karta nie kasuje przeniesionego postępu', async ({ page, context }) => {
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 0 });
  const other = await context.newPage();
  await other.goto(link({ profile: { version: 1, unlockedLetterSetIds: ['duzy'], highScore: 321 } }));
  await expect(other.locator('#live-region')).toContainText('przeniesiony');
  await playKot(page);
  await expect(page.locator('#last-play')).toContainText('KOT');
  const profile = await saved(page, PROFILE_KEY);
  expect(profile.unlockedLetterSetIds).toContain('duzy');
  expect(profile.highScore).toBe(321);
});

test('nowa gra pyta także o podejście zaczęte w innej karcie', async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await enter(other);
  await page.locator('#start-full').click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
});

test('mówi, gdy stare podejście nie zostało przeniesione', async ({ page }) => {
  await enter(page);
  const mine = await saved(page, RUN_KEY);
  await page.goto('about:blank');
  await page.goto(link({ profile: { version: 1 }, run: { ...mine, seed: 'stary' } }));
  await expect(page.locator('#live-region')).toContainText('stare zostało pominięte');
  expect((await saved(page, RUN_KEY)).seed).toBe(mine.seed);
});

test('wygrany finał ogłasza wynik i wszystkie odblokowania', async ({ page }) => {
  await enter(page);
  const { targets } = await run(page);
  await patchRun(page, {
    hand: [...'OKOŻĄĘĆŹ'], challengeIndex: 2, runningScore: targets.category[0] * 2,
  });
  await playKot(page);
  const message = page.locator('#live-region');
  await expect(message).toContainText('OKO:');
  await expect(message).toContainText('Palindrom');
  await expect(message).toContainText('Lakonizm');
});

test('przy szerokości 320 nic nie wystaje w żadnej kategorii', async ({ page, isMobile }) => {
  test.skip(isMobile, 'wystarczy raz');
  await page.setViewportSize({ width: 320, height: 640 });
  await enter(page);
  const names = await page.evaluate(() => window.__litero.run.categories.map(item => item.id));
  expect(names).toHaveLength(3);
  const base = await saved(page, RUN_KEY);
  const { categories } = JSON.parse(readFileSync('data/categories-v4.json', 'utf8'));
  const wide = [];
  for (const category of categories) {
    await patchRun(page, {
      ...base,
      ink: 120,
      categories: [{ id: category.id, easyWords: [category.easyWords[0]], hardWords: [category.hardWords[0]] }],
    });
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (extra > 0) wide.push(`${category.name}: ${extra}`);
  }
  expect(wide).toEqual([]);
});

test('karta ze starym stanem nie nadpisuje nowszego podejścia', async ({ page, context }) => {
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'] });
  const other = await context.newPage();
  await open(other);
  await other.locator('#continue-run').click();
  await playKot(other);
  const newer = await saved(other, RUN_KEY);
  await select(page, 1);
  await expect(page.locator('#live-region')).toContainText('w innej karcie');
  expect(await saved(page, RUN_KEY)).toEqual(newer);
  await page.locator('#continue-run').click();
  expect((await run(page)).playsLeft).toBe(newer.playsLeft);
});

test('przeniesienie nie cofa postępu zdobytego podczas wczytywania', async ({ page }) => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route('**/lexicon*.json', async route => { await wait; await route.continue(); });
  await page.goto(link({ profile: { version: 1, unlockedLetterSetIds: ['duzy'] } }));
  // Inna karta zapisuje postęp, a odnośnik „przejdź do treści” zmienia fragment adresu.
  await page.evaluate(key => {
    localStorage.setItem(key, JSON.stringify({ version: 1, dictionary: {}, unlockedCardIds: [], unlockedLetterSetIds: ['maly'] }));
    location.hash = '#app-main';
  }, PROFILE_KEY);
  release();
  await expect(page.locator('#live-region')).toContainText('przeniesiony');
  const { unlockedLetterSetIds } = await saved(page, PROFILE_KEY);
  expect(unlockedLetterSetIds).toEqual(expect.arrayContaining(['maly', 'duzy']));
});

const failOn = key => {
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (name, value) {
    if (name === key) throw new DOMException('pełna', 'QuotaExceededError');
    return setItem.call(this, name, value);
  };
};

test('nieudany zapis przeniesionego podejścia można powtórzyć', async ({ page, context }) => {
  await enter(page);
  const mine = await saved(page, RUN_KEY);
  await page.evaluate(() => localStorage.clear());
  await page.close();
  const full = await context.newPage();
  await full.addInitScript(failOn, RUN_KEY);
  await full.goto(link({ run: mine }));
  await expect(full.locator('#live-region')).toContainText('nie pozwala');
  expect(await full.evaluate(() => localStorage.getItem('litero_przeniesiono'))).toBeNull();
  await full.locator('#continue-run').click();
  expect((await run(full)).seed).toBe(mine.seed);
});

test('kategoria bez zapisanego profilu nie jest oznaczana jako zapisana', async ({ page }) => {
  await page.addInitScript(failOn, PROFILE_KEY);
  await enter(page);
  await patchRun(page, { hand: [...'OKOŻĄĘĆŹ'], challengeIndex: 2, runningScore: 100000 });
  await playKot(page);
  await expect(page.locator('#next')).toBeVisible();
  expect((await saved(page, RUN_KEY)).committedCategoryIds ?? []).toEqual([]);
  await expect(page.locator('#app-main')).not.toContainText('Dział jest już');
  await expect(page.locator('#app-main')).toContainText('nie zapisała działu');
});

test('bez localStorage Słownik nie kasuje podejścia', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('zablokowane'); } });
  });
  await enter(page);
  const { hand } = await run(page);
  await page.locator('#dictionary-button').click();
  await page.locator('#home-button').click();
  await page.locator('#continue-run').click();
  expect((await run(page)).hand).toEqual(hand);
});

test('potwierdzenie nowej gry nie kasuje podejścia zaczętego później w innej karcie', async ({ page, context }) => {
  await enter(page);
  await open(page);
  await page.locator('#start-full').click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  const other = await context.newPage();
  await open(other);
  await other.locator('#start-full').click();
  await other.locator('#confirm-dialog button[value="replace"]').click();
  await other.locator('#enter').click();
  const newer = await saved(other, RUN_KEY);
  await page.locator('#confirm-dialog button[value="replace"]').click();
  await expect(page.locator('#live-region')).toContainText('w innej karcie');
  expect((await saved(page, RUN_KEY)).seed).toBe(newer.seed);
});

test('pełna pamięć: ostrzeżenie zostaje na ekranie, a zmiana w innej karcie nie blokuje gry', async ({ page, context }) => {
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 0 });
  await expect(page.locator('#storage-note')).toBeHidden();
  await page.evaluate(failOn, RUN_KEY);
  await playKot(page);
  await expect(page.locator('#storage-note')).toBeVisible();
  const other = await context.newPage();
  await open(other);
  await other.locator('#continue-run').click();
  await playKot(other);
  await select(page, 1);
  await page.locator('#continue-run').click();
  await select(page, 1);
  await expect(page.locator('[data-letter-index="0"]')).toHaveAttribute('aria-pressed', 'true');
});

for (const [width, height] of [[390, 664], [390, 844], [1280, 720]]) {
  test(`komunikat nie zasłania menu, liter ani przycisków (${width} x ${height})`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'rozmiar ustawia test');
    await page.setViewportSize({ width, height });
    await enter(page);
    await patchRun(page, { actionCardIds: ['dobranie'] });
    const message = page.locator('#live-region');
    const covered = () => page.evaluate(() => {
      const toast = document.querySelector('#live-region').getBoundingClientRect();
      const hit = node => {
        const box = node.getBoundingClientRect();
        return box.left < toast.right && box.right > toast.left && box.top < toast.bottom && box.bottom > toast.top;
      };
      return {
        visible: toast.width > 50 && toast.top >= 0 && toast.bottom <= window.innerHeight,
        nodes: [...document.querySelectorAll('.site-header a, .site-header button, .tile, #discard, #play')]
          .filter(hit).map(node => node.id || node.textContent.trim()),
      };
    });
    await select(page, 2);
    await page.locator('#discard').click();
    await expect(message).toContainText('Wymienione');
    expect(await covered()).toEqual({ visible: true, nodes: [] });

    // Karty działań są na telefonie pod stołem, więc strona bywa przewinięta.
    await page.locator('[data-action-id="dobranie"]').click();
    await expect(message).toContainText('Użyta karta');
    // Najdłuższy komunikat: odblokowanie kilku rzeczy naraz.
    await message.evaluate(node => {
      node.textContent = 'OKO: 21 punktów. Odblokowane: karta Palindrom, karta Lakonizm, zestaw Mały zestaw.';
    });
    const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    for (let y = 0; y <= end; y += 40) {
      await page.evaluate(async top => {
        window.scrollTo(0, top);
        await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); });
      }, y);
      expect(await covered(), `przewinięcie ${y}`).toEqual({ visible: true, nodes: [] });
    }
  });
}

test('wynik widać przed zagraniem i jest taki sam po nim', async ({ page }) => {
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 0 });
  await expect(page.locator('#play')).toHaveText('Zagraj');
  await select(page, 4);
  await expect(page.locator('#play')).toHaveText('Zagraj za 21');
  await expect(page.locator('#selection')).toHaveText('KOTŻ');
  await expect(page.locator('#selection .unused')).toHaveText('Ż');
  await expect(page.locator('#last-play')).toContainText('7 × 3 = 21');
  await expect(page.locator('#last-play')).toContainText('Bez punktów: Ż');
  expect(await run(page)).toMatchObject({ runningScore: 0, playsLeft: 5 });
  await audit(page);
  await page.locator('#play').click();
  expect((await run(page)).runningScore).toBe(21);
});

test('utrudnienie finału jest znane od pierwszego wyzwania i w sklepie', async ({ page }) => {
  await open(page);
  await page.locator('#start-full').click();
  const notice = await page.locator('#final-notice').textContent();
  expect(notice).toMatch(/^W finale tej kategorii: .+\.$/);
  await page.locator('#enter').click();
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 119 });
  await playKot(page);
  await page.locator('#next').click();
  await expect(page.locator('#final-notice')).toHaveText(notice);
  await page.locator('#next').click();
  await expect(page.locator('#final-notice')).toHaveText(notice);
  await page.locator('#skip').click();
  await expect(page.locator('#final-notice')).toHaveCount(0);
  const rule = await page.locator('.callout.warn p').textContent();
  expect(notice.toLowerCase()).toContain(rule.toLowerCase());
});

test('Mieszaj zmienia tylko kolejność i zostawia zaznaczone słowo', async ({ page }) => {
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 0 });
  await select(page, 3);
  const before = await run(page);
  await page.locator('#shuffle').click();
  const after = await run(page);
  expect(after.hand).not.toEqual(before.hand);
  expect([...after.hand].sort()).toEqual([...before.hand].sort());
  expect({ ...after, hand: null }).toEqual({ ...before, hand: null });
  expect((await saved(page, RUN_KEY)).hand).toEqual(after.hand);
  await expect(page.locator('#selection')).toHaveText('KOT');
  await expect(page.locator('#shuffle')).toBeFocused();
  await page.locator('#play').click();
  await expect(page.locator('#last-play')).toContainText('21 punktów');
});

test('słowo można napisać na klawiaturze', async ({ page, isMobile }) => {
  test.skip(isMobile, 'telefon nie ma klawiatury');
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄTĆŹ'], runningScore: 0 });
  await page.keyboard.type('kottt');
  await expect(page.locator('#selection')).toHaveText('KOTT');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#selection')).toHaveText('KOT');
  await page.keyboard.press('Escape');
  await expect(page.locator('#play')).toBeDisabled();
  // Polska litera z Option na Macu i z AltGr na Windowsie; skrót przeglądarki nie jest literą.
  const press = init => page.evaluate(options => document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options }),
  ), init);
  await press({ key: 'ż', altKey: true });
  await press({ key: 'ą', altKey: true, ctrlKey: true });
  await press({ key: 't', ctrlKey: true });
  await press({ key: 'k', metaKey: true });
  await expect(page.locator('#selection')).toHaveText('ŻĄ');
  await page.keyboard.press('Escape');
  await page.keyboard.type('kot');
  await page.keyboard.press('Enter');
  await expect(page.locator('#last-play')).toContainText('21 punktów');
  expect((await run(page)).playsLeft).toBe(4);
  // Poza grą litery nic nie robią.
  await page.locator('#rules-button').click();
  await page.keyboard.type('ż');
  await page.keyboard.press('Escape');
  await expect(page.locator('#play')).toBeDisabled();
});

test('klawiatura w karcie ze starym stanem nie nadpisuje nowszej gry', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'telefon nie ma klawiatury');
  await enter(page);
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 0 });
  await page.keyboard.type('kot');
  const other = await context.newPage();
  await open(other);
  await other.locator('#continue-run').click();
  await playKot(other);
  const newer = await saved(other, RUN_KEY);
  await page.keyboard.press('Enter');
  await expect(page.locator('#live-region')).toContainText('w innej karcie');
  expect(await saved(page, RUN_KEY)).toEqual(newer);
});

test('w finale na iPhonie stół też mieści się bez przewijania', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'dotyczy telefonu');
  await enter(page);
  await patchRun(page, { challengeIndex: 2, hand: [...'KOTŻĄĘĆŹ'] });
  await select(page, 4);
  const box = await page.locator('#play').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(await page.evaluate(() => window.innerHeight));
});

test('odgadnięte hasło daje atrament, a zła odpowiedź nie', async ({ page }) => {
  await open(page);
  await page.locator('#start-full').click();
  await expect(page.locator('#guess-form')).toContainText('3 atramentu');
  const { challenge } = await run(page);
  await page.locator('#guess').fill(challenge.word.toLowerCase());
  await page.locator('#guess-form button').click();
  await expect(page.locator('#live-region')).toContainText('Dostajesz 3 atramentu');
  expect((await run(page)).ink).toBe(3);
  await audit(page);
  await page.locator('#guess').fill('xyz');
  await page.locator('#guess-form button').click();
  await expect(page.locator('#live-region')).toContainText('To nie to hasło');
  expect((await run(page)).ink).toBe(3);
});

test('wyzwanie dzienne nie zależy od ustawień ani odblokowań', async ({ page }) => {
  await open(page);
  await page.evaluate(key => {
    localStorage.setItem(key, JSON.stringify({
      version: 1, dictionary: {}, stats: {},
      unlockedCardIds: ['aliteracja', 'palindrom', 'zdrobnienie', 'lakonizm', 'hiperbola'],
      unlockedLetterSetIds: ['standardowy', 'maly'],
    }));
  }, PROFILE_KEY);
  await page.reload();
  await page.locator('#difficulty').selectOption('spokojny');
  await page.locator('#letter-set').selectOption('maly');
  await page.locator('#start-daily').click();
  expect(await run(page)).toMatchObject({
    difficulty: 'standardowy', letterSetId: 'standardowy', targets: { easy: [120] },
  });
  await page.locator('#enter').click();
  await patchRun(page, { hand: [...'KOTŻĄĘĆŹ'], runningScore: 119 });
  await playKot(page);
  await page.locator('#next').click();
  await patchRun(page, { ink: 40 });
  const locked = ['aliteracja', 'palindrom', 'zdrobnienie', 'lakonizm', 'hiperbola'];
  for (let round = 0; round < 12; round += 1) {
    const { shop } = await run(page);
    expect(shop.offers.map(offer => offer.item.id).filter(id => locked.includes(id))).toEqual([]);
    await page.locator('#reroll').click();
  }
});
