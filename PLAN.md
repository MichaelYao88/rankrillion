# Rankrillion — founding plan

**Seven prompts a day. Countries and cities. Any eligible answer scores. The closer its data rank is to the top, the deeper the tier.**

Rankrillion is a public, free, static-site game inspired by Krillion’s seven-prompt daily format. It is built from the metric datasets and country tables in `rankd` (snapshot `4b8a89f`, including the 19 city databases from rankd PR #386).

This file records what we agreed to build, how it works, and what is still open. Change it through pull requests like any other file.

## 1. Core loop

- **7 prompts per day**, the same for everyone worldwide.
- **25 seconds per prompt**. Only an eligible country or city is accepted.
- **Invalid answers are blocked, not scored.** Typing something outside the prompt’s eligible set shows an error and changes nothing; you can keep trying until the clock hits zero. This differs from Krillion’s one-shot rule by design.
- A prompt is a **frame** (who qualifies) + a **metric** (what ranks them) + a **direction** (higher or lower goes deeper).
- **Any eligible country or city is a valid answer** and scores. Its rank on the metric decides the tier and points; you do not have to name the #1 answer.
- Each day has **4 country prompts and 3 city prompts**, shuffled.
- The day rolls over at **00:00 UTC**.
- Archive days use their original frozen puzzle and sources. Progress and scores are stored locally in the browser.

Example prompt:

> **Teen births in rich countries**
> Frame: GDP per capita over $20,000 (World Bank, 2024) — 55 countries
> Metric: births per 1,000 girls aged 15–19 (World Bank / UN Population Division, 2024)
> Any eligible rich country scores. Higher teen births go deeper.

## 2. Scoring

Eligible entries are sorted by the metric in the stated direction, then ranked with competition ranking (ties share a rank, and the next rank skips accordingly).

Cuts are **percentage-based** and anchored to the original 196-country ladder. A field of 196 answers gives exactly the classic ladder; a larger city/frame field scales proportionally; a small field keeps at least one answer per tier until it runs out.

| Tier | 196-answer reference | General cutoff | Points |
|---|---|---|---:|
| **One in a Rankrillion** 💎 | #1 | unique #1 only | 100 |
| **Deep Cut** ⛏️ | #2–3 | top ~1.53% | 85 |
| **IshowSpeed (Cultural Ambassador)** 🎥 | #4–9 | top ~4.59% | 60 |
| **Immigrant** 🛂 | #10–19 | top ~9.69% | 30 |
| **Tourist** 🧳 | #20–40 | top ~20.41% | 15 |
| **NPC** 🧍 | #41+ | the rest | 10 |

Cutoff formula for a field of `N` eligible answers:

```text
deep      = max(2, ceil(N * 3 / 196))
ishow     = max(deep + 1, ceil(N * 9 / 196))
immigrant = max(ishow + 1, ceil(N * 19 / 196))
tourist   = max(immigrant + 1, ceil(N * 40 / 196))
```

The Unique #1 answer is One in a Rankrillion (100). Ranks 2 through `deep` are Deep Cut (85), and so on.

- **Tied #1** means there is no single Rankrillion. Every entry at rank ≤ `deep` gets Deep Cut.
- Ties stay together at every boundary. Two entries tied for `ishow` are both IshowSpeed; the next rank moves to Immigrant.
- Examples: `N=196` → `{3, 9, 19, 40}`; `N=55` → `{2, 3, 6, 12}`; `N=1200` → `{19, 56, 117, 245}`; `N=5` → `{2, 3, 4, 5}` (one answer per tier, no NPC).
- Per-prompt maximum is 100; daily maximum is **700**. A perfect day is **💎 One in a Rankrillion**.
- No prompt ships with fewer than 5 eligible entries or fewer than `min(5, eligible)` distinct values. More than 3 entries tied at the top drops the prompt.

Share glyphs: 💎 · ⛏️ · 🎥 · 🛂 · 🧳 · 🧍 · and ⬛ for a timeout.

## 3. Daily composition and schedule

- 7 prompts/day: 4 country + 3 city.
- No frame or metric repeats within a day.
- A `(metric, frame)` pair never repeats within the frozen schedule.
- Same metric is at least **4 days** apart; same frame is at least **3 days** apart.
- 5–1,500 eligible entries per prompt. Subregion frames like East Asia legitimately produce 5-country prompts; large city tables are scaled by percentage.
- **Sensitive topics are unlocked and used heavily:** every day has **2–3 sensitive country prompts** (at least 2, at most 3) plus occasional sensitive city prompts. Across the current 30-day schedule, **79 of 210 prompts (37.6%)** use sensitive datasets. Sensitive metrics also get a 4× weight when filling the remaining slots.
- First schedule: **30 days, 2026-12-22 → 2027-01-20**, generated deterministically and frozen in `src/data/days/YYYY-MM-DD.json`.
- A `--check` build verifies committed day files match the deterministic generator; past days are never silently rewritten.

## 4. Frames

A frame always has a visible rule, a year, and a source link. Implemented in `content/frames.json`; curated membership sets live in `content/clubs.json` and UN M49 subregions in `content/regions.json`.

Frames are meant to be **instantly recognisable groups** — geography, population, income, history, clubs, regions and language — not arbitrary thresholds on another dataset. (An early draft included frames like “high-renewables countries” and “highly connected countries”; those were removed after the first playtest because they felt like a random category filter.)

### Country frames (50 in registry; 49 scheduled + United States context-only)

- **Income:** rich (GDP pc > $20k), very rich (> $50k), middle-income ($5k–$20k), lower-income (< $5k)
- **Continents and broad regions:** Africa, Asia, Europe, North America (incl. Central America & Caribbean), South America, Oceania, Latin America & Caribbean, Mediterranean coast, Southern Hemisphere (capital south of the Equator), landlocked
- **Population:** microstates (<500k), small countries (<5M), countries over 50 million, countries over 100 million
- **Politics and society:** monarchies, countries that have had a female leader, McDonald's countries, countries without McDonald's
- **Clubs and culture:** EU, OECD, NATO, Arab countries, former communist countries, island nations, English-speaking, French-speaking, Spanish-speaking, countries that drive on the left
- **UN M49 subregions (16):** East Asia, Southeast Asia, South Asia (incl. Iran), Central Asia, Western Asia, Northern Africa, Western Africa, Central Africa, Eastern Africa, Southern Africa, Northern Europe, Western Europe, Southern Europe (incl. Kosovo), Eastern Europe, Central America, Caribbean
- **Context only:** United States (used by city joins; not scheduled as a country prompt)
- **Fallback:** countries worldwide

### City frames (48)

- **City-native:** capital cities, megacities (metro ≥10M), big metros (≥5M), million-plus metros (≥1M), cities worldwide
- **Country-joined to broad groups:** cities in rich countries, cities in very rich countries, cities in African / Asian / European / North American / South American / Oceanian / Latin American & Caribbean countries, cities in landlocked countries, cities in monarchies, cities in McDonald’s countries, US cities, cities in EU / OECD / NATO / Arab / former communist / island nations / English-speaking / French-speaking / Spanish-speaking countries, cities in countries that drive on the left
- **Country-joined to subregions:** East Asian, Southeast Asian, South Asian, Central Asian, Western Asian, North African, West African, Central African, East African, Southern African, Northern European, Western European, Southern European, Eastern European, Central American and Caribbean cities
- **Composites:** capital cities in rich countries, Asian megacities, megacities in rich countries, capital cities in landlocked countries

### Possible later frames

- More dated clubs (ASEAN, OPEC, Nordic Council, Commonwealth, Eurozone, Schengen, G7/G20).
- Coastal / island-city frames once city coordinates are in the city table.

## 5. Metrics

All metrics come from rankd’s snapshot at commit `4b8a89f`. The allowlist lives in `content/metrics.json`.

### Country metrics (92)

- **Food and consumption:** potatoes, rice, tomatoes, onions, wine, tea, coffee, garlic, beef, poultry, fish, pork, sheep and goat meat, cows per person, McDonald’s density, KFC density
- **Health and people:** life expectancy, fertility, teen births, adult obesity, birth rate, median age, share aged 65+, life expectancy gap, road deaths, tobacco use, height of 19-year-old boys
- **Economy and society:** GDP per capita, post-COVID GDP growth, HDI, Gini, work hours, youth unemployment, military spending, internet use, urban population, women in parliament, women in the workforce, women in university, women in STEM, education spending, billionaires, top 1% and bottom 50% wealth shares, democracy index, life satisfaction, feeling safe at night, loneliness, one-person households, marriage age gap, passport power, English speakers, English proficiency, iPhone share, prisoners, first citizen in space
- **Environment and geography:** territorial CO₂ per person, renewable energy, forest cover, coastline length, mean elevation, proven oil reserves, volcanoes, elephants, nuclear power share, time zones, population density, highest point
- **Sensitive topics (24 country metrics):** estimated autism rate, LGBT legal rights, positive opinion of LGBT people, gambling losses, Jewish population decline (1937–2020), drug-use deaths, bisexual identification, trans/non-binary identification, no religious affiliation, aesthetic procedures, maternal mortality, unfavorable view of Israel, serial killers per capita, measured stretched penis length (mature), cannabis use, cocaine use, homicide rate, women murdered, alcohol consumption, infant mortality, abortion rate, suicide rate, partner violence against women, stabbing deaths

### City metrics (21)

- **General:** traffic congestion, metro network length, tallest building, airport passengers, median home price (US metros), price-to-income, EIU global liveability, PM2.5 air pollution, life expectancy (US cities), adult obesity (US cities), metro population, population density, elevation, record low, record high, annual rainfall, sunshine hours, snow days, days above 35°C
- **Sensitive city metrics (2):** city homicide rate (global 50-city table), city homicide rate (mixed-source 5-city table)

Rules:

- **Sensitive datasets are allowed** only when the metric config carries `"sensitive": true` and every prompt displays a **Sensitive topic** chip. The sync/build refuses a `sens`-flagged rankd dataset without that opt-in.
- Duplicates and cutoff subsets were dropped.
- **Real city names only:** city tables drop rows that are administrative areas rather than cities (Region, Province, Prefecture, District, County, Governorate, Emirate, Oblast, Autonomous, Arrondissement, Township, Municipality, Local Government District, Cantonment), unless the admin word is a parenthetical disambiguator for a real city like “Taizhou(Jiangsu Province)”. Some legitimate city labels get renamed to the city (“Kaliningrad, Kaliningrad Oblast” → “Kaliningrad”, “Augusta-Richmond County” → “Augusta”).
- **WHO PM2.5 trimming:** the 4,620-row WHO table includes monitoring districts, counties, regions/provinces and US metro service-area labels. Rows are first cleaned of admin names, then resolved onto the core city tables (direct match, Chinese “Shi”/“City” suffix, or US metro service-area ending in state codes). Non-matching rows and pure regions are dropped; rows collapsing onto one city keep the highest annual mean. Result: 1,645 real-city rows.
- Explicit child-abuse material (`nl-child-abuse-sentences`, `us-federal-child-porn-offenders-race-fy23`, `match-child-rape-penalties`) and name-only race/ethnicity tables remain excluded.
- Missing data is never zero; a country/city is eligible only if it has a value for the metric.
- Each prompt shows the frame rule, metric stat, unit, year and sensitive chip. The reveal shows source links and caveat.

## 6. Data architecture

No backend, no database, no accounts.

```text
content/
  countries.json        196 countries: attributes, region, capital lat/lon, GDP pc
  catalog.json          normalized rows for 113 datasets (92 country + 21 city), pinned to rankd commit SHA
  metrics.json          allowlist + prompt wording + direction + category + sensitive flags
  frames.json           98 frame definitions (50 country incl. USA context-only + 48 city)
  clubs.json            10 curated club/culture membership sets with sources
  regions.json          16 UN M49 subregion membership sets with sources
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
  build-days.mjs        evaluates frames, scores answers by percentage cutoffs, schedules and freezes days
  validate.mjs          structural checks
tests/
```

Key decisions:

- **196-country universe:** from rankd `country_attributes.csv`. Territories (Hong Kong, Macau, Puerto Rico, etc.) and the four UK nations are excluded from country prompts and country frames.
- **Taiwan:** absent from `country_attributes.csv` and World Bank tables, so excluded from v1 country prompts. City rows flagged Taiwan remain in city tables; they are excluded from country-joined frames that lack attributes. Noted on the Sources page.
- **City keys:** normalized `ISO3|name`, stripping trailing state/country codes (`San Jose, CA`, `La Paz, BO`). Cross-dataset frames join on that key; mismatched naming simply means the city is not in the frame.
- **Country joins for cities:** use the same 196-country frames. Cities in territories do not match country-joined frames.
- **Places registry:** all 196 countries plus unique city names from all 21 city tables; used only for autocomplete, not for leaking eligibility.
- **Frozen days:** deterministic seeded build with cooldown and sensitivity rules; regenerated only before going live. Today’s 30-day schedule was regenerated after percentage cuts, sensitive topics and city cleaning were introduced.

## 7. Client

- Vanilla ES modules, no runtime dependencies, no build step for the browser.
- Daily flow: prompt → 25s timer/blocking validation → reveal (tier, points, top 5, definitions, sources) → next → results.
- Invalid or ambiguous answers show an inline error and leave the prompt running; the timer keeps counting and the score is unchanged. Only accepted answers advance.
- Results: score /700, share text with emoji ladder, breakdown, next-puzzle countdown.
- Autocomplete suggests from global countries/cities, never only the valid set.
- `localStorage` key `rankrillion:v4:<date>` stores per-prompt results and remaining timer. Reload resumes mid-prompt or jumps to reveal/results; an expired timer resolves as a timeout.
- Archive lists past days up to today; replay uses the frozen day file and local saved state.
- Sources page generated from the snapshot: every frame and metric with links, caveats and sensitive chips.
- Mobile-first, keyboard accessible, reduced-motion supported, no external fonts or trackers.

## 8. Hosting and repo

- Public GitHub repo: https://github.com/MichaelYao88/rankrillion
- GitHub Pages deploys `src/` on push to `main` after `npm run check`.
- CI workflow runs `npm run check` on pushes and PRs.
- Licence still to be chosen; no licence file yet (all rights reserved by default).

## 9. Status

- [x] Scaffold: static site, CI, Pages workflow.
- [x] Country + city snapshot from rankd `4b8a89f`; 196 countries; 113 metrics.
- [x] Recognisable frames: 98 frames including 16 UN M49 subregions and 10 club/culture sets.
- [x] Percentage-based tier cuts anchored to the 196-country ladder.
- [x] 26 sensitive-topic metrics unlocked, marked, weighted, and quoted at 2–3 country prompts per day.
- [x] Invalid answers blocked and retryable while the 25-second timer runs.
- [x] City tables trimmed of administrative areas, townships and non-city entities; WHO PM2.5 resolved to 1,645 real cities from core city tables.
- [x] Deterministic 30-day schedule with frozen files.
- [x] Game UI: timer, blocking validation, tiers, ties, reveal, results, share, localStorage resume, archive, how to play, sources, about.
- [x] Tests and browser smoke: scoring, percentage cutoffs, ties, aliases, data invariants, cooldowns, sensitivity quota, source metadata, static assets, deterministic build.
- [ ] Extend the schedule past 2027-01-20.
- [ ] More city attributes/metrics and dated clubs.
- [ ] Licence decision and custom domain (optional).

## 10. Tests

- Tier ladder: percentage cutoffs at 196, 55, 20, 5 and 1,200-answer fields; unique #1, tied #1, boundary ties.
- Competition ranking and ties.
- `normalizeText` / alias matching: U.S.A., UK, Türkiye, Côte d’Ivoire, St. Louis, San Jose ambiguity.
- Share text, scoring, date/timer helpers.
- Data invariants across all 30 days: 7 prompts (4+3), no repeated frame/metric in a day, eligibility 5–1500, at least `min(5, N)` distinct values, top tie ≤3, exact rank/points/tier consistency, cooldowns, pair uniqueness, source links, sensitivity chips/flags, 2–3 sensitive country prompts per day and ≥60 sensitive prompts in the schedule, subregion frame usage.
- Content invariants: 196 countries, 113 datasets with 26 sensitive flagged and matched to config, cleaned city names (no admin regions/provinces/prefectures/districts/counties/townships; PM2.5 only real core cities; Kaliningrad/Augusta renames; Canton OH and Kuala Krai kept), frames/regions/clubs well formed, alias keys clean, places registry, static pages reference real assets.
- `node tools/build-days.mjs --check` proves committed days match the deterministic build.
- Browser smoke test (headless CDP): invalid answer blocked without score change while timer keeps running; then all 7 prompts playable; valid answer accepted after a blocked attempt; score, reload resume, archive, how-to-play, sources with 26 sensitive chips, day 2 blocking.

## 11. Open questions

1. **IshowSpeed tier.** Uses a real person’s name as a meme label. Decide comfort before promoting widely; About page includes a non-affiliation note.
2. **Krillion similarity.** Rarity ladder and “One in a …” phrasing are inspired by Krillion. Our visuals, copy, prompts and scoring model are our own; keep it that way.
3. **Licence.** Pick one before relying on public reuse.
4. **Domain.** GitHub Pages URL for v1; optional custom domain later.
5. **Taiwan.** Add a supplementary country row with sources, or keep excluded.
6. **Ads.** None in v1; decide later if desired.
7. **Schedule horizon.** Current frozen schedule covers 30 days. Extending requires generating new days without touching past files.
8. **Sensitive-topic comfort.** The current mix is deliberately heavy (about 38% of prompts). The 2–3 per day quota is a scheduler setting; adjust if it proves too much for the audience.

## 12. Decisions log

| Date | Decision |
|---|---|
| 2026-12-22 | Name: Rankrillion (Countrillion already existed elsewhere). |
| 2026-12-22 | Seven prompts per day, 25 seconds each, any eligible answer scores. |
| 2026-12-22 | Tier ladder: unique #1 One in a Rankrillion; Deep Cut; IshowSpeed (Cultural Ambassador); Immigrant; Tourist; NPC. |
| 2026-12-22 | Maximum per day is 700. Perfect day is seven One in a Rankrillions. |
| 2026-12-22 | Include cities using rankd’s 19 city databases; city frames join to country frames. |
| 2026-12-22 | Public repo, static site, no backend. GitHub Pages deploy via Actions. |
| 2026-12-22 | Daily mix: 4 country + 3 city prompts. |
| 2026-12-22 | Score by metric rank inside the frame, not by country population or rarity. |
| 2026-12-22 | v1 uses the 196-country rankd attribute set; Taiwan excluded and documented. |
| 2026-12-22 | Snapshot pinned to rankd `4b8a89f`; first 30 days frozen 2026-12-22 → 2027-01-20. |
| 2026-12-22 | Removed metric-threshold frames; replaced with income bands, continents, population bands, clubs/culture/language and left-hand traffic. |
| 2026-12-23 | Added 16 UN M49 subregions (East/Southeast/South/Central/Western Asia; African, European, Central American and Caribbean subregions) as country and city-joined frames. |
| 2026-12-23 | Tier cuts are percentage-based from the 196-country baseline: top 1.53% Deep Cut, 4.59% IshowSpeed, 9.69% Immigrant, 20.41% Tourist; minimum 5–1,500 eligible. |
| 2026-12-23 | Invalid answers are blocked and retryable instead of scoring 0; the timer keeps running. `localStorage` key bumped to v3. |
| 2026-12-23 | Sensitive topics unlocked: 26 sensitive metrics across country and city tables (crime, drugs, suicide, sexuality, religion, politics, history, mature data), marked with a Sensitive topic chip, weighted 4× and scheduled at 2–3 country prompts every day. Child-abuse and explicit-minor datasets remain excluded. |
| 2026-12-23 | City cleanup: dropped administrative-area rows (regions, provinces, prefectures, districts, counties, townships, cantonments, arrondissements, municipalities, local government districts); renamed real cities with admin suffixes (Kaliningrad, Augusta); trimmed WHO PM2.5 from 4,620 rows to 1,645 real cities resolved onto the core city tables, keeping the highest annual mean on collisions. `localStorage` key bumped to v4. |
