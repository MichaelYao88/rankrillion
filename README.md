# Rankrillion

**Seven prompts a day. Any eligible country or city scores. The closer to #1, the deeper the tier.**

Rankrillion is a daily data-ranking game built from the [rankd](https://github.com/MichaelYao88/rankd) country and city tables. Every prompt is a **frame** (who qualifies) plus a **metric** (what ranks them) and a **direction**. You name any country or city in the frame — its rank on the metric decides your tier.

Live site: **https://michaelyao88.github.io/rankrillion/**

## How scoring works

| Tier | Rank in the prompt | Points |
|---|---|---:|
| 💎 **One in a Rankrillion** | unique #1 | 100 |
| ⛏️ **Deep Cut** | #2–3, or #1–3 when #1 is tied | 85 |
| 🎥 **IshowSpeed** (Cultural Ambassador) | #4–9 | 60 |
| 🛂 **Immigrant** | #10–19 | 30 |
| 🧳 **Tourist** | #20–40 | 15 |
| 🧍 **NPC** | #41+ | 10 |

- Ties use competition ranking and stay together.
- If #1 is tied, there is no One in a Rankrillion for that prompt; every entry tied at #1 plus the next rank gets Deep Cut.
- Maximum per day is **700** — seven One in a Rankrillions.

## What's in a day

- 7 prompts: 4 country + 3 city, shuffled.
- 25 seconds and one answer per prompt.
- Any eligible answer scores; 20–1,500 eligible entries per prompt.
- After each answer: tier, points, top five, frame rule and metric source.
- Same prompts for everyone, rolled over at 00:00 UTC.
- No accounts, no backend, no trackers. Progress is saved in `localStorage` (`rankrillion:v2:<date>`).

## Repo layout

```text
content/
  countries.json         196-country snapshot from rankd country_attributes.csv
  catalog.json           normalized metric rows from rankd (68 country + 19 city metrics)
  metrics.json           curated metric allowlist and prompt wording
  frames.json            66 country and city frame definitions
  clubs.json             10 curated club/culture memberships (EU, OECD, NATO, Arab League, former communist, island nations, …)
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

- `all` — any country/city in the data.
- `countryAttr` — condition on a country attribute (continent, region, population, landlocked, monarchy, …).
- `countryMetric` — income bands from GDP per capita.
- `club` — curated membership set from `content/clubs.json` (EU, OECD, NATO, Arab League, former communist countries, island nations, language groups, left-hand traffic, …).
- `cityCapitals` — capital keys from the national capitals table.
- `cityMetric` — metro population bands (megacities, big metros, million-plus metros).
- `cityCountry` — city whose country is in a country frame.
- `cityAllOf` — intersection of city frames.

Frames are meant to be instantly recognisable groups — geography, population bands, income, clubs, language and history — not arbitrary thresholds on another dataset.

Scheduler rules currently: pair `(metric, frame)` never repeats in the 30-day schedule; same metric is at least 4 days apart; same frame at least 3 days apart; no repeated frame or metric within a day; at least 20 eligible entries; 5+ distinct values. See `tools/build-days.mjs`.

## Deployment

`main` is deployed to GitHub Pages by `.github/workflows/pages.yml`, which runs `npm run check` and uploads `src/` as the site artifact. CI runs `npm run check` on every push and pull request.

## Credits and open items

- Format inspired by [Krillion](https://krillion.io); Rankrillion has its own prompts, data, scoring model and visuals.
- Tier names are meme labels, not endorsements. Not affiliated with IshowSpeed.
- No licence file has been chosen yet. Treat the repo as all-rights-reserved until a licence is added.
- Taiwan is excluded from the 196-country table for v1 because it is absent from rankd's `country_attributes.csv`; see `PLAN.md`.
