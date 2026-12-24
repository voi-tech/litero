#!/usr/bin/env python3
"""Buduje słownik gry z danych Morfeusza 2/SGJP.

O tym, czy ciąg jest polskim słowem, decyduje wyłącznie Morfeusz. wordfreq
dostarcza kandydatów i ich częstość: najczęstsze słowa trafiają do puli
``common``, z której gra losuje gwarantowane słowo w ręce.

Odrzucane są: ciągi nieznane Morfeuszowi, skróty, nazwy własne, wulgaryzmy,
słowa wyłącznie pogardliwe oraz lista rodzinna (DENIED_LEMMAS).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import morfeusz2
from wordfreq import top_n_list

ROOT = Path(__file__).resolve().parents[1]
CATEGORIES = ROOT / "data/categories-v4.json"
OUTPUT = ROOT / "data/lexicon.json"

CANDIDATE_LIMIT = 2_000_000
COMMON_LIMIT = 20_000
WORD_RE = re.compile(r"^[a-ząćęłńóśźż]{2,8}$")

# Gra jest rodzinna (10+). Morfeusz oznacza wulgaryzmy, ale nie słownictwo
# seksualne ani wyzwiska, które mają też neutralne znaczenie.
DENIED_LEMMAS = set("""
burdel bzykać cipa cipka ciota cwel cyc cycek cygan czarnuch ćpun debil downik
dupa dupcia dupek dupka dziwka fiut gwałciciel gwałcić gwałt idiota kretyn
kutas lesba masturbacja murzyn onanista orgazm orgia pedał pedofil pedofilia
penis pizda porno pornol pornos pornus prostytutka ruchać seks seksić sperma
szczać szmaciura sutek wagina wytrysk zgwałcić żyd żydek żydowa żydzić
""".split())

# Słowa z rzadkim znaczeniem wulgarnym, których zwykłe znaczenie jest neutralne.
VULGAR_EXEMPT = {"wał", "flet", "kapucyn", "bladź", "zadymać"}

DIMINUTIVES = set("""
aniołek autko babcia bajeczka baranek beczułka biureczko braciszek brzuszek
buciczek bucik buzia bułeczka chatka chłopaczek chłopczyk chlebek chmurka
chusteczka ciasteczko córeczka córka czapeczka deseczka diabełek dołek domeczek
domek drzewko dywanik dziadek dziadziuś dzbanek dzbanuszek dziewczynka dzwonek
dzwoneczek fotelik garnek garnuszek gałązka główka gniazdko grzybek guziczek
gwiazdka gwiazdeczka jabłuszko jagódka jajeczko jajko języczek kaczuszka
kamyczek kamyk kapelusik karteczka kawałeczek kawusia kieliszek kluczyk kocyk
kogucik kołderka kółeczko kółko konik koniczek koszyczek koszyk kotek koteczek
kózka krówka krzaczek krzesełko książeczka książka księżyczek kubek kubeczek
kuleczka kurczątko kurka kwiatek kwiatuszek lampka laleczka lalka listek
liścik lisek literka lusterko łapka łóżeczko łyżeczka małpka mamusia
marcheweczka mieszkanko misiaczek miseczka misiek miasteczko morelka motylek
muszelka myszka niedźwiadek nitka nosek nóżka obłoczek obrazek ogonek ogródek
okienko okruszek oczko ołóweczek owieczka paluszek parasolka patyczek pieniążek
piesek pieseczek piłeczka piosenka piosneczka pioseneczka plasterek płatek
płotek podwóreczko pokoik poduszeczka promyczek promyk ptaszek ptaszyna
pudełeczko pudełko rączka rowerek różyczka rybka sarenka serduszko siostrzyczka
skarpetka słoiczek słoik słoneczko słonko słonik słówko sówka srebrko stołek
stolik stoliczek strumyk strumyczek sukieneczka synek syneczek szafeczka szafka
szaliczek szalik szufladka ślimaczek śnieżek świeczka świnka talerzyk tatuś
torebka traweczka uszko wiaderko wianek wianuszek wiaterek wierszyk woreczek
wózeczek wózek wróbelek wujek wujcio zajączek zameczek zamek ząbek zegarek
ziarenko ziółko złotko zupka żabka żołnierzyk żółwik
""".split()) - {
    # Formy zleksykalizowane: dziś nie są odczuwane jako zdrobnienia.
    "książka", "córka", "kubek", "kieliszek", "zamek", "zegarek", "słoik",
    "piosenka", "płatek", "dołek", "garnek", "dzbanek", "kurka", "jajko",
    "wujek", "babcia", "torebka", "skarpetka", "wózek", "stołek", "koszyk",
    "świeczka", "strumyk", "dzwonek", "pudełko", "szalik", "dziadek", "srebrko",
    "morelka", "nitka", "kółko", "szafka",
}

# Kod części mowy w pliku; "*" oznacza słowo wieloznaczne (karty części mowy
# premiują wyłącznie formy jednoznaczne).
PARTS = {
    "rzeczownik": "r",
    "czasownik": "c",
    "przymiotnik": "p",
    "inna": "i",
}
VERB_TAGS = {
    "fin", "bedzie", "aglt", "praet", "impt", "imps", "inf", "pcon", "pant",
    "ger", "pact", "ppas", "winien",
}


def coarse_part(tag: str) -> str:
    head = tag.split(":", 1)[0]
    if head in {"subst", "depr"}:
        return "rzeczownik"
    if head in VERB_TAGS:
        return "czasownik"
    if head in {"adj", "adja", "adjp", "adjc"}:
        return "przymiotnik"
    return "inna"


def base_form(lemma: str) -> str:
    return lemma.split(":", 1)[0]


def analyses_for(morfeusz: morfeusz2.Morfeusz, surface: str) -> list[tuple[str, str]]:
    """Zwraca pary (lemat, część mowy) dopuszczone do gry."""
    result = []
    for _start, _end, (_orth, lemma, tag, names, qualifiers) in morfeusz.analyse(surface):
        if tag.split(":", 1)[0] in {"ign", "brev"}:
            continue
        base = base_form(lemma)
        if base[:1] != base[:1].lower() or any(name != "nazwa_pospolita" for name in names):
            continue
        if base in DENIED_LEMMAS:
            return []
        if any("wulg" in item for item in qualifiers):
            if base not in VULGAR_EXEMPT:
                return []
            continue
        if any("pogard" in item for item in qualifiers):
            continue
        result.append((base, coarse_part(tag)))
    return result


def target_words() -> list[str]:
    data = json.loads(CATEGORIES.read_text(encoding="utf-8"))
    return sorted({
        item["word"].lower()
        for category in data["categories"]
        for pool in ("easyWords", "hardWords")
        for item in category[pool]
    })


def main() -> None:
    morfeusz = morfeusz2.Morfeusz()
    seen: set[str] = set()
    common: dict[str, list[str]] = {}
    rare: dict[str, list[str]] = {}
    diminutives: list[str] = []
    accepted = 0

    for word in top_n_list("pl", CANDIDATE_LIMIT):
        if word in seen or not WORD_RE.fullmatch(word):
            continue
        seen.add(word)
        analyses = analyses_for(morfeusz, word)
        if not analyses:
            continue
        parts = {part for _lemma, part in analyses}
        code = PARTS[parts.pop()] if len(parts) == 1 else "*"
        (common if accepted < COMMON_LIMIT else rare).setdefault(code, []).append(word)
        if any(lemma in DIMINUTIVES and part == "rzeczownik" for lemma, part in analyses):
            diminutives.append(word)
        accepted += 1

    # Hasła kategorii muszą być grywalne, także nazwy (Wawel, Piast).
    present = {word for pool in (common, rare) for words in pool.values() for word in words}
    missing = [word for word in target_words() if word not in present]
    rare.setdefault("r", []).extend(missing)

    payload = {
        "version": 5,
        "source": "Morfeusz 2/SGJP; kandydaci i częstość: wordfreq 3.1.1",
        "license": "Morfeusz 2/SGJP: 2-clause BSD; wordfreq: Apache 2.0, dane częstości CC BY-SA 4.0",
        "sourceLinks": [
            "https://morfeusz.sgjp.pl/doc/license/",
            "https://github.com/rspeer/wordfreq/",
        ],
        "notice": "Pełne informacje o autorstwie i licencjach: THIRD_PARTY_NOTICES.md",
        "common": {code: " ".join(sorted(words)) for code, words in sorted(common.items())},
        "rare": {code: " ".join(sorted(words)) for code, words in sorted(rare.items())},
        "diminutives": " ".join(sorted(diminutives)),
    }
    OUTPUT.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"Zapisano {accepted + len(missing)} form w {OUTPUT}; dołączone hasła: {missing}")


if __name__ == "__main__":
    main()
