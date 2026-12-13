# Arabic names: what the dictionary holds, and what it cannot hold

Status 13 December 2026. Read this before searching for more Arabic names. It records where the data stops and why, so the same work is not repeated.

Live file: `data/arabic-names.v1.json`, served at https://almalab.pages.dev/data/arabic-names.v1.json

## What it holds

- 459 clubs
- 4,877 players
- 1 coach

Live coverage, measured on 13 December 2026 from the rendered pages: Egypt lineup name slots 867 of 928 Arabic (93.4%), events 32 of 108, referees 4 of 4. Fully Arabic pages 17, partly Arabic 17, all-Latin 0. Foreign players across the 24 competitions in the window: 4,377 of 6,837 (64.0%), up from 1,780 (26.0%) before the batch job.

## Tiers, and what each one means for trust

| tier | clubs | players | coaches | what it means |
|---|---|---|---|---|
| `owner-verified` | - | 83 | - | Supplied by Mo himself, the owner of the product, with the provenance recorded in `source` ("Mo, WhatsApp, 13 Dec 2026"). This is the highest tier: a name he typed beats any website, and no script may overwrite it. |
| `verified` | 76 | 766 | 1 | The name was read from a source that names that exact squad or person, and the URL is stored in `source`. Safe to publish: anyone can open the source and check. |
| `provider-ar` | - | 4,028 | - | The provider's own `locale=ar` lineup payload, matched by the same player id we store. The id match is exact, but the provider's Arabic is unreviewed and sometimes wrong (Jeremy Jacquet comes back as سترة، جيريمي). Better than Latin, not editorially checked. |
| no tier | 383 | - | - | Club names carried over from `data/teams-ar.json`, hand-maintained over time, no external URL. These are club names only, never player names. |

No entry exists without a source string. Nothing is transliterated by guess.

## What is capped by the absence of a source

- **Egyptian player names.** The provider returns Latin names for Egyptian players even at `locale=ar` (verified from the raw lineup object: same player id, `Ln: "Abdelsamie Radwan"`). Egypt therefore depends on club sites. Three batches returned 49, 35 and then 6 new ids; four clubs cannot be joined at all: المقاولون العرب (roster page carries no shirt numbers), القناة (site returns 503), طلائع الجيش and بيراميدز (players listed without numbers). Egypt stood at 323 of 488 lineup slots Arabic before Mo began supplying names directly. With his first 27 names it is 747 of 928 (the window doubled when the match-detail backfill ran).
- **Event names (goals, cards) in Egypt.** 31 of 108 event names are Arabic (28.7%) in the same window. This used to read 1 of 108 for a data reason, not a naming one: the stored incident records were written before the incident parser kept the player id, so the dictionary had nothing to match on. fetch-data now re-fetches any finished match whose stored incidents have no player ids, and the records carry ids again. The rest of the event slots are the same Egyptian players who are still Latin in the lineups, so they move as names arrive, not before.
- **Referees.** The provider does not localize `/info`, and no Arabic source was found for Egyptian referees. The map holds 7 names, all non-Egyptian, each from a Wikidata label keyed by the exact Latin name.

## Methods that were tried and did not work, do not repeat

- Joining club-site squads to provider players by shirt number: club numbers and provider numbers are different schemes (8 agree against 117 disagree on Al Masry's squad).
- Joining `egyptianproleague.com` squads (620 players): the same shirt-number mismatch.
- Wikidata SPARQL and exact-title `langlinks` over the 415 club gap: produced 6 and 103 candidates, of which 4 and 68 survived review. The tail has no Arabic source.
- Transliteration by rule: produces plausible Arabic that is wrong in spelling and order, which is the exact complaint that started this work.

## Filling the foreign gap (measured 13 December 2026)

A random sample of 100 still-Latin non-Egyptian players, seed 13, tested against three routes in order:

- Provider `locale=ar` keyed by the same player id: 47 of 100. It works in every competition, not just the big five; the Arabic simply had never been pulled. Run across the whole window it added 2,098 entries in one pass. Names often come back family-name-first with a comma, so the reversal rule must run before anything is written.
- Wikidata through the exact English Wikipedia title and the arwiki sitelink: 8 of the 53 the first step missed. There is no provider-to-QID join key, so this is a name join and only fires on an exact title match. Batched 50 titles per request it added 489 entries.
- Arabic outlets, spot-checked on 20 players: 6 gave a real Arabic name, 5 more had Arabic page furniture with the name still Latin and were refused. Capped at 100 searches per run and only for the big leagues; added 64 entries, 43 arwiki and 21 machine-generated fotmob Arabic.

Extrapolated ceiling for non-Egyptian players: about 77%, with roughly 64% reachable from the first two steps alone. The rest has no Arabic source.

Cost: step a is one request per match (579 in the window), step b is about 100 batched requests, step c is one search per player and is the only expensive one. None of it runs at page render time; the dictionary is a batch artefact.
