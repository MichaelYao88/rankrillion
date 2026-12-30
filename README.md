# Rankrillion

**Seven prompts a day. Any eligible country or city scores. The closer to #1, the deeper the tier.**

Rankrillion is a daily data-ranking game built from the [rankd](https://github.com/MichaelYao88/rankd) country and city tables. Prompts read **“Name a ___ with ___”**: the blank is an optional **frame** (who qualifies) and the rest is a **metric** plus direction. You name any eligible country or city — its rank on the metric decides your tier. Some prompts are frameless, some use broad frames like *outside Europe*, and every framed prompt excludes the metric's #1 answer so the same metric never repeats the same leaderboard.

Live site: **https://rankrillion.com/**

## How scoring works

Cuts are **percentage-based**, anchored to the original 196-country ladder: a 196-answer field gives the rank column below, while larger fields scale all four cutoffs proportionally. Deep Cut is ~2% wider; Cultural Ambassador, Immigrant and Tourist keep their band widths; NPC is ~2% smaller. Exact cutoffs are computed per prompt and frozen.

| Tier | 196-country reference | General cutoff | Points |
|---|---|---|---:|
| 💎 **One in a Rankrillion** | #1 | unique #1 only | 100 |
| ⛏️ **Deep Cut** | #2–10 | top ~5.1% | 85 |
| 🎥 **Cultural Ambassador** | #11–24 | top ~12.2% | 60 |
| 🛂 **Immigrant** | #25–40 | top ~20.4% | 30 |
| 🧳 **Tourist** | #41–109 | top ~55.6% | 15 |
| 🧍 **NPC** | #110+ | bottom ~44% | 10 |

- Ties use competition ranking and stay together.
- If #1 is tied, there is no One in a Rankrillion for that prompt; every entry through the Deep Cut cutoff gets Deep Cut.
- Maximum per day is **700** — seven One in a Rankrillions.
- Examples: a 1,200-answer field cuts at ranks 62 / 147 / 245 / 668. A 55-answer field cuts at ranks 3 / 7 / 12 / 31.

## What's in a day

- 7 prompts: 5 country + 2 city, shuffled (city capped at 2 per day; frozen archive days before 2026-12-30 keep their original 4+3 line-up).
- 45 seconds and **one valid answer** per prompt. Invalid answers are blocked with an error and do not score or end the prompt; keep trying until the clock hits zero.
- Any eligible answer scores; country prompts need at least 18 eligible answers and city prompts need at least 36 (up to 1,500; large city tables are percentage-scaled).
- **Sensitive topics are unlocked and heavily scheduled:** 2–3 country prompts each day use sensitive datasets (crime, drugs, suicide, sexuality, religion, political opinion, mature data, and more), plus sensitive city metrics; the rest of the day is lighter. Prompt cards mark them with a **Sensitive topic** chip. Explicit child-abuse datasets are excluded.
- After each accepted answer: tier, points, three sample answers — the #1 answer plus seeded picks from ranks 2–5 and 6–9 (no percentage share) — and the metric source and caveat.
- **Lowest** category joins the pool: it reverses a normally-high metric — today's puzzle carries both highest and lowest price-to-income. Most-average prompts were removed.
- **Missing-country bonus:** typing a real country that should be in the table but isn’t (e.g. Taiwan, Hong Kong, Greenland) notes that it’s missing from the dataset and adds **+10 seconds** once per prompt.
- **Size tooltips:** population-size terms in titles and frame labels are dotted; hover or focus shows the exact World Bank 2024 cut (e.g. “Large = population over 50 million”, “Medium-large = population over 30 million”).
- Same prompts for everyone, rolled over at 00:00 UTC.
- No accounts, no backend, no trackers. Progress is saved in `localStorage` (`rankrillion:v7:<date>`).
- **Real big cities only:** city tables keep only cities whose UN WUP metro population is at least 1,000,000; sub-1M cities are dropped from the running. Administrative regions, provinces, prefectures, districts, counties, townships, cantonments and arrondissements are also dropped. The 4,620-row WHO PM2.5 table is resolved onto the core city tables (keeping the highest reading where service-area rows collapse), so labels like “Riyadh Region” disappear instead of masquerading as cities.
- **One city, one name:** the same real city appears under many spellings across datasets (“New York City” vs “New York, NY”/“New York”, “Quebec City” vs “Quebec”, “Taipei” vs “Taipei City”, “Guadalajara” vs “Guadalajara, Mexico”). Each resolves to a single canonical city with one display name and every other spelling as an alias, so any spelling of the same place scores. Different-state US cities stay distinct (“Portland, OR” ≠ “Portland, ME”), as do metro-area labels like “New York, NY-NJ-PA”. The canonical identity lives in `content/city-duplicates.json`.
- **Aliases and spell check:** common names resolve (e.g. England/Scotland/Wales/Northern Ireland → UK), the entry field enables the browser spell checker, and answers match on exact name or alias first; otherwise a normalized Levenshtein similarity ≥ 0.80 (e.g. “Soth Africa” → “South Africa”, “Englnd” → England/UK) is accepted and flagged in the reveal verdict. Inputs under four characters, gibberish, and a known place that isn’t eligible for the prompt are never fuzzy-corrected.
- On city prompts, the answer-type word **city** is highlighted, and if the title also says *country* the frame word is coloured separately so the answer type is clear.
- **Group and climate filters:** countries that qualified for the 2026 FIFA World Cup vs countries that did not, tropical vs non-tropical countries (capital inside/outside the Tropics), **death penalty countries** vs **non-death-penalty countries**, G20 and G7 countries, plus city joins for each (including **cities in G20 countries** and **cities in death penalty countries**).

## Repo layout

```text
content/
  countries.json         196-country snapshot from rankd country_attributes.csv
  catalog.json           normalized metric rows from rankd (96 country + 21 city = 117 metrics; 26 sensitive), including derived McDonald's restaurant counts
  metrics.json           curated metric allowlist and prompt wording (sensitive flags)
  frames.json            144 frame definitions (76 country incl. USA and archival mid-size-or-larger context-only + 68 city), including outside-*, east/west hemisphere, Eurasia, combined Asian regions, FIFA/tropical/G20/G7/death-penalty filters, frameless and population-size frames with tooltips
  clubs.json             14 curated club/culture memberships (EU, OECD, NATO, Arab League, former communist, island nations, G20, G7, FIFA World Cup qualifiers, death penalty countries, …)
  regions.json           16 UN M49 subregions (East/Southeast/South/Central/Western Asia, African/European subregions, Central America, Caribbean) plus 3 combined Asian groupings (West+South, South+Southeast, East+Southeast) and Eurasia (Europe+Asia incl. transcontinental)
  featured.json          featured metric+frame pairs (McDonald's count with large / medium-large / mid-size-or-smaller)
  country-aliases.json   common country name aliases
  city-aliases.json      common city aliases
  city-duplicates.json   same-city variants folded into one canonical city (display name + aliases)
PLAN.md                  founding plan and decisions log
src/                     static site (index, archive, preview, how-to-play, about)
  app.mjs                daily game UI
  game-core.mjs          pure rules, matching, scoring, sharing
  data/
    schedule.json        frozen 30-day schedule (2026-12-22 → 2027-01-20)
    days/YYYY-MM-DD.json frozen daily puzzles
    sources.json         generated sources data for the About page
    places.json          autocomplete registry (countries + all cities in city datasets)
tools/
  sync-rankd.mjs         snapshot rankd into content/
  build-days.mjs         compute candidates, schedule days, write frozen files
  validate.mjs           structural checks
tests/                   node:test suite
.github/workflows/       CI + GitHub Pages deploy
.opencode/skills/rankrillion-build/SKILL.md   project skill with Rankrillion build/scheduling rules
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

`sync-rankd.mjs` records the rankd git commit in `content/catalog.json` and `src/data/schedule.json`. Regenerate days only before they go live: once a date has passed, its day file is frozen. The build pins published days through `FROZEN_THROUGH` (currently `2026-12-29`) verbatim and seeds the scheduler from them.

### Adding or changing a frame or metric

- Edit `content/frames.json` or `content/metrics.json`.
- Run `node tools/sync-rankd.mjs --rankd ../rankd` if you added a dataset ID.
- Run `node tools/build-days.mjs --write --force` and `npm run check`.
- To swap a prompt on a specific day without changing the deterministic schedule, add an entry to `content/schedule-swaps.json` (`date`, `out` metric/frame, `in` metric/frame). The build applies swaps after scheduling and re-checks the cooldown, pair, sensitive-count and top-3 rules; the day files are still generated, so `npm run check:days` stays happy. Example: the 2027-01-02 autism prompt is swapped from `autism|landlocked` to `autism|richer` — “Name a richer country with the highest estimated autism rate.” — using the swap-only `richer` frame (GDP per capita over $40,000; 27 eligible autism countries). That excludes Brunei ($33,153), Japan, South Korea and Spain while keeping Germany, Finland, Australia and other popular rich countries. Swap-only frames are built for the explicit swap and never offered to the scheduler.

Frames can be:

- `all` — any country/city in the data; `frameless: true` on the two worldwide frames so the UI drops the frame box and prompt reads “Name a country/city…”.
- `countryAttr` — condition on a country attribute (continent, region, hemisphere, population, tropical capital latitude, landlocked, monarchy, …). Population-size frames carry `tooltip`/`term` text: **medium = 10–20M range**, **mid-sized = 20M or more**, **medium-large = over 30M**, **large = over 50M**, small = under 10M, giant = over 100M, and mid-size or smaller (≤50M); the UI shows a hover/focus tooltip on the term in the prompt title and frame label. The old `mid-size-or-larger` (≥10M) frame is retained as `contextOnly` for the frozen 2026-12-24 archive prompt and hidden from Sources. Microstates were retired as a category.
- `club` / `countryNot` — group filters from `content/clubs.json`: **G20**, **G7**, **FIFA World Cup qualified** (2026, 46 table countries) vs **not qualified**, **death penalty countries** (Amnesty/Wikipedia 2026 retentionist in law for ordinary crimes, 76 table countries) vs **not retained**, plus tropical vs non-tropical derived from capital latitude. Each has a city join (`in-g20`, `in-g7`, `in-fifa-qualified`, `in-not-fifa-qualified`, `in-tropical`, `in-not-tropical`, `in-death-penalty`, `in-not-death-penalty`).
- `countryMetric` — income bands from GDP per capita.
- `countryNot` — complement of another country frame (`outside-europe`, `outside-asia`, `outside-africa`, `outside-north-america`, `outside-south-america`, `outside-oceania`).
- `club` — curated membership set from `content/clubs.json` or `content/regions.json` (EU, OECD, NATO, Arab League, former communist countries, island nations, language groups, left-hand traffic, UN M49 subregions, …).
- `cityCapitals` — capital keys from the national capitals table.
- `cityMetric` — metro population bands (megacities, big metros, million-plus metros).
- `cityCountry` — city whose country is in a country frame (including the outside-* frames).
- `cityAllOf` — intersection of city frames.

Frames are meant to be instantly recognisable groups — geography, population bands, income, clubs, language and history — not arbitrary thresholds on another dataset.

**Natural frames exclude the metric's #1 answer.** A framed candidate is only kept when the frame's membership does not contain any place tied for #1 on the metric's base ranking. So one-person households (led by Norway) can appear as *outside Europe* (Japan leads), and tallest-building prompts can use frames that actually exclude Dubai rather than reusing the same skyscraper leaderboard. Data-derived scope frames are mandatory and exempt, and curated featured pairs in `content/featured.json` keep their intentional size slices.

Prompt copy is generated as `Name <frame article noun> with <metric comparative phrase>.` (or `that has`/`and has` after “without”/relative-clause frames), e.g. “Name a country outside Europe with the most one-person households.” Metric phrases use “per person” for per-capita figures and superlatives (“the most”, “the highest”, “the fewest”) for direction. The subline is the “X goes deeper” line.

Scheduler rules currently: future days are 5 country + 2 city (at most 2 city prompts); pair `(metric, frame)` never repeats in the 30-day schedule; same metric is at least 4 days apart; same frame at least 3 days apart; no repeated frame or metric within a day (except an explicit standard + lowest pair on the same metric/frame, like today's highest and lowest price-to-income); no two prompts on the same metric share the same top 3 answers; country prompts need at least 18 eligible answers and city prompts at least 36, up to 1,500; at least `min(5, eligible)` distinct values; 2–3 sensitive country prompts per day minimum/maximum; sensitive metrics are weighted 4× for remaining slots; frameless frames get an 8× weight so plain worldwide prompts recur; population-size frames get 3×; feature pairs in `content/featured.json` get an 80× boost from day 2 (McDonald's count with large, medium-large and mid-size-or-smaller frames); new population and group/climate filter frames get a 3× weight. A metric can carry a `weight`. Derived metrics (`derived.from` + `perMillionTimesPopulation`) are computed at sync from a per-million rate and 2024 population. See `tools/build-days.mjs`.

One more rule keeps prompts honest about coverage: a metric whose rows cover only a geographic subset is pinned to a **scope frame** detected from the actual rows — US-only city metrics (`us-city-obesity`, `us-city-life-expectancy`, `us-metro-median-home-price`) get “US cities”, and `holocaust-jewish-losses` (Europe-only countries) gets “European countries” — so they never appear frameless or under a broader frame that hides their scope; city metrics whose rows are worldwide keep the frameless city frame (the “OECD cities” *label* on `city-population-density` / `city-days-above-35` is not trusted). An explicit `scopeFrame` on a metric (e.g. Northern Hemisphere female homicide) is treated as a chosen frame and still has to pass the #1-exclusion rule.

A future-days preview archive lives at `src/preview.html`: it lists the scheduled questions and each prompt’s #1 answer for days after today (UTC) and links straight into each day via `?d=YYYY-MM-DD`.

## Deployment

`main` is deployed to GitHub Pages by `.github/workflows/pages.yml`, which runs `npm run check` and uploads `src/` as the site artifact. CI runs `npm run check` on every push and pull request.

## Credits and open items

- Format inspired by [Krillion](https://krillion.io); Rankrillion has its own prompts, data, scoring model and visuals.
- Tier names are meme labels, not endorsements.
- No licence file has been chosen yet. Treat the repo as all-rights-reserved until a licence is added.
- Taiwan is excluded from the 196-country table for v1 because it is absent from rankd's `country_attributes.csv`; typing it in a country prompt adds +10 seconds and notes the omission. See `PLAN.md`.
