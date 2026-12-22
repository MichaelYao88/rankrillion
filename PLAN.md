# Rankrillion — founding plan

**Seven prompts a day. Countries and cities. Any eligible answer scores. The closer its data rank is to the top, the deeper the tier.**

Rankrillion is a public, free, static-site game inspired by Krillion’s seven-prompt daily format. It is built from the metric datasets and country tables in `rankd` (snapshot `4b8a89f`, including the 19 city databases from rankd PR #386).

This file records what we agreed to build, how it works, and what is still open. Change it through pull requests like any other file.

## 1. Core loop

- **7 prompts per day**, the same for everyone worldwide.
- **25 seconds per prompt**, one answer each. No retries after submit or timeout.
- A prompt is a **frame** (who qualifies) + a **metric** (what ranks them) + a **direction** (higher or lower goes deeper).
- **Any eligible country or city is a valid answer.** Its rank on the metric decides the tier and points.
- Each day has **4 country prompts and 3 city prompts**, shuffled.
- The day rolls over at **00:00 UTC**.
- Archive days use their original frozen puzzle and sources. Scores are stored locally in the browser.

Example prompt:

> **Coastline length in high-renewables countries**
> Frame: renewables supply over 40% of final energy use (World Bank, 2021)
> Metric: coastline length (CIA World Factbook, 2026)
> Any eligible country scores. Longer coastlines go deeper.

## 2. Scoring

Eligible entries are sorted by the metric in the stated direction, then ranked with competition ranking (ties share a rank, the next rank skips accordingly).

| Tier | Rank | Points |
|---|---|---:|
| **One in a Rankrillion** 💎 | Unique #1 only | 100 |
| **Deep Cut** ⛏️ | #2–3, or #1–3 when #1 is tied | 85 |
| **IshowSpeed (Cultural Ambassador)** 🎥 | #4–9 | 60 |
| **Immigrant** 🛂 | #10–19 | 30 |
| **Tourist** 🧳 | #20–40 | 15 |
| **NPC** 🧍 | #41+ | 10 |

- **Unique #1** gets One in a Rankrillion (100). Ranks 2 and 3 get Deep Cut (85).
- **Tied #1** means no single Rankrillion. Entries tied at #1 plus rank 3 (in a two-way tie) get Deep Cut. Every entry with rank ≤ 3 is Deep Cut when #1 is not unique.
- Ties stay together. Two entries tied for 9th are both IshowSpeed; the next rank is 11 (Immigrant).
- Per-prompt maximum is 100; daily maximum is **700**. A perfect day is **💎 One in a Rankrillion**.
- No prompt ships with fewer than 20 eligible entries or fewer than 5 distinct values. More than 3 entries tied at the top drops the prompt.

Share glyphs: 💎 · ⛏️ · 🎥 · 🛂 · 🧳 · 🧍 · and ⬛ for a miss/timeout.

## 3. Daily composition and schedule

- 7 prompts/day: 4 country + 3 city.
- No frame or metric repeats within a day.
- A `(metric, frame)` pair never repeats within the frozen schedule.
- Same metric is at least **4 days** apart; same frame is at least **3 days** apart.
- 20–1,500 eligible entries per prompt (keeps huge city tables usable and small tables meaningful).
- First schedule: **30 days, 2026-12-22 → 2027-01-20**, generated deterministically and frozen in `src/data/days/YYYY-MM-DD.json`.
- A `--check` build verifies committed day files match the deterministic generator; past days are never silently rewritten.

## 4. Frames

A frame always has a visible rule, a year, and a source link. Implemented in `content/frames.json`, with curated membership sets in `content/clubs.json`.

Frames are meant to be **instantly recognisable groups** — geography, population, income, history, clubs and language — not arbitrary thresholds on another dataset. (An early draft included frames like “high-renewables countries” and “highly connected countries”; those were removed after the first playtest because they felt like a random category filter.)

### Country frames (33 scheduled + United States context-only)

- **Income:** rich (GDP pc > $20k), very rich (> $50k), middle-income ($5k–$20k), lower-income (< $5k)
- **Geography:** African countries, Asian countries, European countries, North American countries (incl. Central America & Caribbean), South American countries, Oceanian countries, Latin American and Caribbean countries, landlocked countries, Mediterranean countries, the Southern Hemisphere (capital south of the Equator)
- **Population:** microstates (< 500k), small countries (< 5M), countries over 50 million people, countries over 100 million people
- **Politics and society:** monarchies, countries that have had a female leader, McDonald's countries, countries without McDonald's
- **Clubs and culture (curated in `content/clubs.json`):** EU countries, OECD countries, NATO countries, Arab countries, former communist countries, island nations, English-speaking countries, French-speaking countries, Spanish-speaking countries, countries that drive on the left
- **Context only:** United States (used by city joins; not scheduled as a country prompt)
- **Fallback:** countries worldwide

### City frames (32)

- **City-native:** capital cities, megacities (metro ≥ 10M), big metros (≥ 5M), million-plus metros (≥ 1M), cities worldwide
- **Country-joined:** cities in rich countries, cities in very rich countries, African / Asian / European / North American / South American / Oceanian / Latin American and Caribbean cities, cities in landlocked countries, cities in monarchies, cities in McDonald’s countries, US cities, cities in EU countries, cities in OECD countries, cities in NATO countries, cities in Arab countries, cities in former communist countries, cities in island nations, cities in English-speaking countries, cities in French-speaking countries, cities in Spanish-speaking countries, cities in countries that drive on the left
- **Composites:** capital cities in rich countries, Asian megacities, megacities in rich countries, capital cities in landlocked countries

### Possible later frames

- More dated clubs and regions (ASEAN, OPEC, Nordic Council, Commonwealth, Eurozone, Schengen, G7/G20 where membership size is enough for the ladder).
- Coastal / island-city frames once city coordinates are in the city table.

## 5. Metrics

All metrics come from rankd’s snapshot at commit `4b8a89f`. The allowlist lives in `content/metrics.json`.

### Country metrics (68)

Food and consumption: potatoes, rice, tomatoes, onions, wine, tea, coffee, garlic, beef, poultry, fish, pork, sheep and goat meat, cows per person, McDonald’s density, KFC density.

Health and people: life expectancy, fertility, teen births, adult obesity, birth rate, median age, share aged 65+, life expectancy gap, road deaths, tobacco use, height of 19-year-old boys.

Economy and society: GDP per capita, post-COVID GDP growth, HDI, Gini, work hours, youth unemployment, military spending, internet use, urban population, women in parliament, women in the workforce, women in university, women in STEM, education spending, billionaires, top 1% and bottom 50% wealth shares, democracy index, life satisfaction, feeling safe at night, loneliness, one-person households, marriage age gap, passport power, English speakers, English proficiency, iPhone share, prisoners, first citizen in space (earliest launch ranks deepest).

Environment and geography: territorial CO₂ per person, renewable energy, forest cover, coastline length, mean elevation, proven oil reserves, volcanoes, elephants, nuclear power share, time zones, population density, highest point.

### City metrics (19)

Traffic congestion, metro network length, tallest building, airport passengers, median home price (US metros), price-to-income, EIU global liveability, PM2.5 air pollution, life expectancy (US cities), adult obesity (US cities), metro population, population density, elevation, record low, record high, annual rainfall, sunshine hours, snow days, days above 35°C.

Rules:

- No sensitive datasets (`sens: true`).
- Duplicates and cutoff subsets were dropped.
- Missing data is never zero; a country/city is eligible only if it has a value for the metric.
- Each prompt shows the frame rule, metric stat, unit, year. The reveal shows source links and caveat.

## 6. Data architecture

No backend, no database, no accounts.

```text
content/
  countries.json        196 countries: attributes, region, capital lat/lon, GDP pc
  catalog.json          normalized rows for 87 datasets, pinned to rankd commit SHA
  metrics.json          allowlist + prompt wording + direction + category
  frames.json           66 frame definitions (33 scheduled country + USA context + 32 city)
  clubs.json            10 curated club/culture membership sets with sources
  country-aliases.json  common country aliases
  city-aliases.json     common city aliases
src/
  index.html, archive.html, how-to-play.html, sources.html, about.html
  app.mjs, game-core.mjs, archive.mjs, sources.mjs, styles.css, favicon.svg
  data/
    days/YYYY-MM-DD.json
    schedule.json
    sources.json
    places.json         autocomplete registry (all countries + all cities in city datasets)
tools/
  sync-rankd.mjs        reads rankd, writes countries.json + catalog.json
  build-days.mjs        evaluates frames, scores answers, schedules and freezes days
  validate.mjs          structural checks
tests/
```

Key decisions:

- **196-country universe:** from rankd `country_attributes.csv`. Territories (Hong Kong, Macau, Puerto Rico, etc.) and the four UK nations are excluded from country prompts and country frames.
- **Taiwan:** absent from `country_attributes.csv` and World Bank tables, so excluded from v1 country prompts. City rows flagged Taiwan remain in city tables; they are excluded from country-joined frames that lack attributes. Noted on the Sources page.
- **City keys:** normalized `ISO3|name`, stripping trailing state/country codes (`San Jose, CA`, `La Paz, BO`). Cross-dataset frames join on that key; mismatched naming simply means the city is not in the frame.
- **Country joins for cities:** use the same 196-country frames. Cities in territories do not match country-joined frames.
- **Places registry:** all 196 countries plus unique city names from all 19 city tables; used only for autocomplete/feedback, not for leaking eligibility.
- **Frozen days:** deterministic seeded build with cooldown rules; regenerated only before going live.

## 7. Client

- Vanilla ES modules, no runtime dependencies, no build step for the browser.
- Daily flow: prompt → 25s timer/one guess → reveal (tier, points, top 5, definitions, sources) → next → results.
- Results: score /700, share text with emoji ladder, breakdown, next-puzzle countdown.
- Autocomplete suggests from global countries/cities, never only the valid set.
- `localStorage` key `rankrillion:v2:<date>` stores per-prompt results and remaining timer. Reload resumes mid-prompt or jumps to reveal/results.
- Archive lists past days up to today; replay uses the frozen day file and local saved state.
- Sources page generated from the snapshot: every frame and metric with links and caveats.
- Mobile-first, keyboard accessible, reduced-motion supported, no external fonts or trackers.

## 8. Hosting and repo

- Public GitHub repo: https://github.com/MichaelYao88/rankrillion
- GitHub Pages deploys `src/` on push to `main` after `npm run check`.
- CI workflow runs `npm run check` on pushes and PRs.
- Licence still to be chosen; no licence file yet (all rights reserved by default).

## 9. Status

- [x] Scaffold: static site, CI, Pages workflow.
- [x] Country + city snapshot from rankd `4b8a89f`; 196 countries; 87 metrics.
- [x] Frame registry (66 frames) and deterministic 30-day day builder with frozen files.
- [x] Clean, recognisable frames: geography, population, income, history, clubs and language (10 curated club sets), with data-threshold frames removed after feedback.
- [x] Game UI: timer, matching, tiers, ties, reveal, results, share, localStorage resume, archive, how to play, sources, about.
- [x] Tests: scoring, tie rules, alias matching, data invariants, cooldowns, source metadata, static assets, deterministic build check.
- [ ] Extend the schedule past 2027-01-20.
- [ ] Add more clubs/culture frames and more city attributes/metrics.
- [ ] Licence decision and custom domain (optional).

## 10. Tests

- Tier ladder: unique #1, tied #1, boundaries at 3/4, 9/10, 19/20, 40/41, small fields.
- Competition ranking and ties.
- `normalizeText` / alias matching: U.S.A., UK, Türkiye, Côte d’Ivoire, St. Louis, San Jose ambiguity.
- Share text, scoring, date/timer helpers.
- Data invariants across all 30 days: 7 prompts (4+3), no repeated frame/metric in a day, eligibility 20–1500, ≥5 distinct values, top tie ≤3, exact rank/points/tier consistency, cooldowns, pair uniqueness, source links.
- Content invariants: 196 countries, 87 datasets, no sensitive rows, frames well formed, alias keys clean, places registry, static pages reference real assets.
- `node tools/build-days.mjs --check` proves committed days match the deterministic build.
- Browser smoke test (manual/headless CDP): play all 7 prompts, verify score, reload resume, archive, how-to-play, sources, wrong-answer path.

## 11. Open questions

1. **IshowSpeed tier.** Uses a real person’s name as a meme label. Decide comfort before promoting widely; About page includes a non-affiliation note.
2. **Krillion similarity.** Rarity ladder and “One in a …” phrasing are inspired by Krillion. Our visuals, copy, prompts and scoring model are our own; keep it that way.
3. **Licence.** Pick one before relying on public reuse.
4. **Domain.** GitHub Pages URL for v1; optional custom domain later.
5. **Taiwan.** Add a supplementary country row with sources, or keep excluded.
6. **Ads.** None in v1; decide later if desired.
7. **Schedule horizon.** Current frozen schedule covers 30 days. Extending requires generating new days without touching past files.

## 12. Decisions log

| Date | Decision |
|---|---|
| 2026-12-22 | Name: Rankrillion (Countrillion already existed elsewhere). |
| 2026-12-22 | Seven prompts per day, 25 seconds each, any eligible answer scores. |
| 2026-12-22 | Tier ladder: unique #1 One in a Rankrillion (100); #2–3 Deep Cut (85); #4–9 IshowSpeed (60); #10–19 Immigrant (30); #20–40 Tourist (15); #41+ NPC (10). |
| 2026-12-22 | Tied #1: no Rankrillion; ranks 1–3 are Deep Cut. |
| 2026-12-22 | Maximum per day is 700. Perfect day is One in a Rankrillion. |
| 2026-12-22 | Include cities using rankd’s 19 city databases; city frames join to country frames. |
| 2026-12-22 | Public repo, static site, no backend. GitHub Pages deploy via Actions. |
| 2026-12-22 | Daily mix: 4 country + 3 city prompts. |
| 2026-12-22 | Score by metric rank inside the frame, not by country population or rarity. |
| 2026-12-22 | v1 uses the 196-country rankd attribute set; Taiwan excluded and documented. |
| 2026-12-22 | Snapshot pinned to rankd `4b8a89f`; first 30 days frozen 2026-12-22 → 2027-01-20. |
| 2026-12-22 | Frame cleanup: removed metric-threshold frames (high-renewables, high-obesity, young/aging, fast-growers, etc.) and derived city climate frames. Replaced with recognisable groups: income bands, continents/regions, population bands, and curated clubs/culture sets (EU, OECD, NATO, Arab countries, former communist countries, island nations, language groups, left-hand traffic). `localStorage` key bumped to v2. |
