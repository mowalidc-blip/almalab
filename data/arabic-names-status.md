# Arabic names: what the dictionary holds, and what it cannot hold

Status 13 December 2026. Read this before searching for more Arabic names. It records where the data stops and why, so the same work is not repeated.

Live file: `data/arabic-names.v1.json`, served at https://almalab.pages.dev/data/arabic-names.v1.json

## What it holds

- 459 clubs
- 2,229 players
- 1 coach

Live coverage in the current Egypt window (34 match pages, measured 13 December 2026): 747 of 928 lineup name slots Arabic, 80.5%. Fully Arabic pages 10, partly Arabic 24, all-Latin 0.

## Tiers, and what each one means for trust

| tier | clubs | players | coaches | what it means |
|---|---|---|---|---|
| `owner-verified` | - | 27 | - | Supplied by Mo himself, the owner of the product, with the provenance recorded in `source` ("Mo, WhatsApp, 13 Dec 2026"). This is the highest tier: a name he typed beats any website, and no script may overwrite it. |
| `verified` | 76 | 274 | 1 | The name was read from a source that names that exact squad or person, and the URL is stored in `source`. Safe to publish: anyone can open the source and check. |
| `provider-ar` | - | 1,928 | - | The provider's own `locale=ar` lineup payload, matched by the same player id we store. The id match is exact, but the provider's Arabic is unreviewed and sometimes wrong (Jeremy Jacquet comes back as سترة، جيريمي). Better than Latin, not editorially checked. |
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
