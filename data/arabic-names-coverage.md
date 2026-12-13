# Arabic name coverage: clubs

> Status, tiers and what is permanently capped: see `data/arabic-names-status.md`.

Status on 13 December 2026. This note exists so the same search is not repeated next month.

## Where the gap came from

The app exported a fixture window with 972 club IDs. 415 of them had no Arabic label and a Latin feed name. That gap belongs to the app's dataset, which covers leagues the site does not: Italian Serie D, German Oberliga, Spanish Segunda Federación, Turkish 2. Lig, women's leagues and lower divisions. None of the 415 appears in the site's own 24 competitions, so nothing here changes a site match page today.

## Result

- 76 of the 415 now have a verified Arabic name in `data/arabic-names.v1.json` (`clubs` map, `tier: verified`).
- 339 stay Latin. They are not unresolved: the Arabic source does not exist.

Why the tail cannot be closed: the method is the club's own Arabic Wikipedia article, or an official Arabic club or league source. For the remaining 339 the club has no article on Arabic Wikipedia, no Arabic label in Wikidata, and no official Arabic source. Wikidata SPARQL over all 339 (English label plus `skos:altLabel`, restricted to association football clubs) returned 6 candidates and only 4 survived identity review. Exact-title `langlinks` over all 415 returned 103 hits, of which 68 survived review.

## Method that worked

1. English Wikipedia article for the club, exact title first, then common prefixes (`FC`, `FK`, `NK`, `CF`, `CD`, `SC`, `AC`, `SV`, `K`) and suffixes (`FC`, `F.C.`, `CF`, `SC`, `FK`).
2. Take the Arabic `langlinks` title; require an Arabic script title and a description naming a football club.
3. Disambiguate with the export's `country` and `competition` columns before accepting. Reserve, women's, youth and multi-sport parent articles are rejected even when the langlink is Arabic.
4. Record the Arabic article URL as `source` on the entry.
5. Pace Wikimedia requests at one per second with `User-Agent: AlmalabBot/1.0 (mowalidc@gmail.com)`. A missing descriptive UA returns 403; 429 means the rate limit was crossed, so honour `Retry-After` in seconds before the next request.

## Rejected on purpose, do not re-add

- `Cavaliers` (Benin) resolves to the English Civil War article; `Bra` resolves to an undergarment.
- Italian rows that resolve to the city: Bari, Ravenna, Prato, Asti, Brindisi, Desenzano, Borgosesia, Budoni, Fiorenzuola, Campodarsego, Muro, and similar.
- `Delmenhorst` resolves to the town, not the club.
- `Hansa Rostock II` and `SC Paderborn 07 II` resolve to the first teams.
- `VfB Stuttgart` in the women's league resolves to the men's club.
- `Ankaraspor` resolves to the obsolete عثمانلي سبور label; the club is not called that now.
- `Citta di Varese` resolves to the older Varese FC article.

## Tools in this repository

Nothing in the build depends on this note. The dictionary is read by `tools/build-pages.mjs` and by the app.

## Event text and the referee (13 December 2026)

The provider does not localize these. `/incidents/soccer/<id>` and `/info/soccer/<id>` return byte-identical English with `locale=ar`; only `/lineups/soccer/<id>` returns Arabic. Verified on match 1857576: incidents 1,350 bytes with zero Arabic characters in both locales, referee "Mahmoud Nagi" in both.

So the event names are resolved the same way as the lineup names: the player dictionary by id, then the club-scoped squad map from `data/names-ar.json`, then Latin. That means a match page reads Arabic end to end only when the players themselves have a verified Arabic name; for clubs with no Arabic squad source, the lineup, the goals and the cards all stay Latin together. Transliteration is not used to fill the gap.

The referee has no Arabic source at all today. If the app's referee mapping is shared, wire it the same way: verified entries only, Latin otherwise.
