# Rankrillion

**Seven prompts a day. Any eligible country or city scores. The closer to #1, the deeper the tier.**

Rankrillion is a daily data-ranking game built from the [rankd](https://github.com/MichaelYao88/rankd) country and city tables. Prompts read **“Name a ___ with ___”**: the blank is an optional **frame** (who qualifies) and the rest is a **metric** plus direction. You name any eligible country or city — its rank on the metric decides your tier. Some prompts are frameless, some use broad frames like *outside Europe*, and some exclude the top 3 ranked answers.

Live site: **https://michaelyao88.github.io/rankrillion/**

## How scoring works

Cuts are **percentage-based**, anchored to the original 196-country ladder: a 196-answer field gives the classic rank column below, while larger city/frame fields scale the cutoffs proportionally and small region fields keep at least one answer per tier until they run out. Exact cutoffs are computed per prompt and frozen.

| Tier | 196-country reference | General cutoff | Points |
|---|---|---|---:|
| 💎 **One in a Rankrillion** | #1 | unique #1 only | 100 |
| ⛏️ **Deep Cut** | #2–3 | top ~1.53% | 85 |
| 🎥 **IshowSpeed** (Cultural Ambassador) | #4–9 | top ~4.59% | 60 |
| 🛂 **Immigrant** | #10–19 | top ~9.69% | 30 |
| 🧳 **Tourist** | #20–40 | top ~20.41% | 15 |
| 🧍 **NPC** | #41+ | rest | 10 |

- Ties use competition ranking and stay together.
- If #1 is tied, there is no One in a Rankrillion for that prompt; every entry through the Deep Cut cutoff gets Deep Cut.
- Maximum per day is **700** — seven One in a Rankrillions.
- Examples: a 1,200-answer field cuts at ranks 19 / 56 / 117 / 245. A 55-answer field cuts at ranks 2 / 3 / 6 / 12.

## What's in a day

- 7 prompts: 4 country + 3 city, shuffled.
- 25 seconds and **one valid answer** per prompt. Invalid answers are blocked with an error and do not score or end the prompt; keep trying until the clock hits zero.
- Any eligible answer scores; 5–1,500 eligible entries per prompt (subregion frames like East Asia are small; large city tables are percentage-scaled).
- **Sensitive topics are unlocked and heavily scheduled:** 2–3 of the 4 country prompts each day use sensitive datasets (crime, drugs, suicide, sexuality, religion, political opinion, mature data, and more), plus sensitive city metrics; the rest of the day is lighter. Prompt cards mark them with a **Sensitive topic** chip. Explicit child-abuse datasets are excluded.
- After each accepted answer: tier, points, top five, frame rule, metric source and caveat.
- Same prompts for everyone, rolled over at 00:00 UTC.
- No accounts, no backend, no trackers. Progress is saved in `localStorage` (`rankrillion:v5:<date>`).
- **Real places only:** administrative regions, provinces, prefectures, districts, counties, townships, cantonments and arrondissements are dropped from city tables. The 4,620-row WHO PM2.5 table is resolved onto the core city tables (keeping the highest reading where service-area rows collapse), so labels like “Riyadh Region” disappear instead of masquerading as cities.

## Repo layout

```text
content/
  countries.json         196-country snapshot from rankd country_attributes.csv
  catalog.json           normalized metric rows from rankd (92 country + 21 city metrics; 26 sensitive)
  metrics.json           curated metric allowlist and prompt wording (sensitive flags)
  frames.json            110 frame definitions (56 country incl. USA context-only + 54 city), including 6 outside-* country frames and frameless all-country/all-city frames
  clubs.json             10 curated club/culture memberships (EU, OECD, NATO, Arab League, former communist, island nations, …)
  regions.json           16 UN M49 subregions (East/Southeast/South/Central/Western Asia, African/European subregions, Central America, Caribbean)
  country-aliases.json   common country name aliases
  city-aliases.json      common city aliases
PLAN.md                  founding plan and decisions log
src/                     static site (index, archive, how-to-play, sources, about)
  app.mjs                daily game UI
  game-core.mjs          pure rules, matching, scoring, sharing
  data/
    schedule.json        frozen 30-day schedule (2026-12-22 → 2027-01-20)
    days/YYYY-MM-DD.json frozen daily puzzles
    sources.json         generated sources page data
    places.json          autocomplete registry (countries + all cities in city datasets)
tools/
  sync-rankd.mjs         snapshot rankd into content/
  build-days.mjs         compute candidates, schedule days, write frozen files
  validate.mjs           structural checks
tests/                   node:test suite
.github/workflows/       CI + GitHub Pages deploy
```

## Local development

Requires Node 22+.

```bash
npm run check          # validate content, verify frozen days match, run tests
npm test               # just the tests
npm run check:days     # dry-run verify src/data/days matches the deterministic build
npm run build:days     # regenerate and overwrite frozen days (--write --force)
```

Serve the static site locally:

```bash
python -m http.server 8123 --directory src
# open http://127.0.0.1:8123/
```

## Updating data

The site is self-contained; rankd is only needed when refreshing the snapshot.

```bash
node tools/sync-rankd.mjs --rankd ../rankd
node tools/build-days.mjs --write --force
npm run check
```

`sync-rankd.mjs` records the rankd git commit in `content/catalog.json` and `src/data/schedule.json`. Regenerate days only before they go live: once a date has passed, its day file is frozen.

### Adding or changing a frame or metric

- Edit `content/frames.json` or `content/metrics.json`.
- Run `node tools/sync-rankd.mjs --rankd ../rankd` if you added a dataset ID.
- Run `node tools/build-days.mjs --write --force` and `npm run check`.

Frames can be:

- `all` — any country/city in the data; `frameless: true` on the two worldwide frames so the UI drops the frame box and prompt reads “Name a country/city…”.
- `countryAttr` — condition on a country attribute (continent, region, population, landlocked, monarchy, …).
- `countryMetric` — income bands from GDP per capita.
- `countryNot` — complement of another country frame (`outside-europe`, `outside-asia`, `outside-africa`, `outside-north-america`, `outside-south-america`, `outside-oceania`).
- `club` — curated membership set from `content/clubs.json` or `content/regions.json` (EU, OECD, NATO, Arab League, former communist countries, island nations, language groups, left-hand traffic, UN M49 subregions, …).
- `cityCapitals` — capital keys from the national capitals table.
- `cityMetric` — metro population bands (megacities, big metros, million-plus metros).
- `cityCountry` — city whose country is in a country frame (including the outside-* frames).
- `cityAllOf` — intersection of city frames.

Frames are meant to be instantly recognisable groups — geography, population bands, income, clubs, language and history — not arbitrary thresholds on another dataset.

A prompt can also carry **`excludedTop: 3`** on broad frames (worldwide and outside-*): the top three ranks on the metric are removed from the eligible set and everyone else is re-ranked, giving a fresh #1. Broad-frame candidates are generated both with and without this twist, sharing one pair slot so the normal and excluded variants never both appear.

Prompt copy is generated as `Name <frame article noun> with <metric comparative phrase>.` (or `that has`/`and has` after “without”/relative-clause frames), e.g. “Name a country outside Europe with more alcohol drunk per person (top 3 excluded).” The subline is the “X goes deeper” line.

Scheduler rules currently: pair `(metric, frame)` never repeats in the 30-day schedule (normal/excluded variants share a slot); same metric is at least 4 days apart; same frame at least 3 days apart; no repeated frame or metric within a day; 5–1,500 eligible entries; at least `min(5, eligible)` distinct values; 2–3 sensitive country prompts per day minimum/maximum; sensitive metrics are weighted 4× for remaining slots; frameless frames get an 8× weight so plain worldwide prompts recur. See `tools/build-days.mjs`.

## Deployment

`main` is deployed to GitHub Pages by `.github/workflows/pages.yml`, which runs `npm run check` and uploads `src/` as the site artifact. CI runs `npm run check` on every push and pull request.

## Credits and open items

- Format inspired by [Krillion](https://krillion.io); Rankrillion has its own prompts, data, scoring model and visuals.
- Tier names are meme labels, not endorsements. Not affiliated with IshowSpeed.
- No licence file has been chosen yet. Treat the repo as all-rights-reserved until a licence is added.
- Taiwan is excluded from the 196-country table for v1 because it is absent from rankd's `country_attributes.csv`; see `PLAN.md`.
