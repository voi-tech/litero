# litero

Polska gra słowna w przeglądarce. Układasz słowa z liter, zbierasz punkty
i odkrywasz hasła, które zostają w Twoim Słowniku. Bez konta i bez śledzenia.

Gra: <https://litero.voitech.lol>. Przewodnik gracza:
<https://voitech.lol/projekty/litero/>.

## Zasady w skrócie

- Zwykła gra ma 3 kategorie, a wyzwanie dzienne jedną. Kategoria to Łatwe
  słowo, Trudne słowo i finał z utrudnieniem.
- Przed wyzwaniem widać definicję hasła. Można je odgadnąć i pominąć wyzwanie
  z premią (3 atramentu i dodatkowe zagranie) albo pominąć je ze stratą.
  Finału nie można pominąć.
- Zagranie może zawierać kilka słów. Gra czyta je od lewej i zawsze bierze
  najdłuższe. Po pierwszym nierozpoznanym fragmencie reszta liter przepada.
  Gdy nie ma żadnego słowa, punktuje najlepsza litera.
- Za wygraną jest atrament na karty, a pokonany finał zapisuje dział Słownika.
- Odblokowania liczą się tylko w zwykłej grze. Wyzwanie dzienne ma dla
  wszystkich poziom Standardowy, zestaw Standardowy i karty dostępne od początku.

Pełne zasady z tabelą punktów są w grze, pod przyciskiem „zasady”.

## Uruchomienie

```bash
npm ci
npm run dev
npm test           # zasady, słownik, zapis
npm run test:e2e   # build i przeglądarka: komputer oraz iPhone
npm run build      # wynik w dist/
```

## Budowa

- `src/v4-table.js`: przebieg podejścia (losowanie, zagranie, karty działań).
  Losowanie zależy tylko od ziarna i numeru dobrania.
- `src/litero-v4.js`, `v4-play.js`, `v4-scoring.js`, `v4-shop.js`: etapy,
  analiza słów, punkty, sklep.
- `src/v4-persistence.js`: zapis w `localStorage` (`litero_run_v4`,
  `litero_profile_v1`). Z zapisu brane są tylko liczby i identyfikatory.
- `src/main.js`, `src/styles/`: ekrany i wygląd. Wartości w `tokens.css`
  pochodzą ze strony voitech.lol.
- `src/sw.js`, `vite.config.mjs`: gra działa bez sieci po pierwszej wizycie.

## Słownik

`data/lexicon.json` powstaje ze słownika SGJP (Morfeusz 2) i listy częstości
wordfreq. Zawiera formy od 2 do 8 liter, bez nazw własnych, skrótów
i wulgaryzmów.

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-lexicon.txt
.venv/bin/python scripts/build-lexicon.py
```

Źródła i licencje: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Wydanie

Gra jest w projekcie `litero` na Cloudflare Pages. Push na `main` jej nie
aktualizuje, wgrywa się ją osobno:

```bash
npm test && npm run test:e2e
npx wrangler@4 pages deploy dist --project-name litero --branch main
```

Numer wydania (RR.M.N) jest w `package.json`.

## Zmiana adresu

Gra była pod `literogame.vercel.app`. Vercel publikuje teraz tylko katalog
`przekierowanie/` (`vercel.json`): strona przekazuje zapis gracza na nowy adres
we fragmencie `#zapis=`, który nie trafia na serwer. `src/transfer.js` sprawdza
go i łączy z postępem pod nowym adresem, nigdy go nie cofając.
