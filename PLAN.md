# Rankrillion — founding plan

**Seven prompts a day. Countries and cities. “Name a ___ with ___.” Any eligible answer scores. The closer its data rank is to the top, the deeper the tier.**

Rankrillion is a public, free, static-site game inspired by Krillion’s seven-prompt daily format. It is built from the metric datasets and country tables in `rankd` (snapshot `4b8a89f`, including the 19 city databases from rankd PR #386).

This file records what we agreed to build, how it works, and what is still open. Change it through pull requests like any other file.

## 1. Core loop

- **7 prompts per day**, the same for everyone worldwide: 5 country + 2 city (city capped at 2), shuffled. Frozen archive days before 2026-12-30 keep their original 4 country + 3 city line-up.
- **45-second timer** per prompt. Only an eligible country or city is accepted.
- **Invalid answers are blocked, not scored.** An error appears, the score and attempt are unchanged, and the clock keeps running. You can retry until time runs out. (Different from Krillion’s one-shot rule by design.)
- A prompt is a **frame** (who qualifies, optional) + a **metric** (what ranks them) + a **direction** (higher or lower goes deeper).
- **Prompt copy is a plain-language “Name a ___” question**:
  - `Name a European country with the longest coastline.`
  - `Name a rich country with the highest teen birth rate.`
  - `Name a city outside Europe with the busiest airports.`
  - `Name a country with the highest murder rate.` (frameless)
  - `Name a large country with the fewest McDonald's restaurants while still having at least one.` (featured size-frame prompt)
  - `Name a country outside Europe with the most one-person households.` (natural frame that excludes the metric's #1 answer)
  - Metric phrasing: per-person figures say “per person” (e.g. “the most sex workers per person”); rates use “the highest … rate”; direction is always a superlative, never “more/bigger/higher”.
  - The subline uses plain language; the reward screen’s source box shows the exact metric, year and source.
- **Any eligible country or city is a valid answer** and scores by rank. There is no requirement to name #1.
- **Frameless prompts exist:** the worldwide `all-countries` and `cities` frames are marked `frameless`, hide the Frame box, and read “Name a country/city…” only.
- **Broad frames** include `outside-europe`, `outside-asia`, `outside-africa`, `outside-north-america`, `outside-south-america`, `outside-oceania` (and city joins of each).
- **Population-size frames** carry tooltips: small (<10M), medium (10–20M), mid-sized (≥20M), mid-size or smaller (≤50M), medium-large (>30M), large (>50M), giant (>100M). The UI wraps the size term in the prompt title and frame label in a dotted `term-tip` span; hovering or focusing it shows the exact World Bank 2024 population rule (e.g. “Medium-large = population over 30 million (World Bank, 2024).”). The old mid-size or larger (≥10M) frame is retained as `contextOnly` for the frozen archive day and hidden from Sources. Microstates (<500k) were retired as a category.
- **Group and climate filters:** FIFA World Cup 2026 qualified countries vs countries that did not qualify, tropical vs non-tropical countries (capital between/outside ±23.44° latitude), death penalty countries vs countries that do not retain it for ordinary crimes, G20 and G7 countries, plus city joins for all of them (e.g. “a city in a G20 country”, “a city in a country that retains the death penalty”).
- **Natural frames exclude the metric's #1 answer:** the build only keeps a framed candidate when the frame's membership contains none of the entries tied at #1 on the metric's base ranking, so a metric never repeats the same leaderboard. Data-derived scope frames are mandatory and exempt; curated featured pairs in `content/featured.json` keep their intentional size slices. The old “top 3 excluded” variant was removed.
- Day rolls over at **00:00 UTC**.
- Archive days use their original frozen puzzle and sources. Progress/scores are local.

## 2. Scoring

Eligible entries are sorted by the metric in the stated direction, then ranked with competition ranking (ties share a rank, the next rank skips accordingly).

Cuts are **percentage-based**, anchored to the original 196-country ladder. A 196-answer field gives the ladder below; larger fields scale all four cutoffs proportionally. Deep Cut widens by ~2% of the field; Cultural Ambassador, Immigrant and Tourist keep their prior band widths; NPC shrinks by ~2%.

| Tier | 196-answer reference | General cutoff | Points |
|---|---|---|---:|
| **One in a Rankrillion** 💎 | #1 | unique #1 only | 100 |
| **Deep Cut** ⛏️ | #2–10 | top ~5.1% | 85 |
| **Cultural Ambassador** 🎥 | #11–24 | top ~12.2% | 60 |
| **Immigrant** 🛂 | #25–40 | top ~20.4% | 30 |
| **Tourist** 🧳 | #41–109 | top ~55.6% | 15 |
| **NPC** 🧍 | #110+ | bottom ~44% | 10 |

Cutoff formula for a field of `N` eligible answers:

```text
deep      = max(2, ceil(N * 10 / 196))
ishow     = max(deep + 1, ceil(N * 24 / 196))
immigrant = max(ishow + 1, ceil(N * 40 / 196))
tourist   = max(immigrant + 1, min(N, ceil(N * 109 / 196)))
```

- Unique #1 is One in a Rankrillion (100); ranks 2 through `deep` are Deep Cut (85), etc. Ranks through `tourist` are Tourist; anything worse is NPC.
- **Tied #1** means there is no single Rankrillion. Every entry with rank ≤ `deep` is Deep Cut.
- Ties stay together. Examples: `N=196` → `{10, 24, 40, 109}`; `N=55` → `{3, 7, 12, 31}`; `N=1200` → `{62, 147, 245, 668}`; `N=5` → `{2, 3, 4, 5}`.
- **Lowest category:** reverses a normally-high metric (today's puzzle has both highest and lowest price-to-income). Most-average / “ranked most in the middle” prompts were removed because they were hard to parse.
- **Missing-country bonus:** known countries/territories missing from the dataset (Taiwan, Hong Kong, Macau, Puerto Rico, Greenland, Western Sahara, Northern Cyprus, Somaliland, Cook Islands, Niue) return a note that they aren't in the dataset (but should be) and add +10 seconds once per prompt.
- The seeded “other players” distribution on results has a lower mean (18,000–23,000 km vs 26,000–31,000 km) to be kinder to players.
- Per-prompt max 100; daily max **700**. A perfect day is **💎 One in a Rankrillion**.
- Country prompts need at least 18 eligible answers; city prompts need at least 36. Every prompt needs at least `min(5, eligible)` distinct values. More than 3 tied at the top drops the prompt. Days through 2026-12-29 keep their published prompts (legacy repairs and tier rescores may still update them).

Share glyphs: 💎 · ⛏️ · 🎥 · 🛂 · 🧳 · 🧍 · ⬛ (timeout).

## 3. Daily composition and schedule

- 7 prompts/day: 5 country + 2 city for days after 2026-12-29 (city capped at 2); frozen archive days through 2026-12-29 keep 4 country + 3 city.
- No frame or metric repeats within a day.
- A `(metric, frame)` pair never repeats within the frozen schedule.
- Same metric at least **4 days** apart; same frame at least **3 days** apart.
- No two prompts on the same metric share the same top 3 answers.
- Country prompts 18–1,500 eligible entries; city prompts 36–1,500.
- **Sensitive topics are unlocked and used heavily:** 2–3 sensitive country prompts per day (min 2, max 3) plus occasional sensitive city prompts, sensitive metrics weighted 4× for remaining slots. Current 30-day schedule: **72 of 210 prompts (34.3%) sensitive**; deep-cut-safe max 4/day.
- **Frameless prompts** get an 8× weight; current schedule has **18 frameless prompts** across 30 days. **Outside-* frames:** 17 prompts (only frames that actually exclude the metric's #1 answer survive). **West/East Hemisphere frames**, **Eurasia**, and **combined Asian regions** (West+South, South+Southeast, East+Southeast) are in rotation for countries and cities. Population-size frames and the new FIFA/tropical/G20/G7/death-penalty filters get a 3× weight; featured metric+frame pairs in `content/featured.json` (McDonald's restaurant count with large, medium-large and mid-size-or-smaller frames) get an 80× boost from day 2, guaranteeing those prompts near the top of the schedule.
- 30 days: **2026-12-22 → 2027-01-20** in `src/data/days/YYYY-MM-DD.json`; days through 2026-12-29 are frozen verbatim, later days are generated under the current rules.
- `node tools/build-days.mjs --check` verifies committed day files match the deterministic generator; past days are never silently rewritten.

## 4. Frames

A frame has a visible rule, a year, and a source link. Implemented in `content/frames.json`; curated membership sets in `content/clubs.json` and UN M49 subregions in `content/regions.json`. Frames are recognisable groups, not arbitrary thresholds on another dataset.

### Country frames (76 in registry: 74 scheduled + United States and archival mid-size-or-larger context-only)

- **Income:** rich (GDP pc > $20k), very rich (> $50k), middle-income ($5k–$20k), lower-income (< $5k)
- **Continents/broad:** Africa, Asia, Europe, North America (incl. Central America & Caribbean), South America, Oceania, Latin America & Caribbean, Mediterranean coast, Northern/Southern Hemisphere, Western/Eastern Hemisphere (capital longitude), landlocked
- **Population size with tooltips:** small countries (<10M), medium countries (10–20M), mid-sized countries (≥20M), mid-size or smaller (≤50M), medium-large countries (>30M), large countries (>50M), giant countries (>100M); the old mid-size or larger frame is archival only; microstates were retired
- **Group/climate filters:** FIFA World Cup 2026 qualified vs not qualified, tropical vs non-tropical (capital latitude), death penalty countries (retentionist in law for ordinary crimes) vs not, G20, G7 — with city joins (`in-g20`, `in-g7`, `in-fifa-qualified`, `in-not-fifa-qualified`, `in-tropical`, `in-not-tropical`, `in-death-penalty`, `in-not-death-penalty`)
- **Politics/society:** monarchies, countries that have had a female leader, McDonald’s countries, countries without McDonald’s
- **Clubs/culture:** EU, OECD, NATO, Arab countries, former communist countries, island nations, English-speaking, French-speaking, Spanish-speaking, drive on the left
- **UN M49 subregions (16):** East Asia, Southeast Asia, South Asia (incl. Iran), Central Asia, Western Asia, Northern Africa, Western Africa, Central Africa, Eastern Africa, Southern Africa, Northern Europe, Western Europe, Southern Europe (incl. Kosovo), Eastern Europe, Central America, Caribbean
- **Combined Asian regions (3):** West+South Asia, South+Southeast Asia, East+Southeast Asia; plus **Eurasia** (Europe+Asia including transcontinental countries) for countries and cities
- **Outside frames (6):** outside Europe, outside Asia, outside Africa, outside North America, outside South America, outside Oceania
- **Frameless:** countries worldwide (`all-countries`, marked `frameless`)
- **Context only:** United States (used by city joins; not scheduled)

### City frames (54)

- **City-native:** capital cities, megacities (≥10M), big metros (≥5M), million-plus metros (≥1M), cities worldwide (`cities`, frameless)
- **Country joins:** every country frame above, including cities in EU/OECD/NATO/Arab/former communist/island/English/French/Spanish-speaking/left-hand-traffic countries, Latin American & Caribbean, Western/Eastern Hemisphere, all 16 UN M49 subregions, all 6 outside-* frames, and US cities
- **Composites:** capital cities in rich countries, Asian megacities, megacities in rich countries, capital cities in landlocked countries

Frame types: `all`, `countryAttr`, `countryMetric`, `countryNot`, `club`, `cityCapitals`, `cityMetric`, `cityCountry`, `cityAllOf`.

## 5. Metrics

All metrics come from rankd at `4b8a89f` (allowlist in `content/metrics.json`).

### Country metrics (93)

- **Food:** potatoes, rice, tomatoes, onions, wine, tea, coffee, garlic, beef, poultry, fish, pork, sheep and goat meat, cows per person, McDonald’s density, **McDonald’s restaurant count (derived: 2024 per-million rate × 2024 World Bank population, rounded; only countries with at least one estimated restaurant; direction low)**, KFC density
- **Health/people:** life expectancy, fertility, teen births, obesity, birth rate, median age, 65+, life expectancy gap, road deaths, tobacco, height of 19-year-old boys
- **Economy/society:** GDP per capita, post-COVID GDP growth, HDI, Gini, work hours, youth unemployment, military spending, internet use, urban population, women in parliament/work/university/STEM, education spending, billionaires, wealth shares, democracy index, life satisfaction, safety at night, loneliness, one-person households, marriage age gap, passport power, English speakers/proficiency, iPhone share, prisoners, first citizen in space
- **Environment/geography:** CO₂ per person, renewables, forest cover, coastline length, mean elevation, oil reserves, volcanoes, elephants, nuclear share, time zones, population density, highest point
- **Sensitive (24):** autism rate, LGBT legal rights, positive opinion of LGBT people, gambling losses, Jewish population decline, drug-use deaths, bisexual identification, trans/non-binary identification, no religious affiliation, aesthetic procedures, maternal mortality, unfavorable view of Israel, serial killers per capita, measured stretched penis length (mature), cannabis use, cocaine use, murder rate, women murdered, alcohol consumption, infant mortality, abortion rate, suicide rate, partner violence against women, stabbing deaths

### City metrics (21)

- **General:** traffic congestion, metro network length, tallest building, airport passengers, median home price (US metros), price-to-income, EIU liveability, PM2.5, life expectancy (US cities), adult obesity (US cities), metro population, population density, elevation, record low, record high, annual rainfall, sunshine hours, snow days, days above 35°C
- **Sensitive (1):** city murder rate (Wikipedia worldwide list merged with UNODC 2023 official city rates; the old 50-city and 5-city mixed tables are retired)

Rules:

- Sensitive datasets are allowed only with `"sensitive": true` in the metric config; every prompt carries a **Sensitive topic** chip and full caveat.
- **City names are trimmed to real places.** Rows whose names are administrative areas — region, province, prefecture, district, county, governorate, emirate, oblast, okrug, autonomous, arrondissement, municipality, township, local government district, cantonment — are dropped (unless the admin word is a parenthetical disambiguator for a real city, e.g. `Taizhou(Jiangsu Province)`). Real cities with admin suffixes are renamed (`Kaliningrad, Kaliningrad Oblast` → `Kaliningrad`, `Augusta-Richmond County` → `Augusta`). `Canton, OH`, `State College, PA` and `Kuala Krai` are kept.
- **WHO PM2.5 trimmed:** 4,620 rows → 1,645 real cities that resolve to the core city tables; drops regions, provinces, counties, districts and monitoring points such as `Riyadh Region`, `Mamak`, `Nea Lefki`, `Xinfu District Xinzhou`. `New York Newark Jersey City NY NJ PA` → New York; `Beijing Shi` → Beijing; `Los Angeles Long Beach Anaheim CA` → Los Angeles. Where rows collapse to one city, the highest annual mean is kept. Riyadh has no PM2.5 entry because the WHO source only reported the region/province.
- Explicit child-abuse material (`nl-child-abuse-sentences`, `us-federal-child-porn-offenders-race-fy23`, `match-child-rape-penalties`) and name-only race/ethnicity tables remain excluded.
- Missing data is never zero.

## 6. Data architecture

```text
content/
  countries.json        196 countries: attributes, region, capital lat/lon, GDP pc
  catalog.json          normalized rows for 117 datasets (96 country + 21 city), pinned to rankd commit; includes derived McDonald's restaurant counts
  metrics.json          allowlist + prompt wording + direction + category + sensitive flags + optional ask/weight/derived
  frames.json           125 frames (65 country incl. USA context-only + 60 city) with tooltip/term/weight fields
  clubs.json            10 curated club/culture membership sets
  regions.json          16 UN M49 subregion membership sets + 3 combined Asian groupings + Eurasia
  featured.json         featured metric+frame pairs (McDonald's count with large / medium-large / mid-size-or-smaller)
  country-aliases.json  common country aliases
  city-aliases.json     common city aliases
src/
  index.html, archive.html, how-to-play.html, sources.html, about.html
  app.mjs, game-core.mjs, archive.mjs, sources.mjs, styles.css, favicon.svg
  data/days/YYYY-MM-DD.json, data/schedule.json, data/sources.json, data/places.json
tools/
  sync-rankd.mjs        reads rankd, cleans city rows, writes countries.json + catalog.json
  build-days.mjs        evaluates frames, percentage scoring, scheduling, frozen days
  validate.mjs          structural checks
tests/
```

Key decisions:

- **196-country universe** from rankd `country_attributes.csv`; territories and UK nations excluded.
- **Taiwan** absent from country attributes and World Bank tables, so excluded from country prompts; noted on Sources.
- **City keys**: normalized `ISO3|name`, stripping trailing state/country codes. City rows are cleaned at sync.
- **Places registry** built only from cleaned city tables, so fake regions/administrative names never appear in autocomplete.
- **Frozen days** deterministic; today's schedule regenerated after prompt-format/frame changes.
- **localStorage key `rankrillion:v6:<date>`**; old v5 saves ignored.

## 7. Client

- Vanilla ES modules, no runtime deps, no browser build step.
- Daily flow: prompt → 45s timer/blocking validation → reveal (tier, points, sample answers, explanations, sources) → next → results.
- Invalid/ambiguous answers show an inline error and do not advance or change score; timer keeps running.
- Frameless prompts hide the Frame definition box and frame source line; the Title is always the “Name a …” sentence.
- Size terms in titles and frame labels are dotted `.term-tip` spans with hover/focus tooltips showing the World Bank population threshold (e.g. “Medium-large = population over 30 million (World Bank, 2024).”).
- Results list uses compact topics; share text uses emoji ladder, score /700, and a "You know your <best category>!" line based on average points in each category.
- Autocomplete from cleaned places registry, never only the valid set.
- Reload resumes current prompt/reveal/results; expired timer resolves as timeout.
- Archive replays frozen days; Sources lists every frame/metric with caveat and sensitive chips.
- Mobile-first, keyboard accessible, reduced-motion supported, no external fonts/trackers.

## 8. Hosting and repo

- Public repo: https://github.com/MichaelYao88/rankrillion
- GitHub Pages deploys `src/` on push to `main` after `npm run check`.
- CI runs `npm run check` on pushes/PRs. Licence TBD (all-rights-reserved until chosen).

## 9. Status

- [x] Static site, CI, Pages workflow, live at https://michaelyao88.github.io/rankrillion/.
- [x] 196-country + 21-city-metric snapshot from rankd `4b8a89f`; 117 metrics (including derived McDonald's restaurant counts).
- [x] 125 frames: income, geography, hemispheres, Eurasia, combined Asian regions, population-size with tooltips, clubs/culture, language, UN M49 subregions, 6 outside-* complements, frameless worldwide; microstates removed.
- [x] Percentage tier cuts, ties, natural frames exclude the metric's #1 answer.
- [x] 26 sensitive metrics unlocked, marked, weighted, 2–3/day.
- [x] Invalid answers blocked/retryable while clock runs.
- [x] City tables cleaned of administrative areas; WHO PM2.5 trimmed to 1,645 real cities.
- [x] 30-day schedule frozen through 2026-12-25 with legacy city prompts repaired to ≥36; 18 frameless, 9 outside-* prompts; no repeated top 3 per metric; featured McDonald's prompts with large/mid-size frames; countries ≥18 / cities ≥36 eligible answers; west/east hemisphere and combined Asian region frames in use.
- [x] 23 tests + headless browser smoke (including tooltip focus test) passing.
- [ ] Extend schedule past 2027-01-20.
- [ ] More city attributes/metrics and dated clubs.
- [ ] Licence decision and custom domain (optional).

## 10. Tests

- Tier ladder: percentage cutoffs at 196/55/20/5/1200 answers (expanded Deep Cut/Cultural Ambassador, lower Tourist, smaller NPC); unique #1, tied #1, boundaries; Lowest variant scoring/category; missing-country +10s bonus (e.g. Taiwan).
- Competition ranking/ties.
- `normalizeText`/aliases: U.S.A., UK, Türkiye, Côte d’Ivoire, St. Louis, San Jose ambiguity.
- Share text, scoring, date/timer helpers.
- Data: 7 prompts (4+3)/day, no repeated frame/metric, pair uniqueness, eligibility 5–1500, distinct values, top ties, exact rank/points/tier, cooldowns, source links, sensitivity quota, subregion usage.
- Prompt shape: title matches `Name a/an …`, ends with period; `question` is the deeper line; frameless ≥8, outside-* ≥6; no excludedTop/excludedPlaces fields or “excluded” title suffix; no two prompts on the same metric share the same top 3; natural frames disinclude the metric's #1 (one-person households exclude NOR, Northern Hemisphere female homicide excludes ZAF); countries ≥18 / cities ≥36 eligible answers after the frozen cutoff; west/east hemisphere frames used; microstates absent from future days; size tooltip prompts present; tooltip test checks CSS hover/focus rule and title HTML; featured McDonald's prompts cover the large, medium-large and mid-size-or-smaller frames; future days contain no mid-size-or-larger wording and include the new group/climate filters and city joins.
- Content: 196 countries, 117 datasets (derived McDonald's count 71 rows, USA 13,124 / Vietnam 40), 26 sensitive flagged/matched, 125 frames with outside-* complements, hemisphere, Eurasia and combined Asian region frames, frameless flags and size tooltips, clubs/regions/featured well formed; cleaned city names (no admin areas; PM2.5 only core cities; renames; kept real towns).
- `build-days --check` verifies frozen days match deterministic build.
- Headless browser smoke: invalid blocked + timer continues, valid acceptance, full run, reload resume, archive, how-to-play, sources, day 2 blocking, tooltip focus visibility.

## 11. Open questions

1. ~~IshowSpeed tier uses a real person’s name~~ Resolved 2026-12-24: tier renamed to "Cultural Ambassador".
2. Krillion similarity: ladder and “One in a …” inspired; our own prompts/copy/visuals.
3. Licence.
4. Domain.
5. Taiwan supplementary row or keep excluded.
6. Ads (none in v1).
7. Schedule horizon (30 days).
8. Sensitive-topic density (38%); setting can be tuned.
9. Frameless frequency (18/210) and outside-* frequency (17/210); weights can be tuned.
10. Population size thresholds: small <10M, medium 10–20M (range), mid-sized ≥20M, mid-size or smaller ≤50M, medium-large >30M, large >50M, giant >100M (World Bank 2024). Change only if the cutoffs should differ. Size synonyms are tooltip-only; no hover state is available on devices without hover, but focus/tap shows it and the Frame rule repeats it.

## 12. Decisions log

| Date | Decision |
|---|---|
| 2026-12-29 | Deep Cut widened ~2% (10/196), Cultural Ambassador 24/196, Immigrant 40/196, Tourist 109/196, NPC 110+; cutoff fractions 10/24/40/109 applied to any field size. UK aliases now include England/Scotland/Wales/Northern Ireland and country answers refresh aliases on rebuild. Entry field enables browser spellcheck; fuzzy spell-check covers aliases and missing countries. City prompts highlight “city” (and colour “country” separately when both appear). |
| 2026-12-29 | Added curated Lowest prompt on 2026-12-28: “Name a rich country with the lowest democracy score.” (Saudi Arabia leads; rich-frame lowest variant via schedule-swaps direction:low). |
| 2026-12-29 | Removed all “ranked most in the middle” / Most average prompts and restored standard prompts. Missing countries (starting with Taiwan) now give +10 seconds once per prompt and a note that they should be in the dataset. Results screen keeps Play yesterday's puzzle / Unlock unlimited inline in the results actions (floating CTA reverted). |
| 2026-12-26 | City universe restricted to cities with UN WUP metro population ≥1,000,000 across every city metric and frame; frozen city prompts trimmed/rescored and any prompt below 36 answers regenerated. Today's highest and lowest price-to-income prompts remain (42 big cities each). |
| 2026-12-29 | Added a new autism-rates prompt via `schedule-swaps.json`: 2027-01-02 `autism|landlocked` → `autism|richer`, “Name a richer country with the highest estimated autism rate.” New swap-only `richer` frame: GDP per capita over $40,000 (World Bank, 2024), 27 eligible autism answers including Germany, Finland, Australia, Canada, Sweden, the United States and other popular rich countries. The $40k cut excludes worldwide #1 Brunei ($33,153), Japan, South Korea and Spain; swap-only frames are never offered to the normal scheduler. |
| 2026-12-25 | Tier cutoffs re-scaled: Deep Cut #2–6, Cultural Ambassador #7–20, Immigrant #21–36, Tourist #37–105, NPC #106+ (fractions 6/20/36/105 of 196 applied to any field size). Seeded results distribution mean lowered to 18–23k km. Added Most average category (one boring prompt per metric category, 13 total) and Lowest category (today now has lowest price-to-income alongside highest). |
| 2026-12-25 | Partner-violence prompt on 2026-12-25 moved to a new Eurasia frame (Europe+Asia incl. transcontinental), with Finland curated as a sample answer (`samplePicks`). Touch devices no longer autofocus the entry field so the keyboard doesn't cover the prompt. |
| 2026-12-25 | Repaired legacy prompts below city 36 (and retired microstates) out of published days; added combined West+South, South+Southeast and East+Southeast Asian country/city frames. |
| 2026-12-25 | Country prompts need ≥18 eligible answers, city prompts need ≥36. Added Western/Eastern Hemisphere country frames and city joins. Removed the microstates category. Frozen days through 2026-12-25 stay verbatim and seed the scheduler; future days regenerated. |
| 2026-12-24 | Removed the “top 3 excluded” variant. Natural frames must exclude the metric's #1 base answer (N=1); scheduler also enforces unique top 3 sets per metric. Fixed in-place ranking mutation, refreshed docs, and added a future-days preview archive (`preview.html`). |
| 2026-12-24 | Sources moved into About; top nav is Play · How to play · Archive · About. |
| 2026-12-24 | Prompt timer raised from 30s to 45s. Minimum eligible answers raised from 5 to 18; all 30 days regenerated. City homicide table merges Wikipedia worldwide with UNODC 2023 city-level rates. |
| 2026-12-24 | Results "next" CTA offers yesterday's puzzle, then Unlock unlimited once yesterday is played; completed home page shows the same prompt on reload. Archive moved into a right-side hamburger menu. |
| 2026-12-24 | Copied result includes a "You know your <best category>!" line based on average points per metric category. |
| 2026-12-22 | Name: Rankrillion. |
| 2026-12-22 | Seven prompts/day, 4 country + 3 city, any eligible answer scores by rank. |
| 2026-12-22 | Tier ladder: Rankrillion 100; Deep Cut 85; IshowSpeed 60 (renamed Cultural Ambassador 2026-12-24); Immigrant 30; Tourist 15; NPC 10. Max 700. |
| 2026-12-22 | Tied #1: no Rankrillion; ranks through Deep Cut cutoff are Deep Cut. |
| 2026-12-22 | Public repo, static site, no backend; GitHub Pages via Actions. |
| 2026-12-22 | Snapshot pinned to rankd `4b8a89f`; 30 days frozen 2026-12-22 → 2027-01-20. |
| 2026-12-22 | Removed metric-threshold frames; recognisable groups + club/culture/language/left-hand traffic. |
| 2026-12-23 | Added 16 UN M49 subregions as country and city-joined frames. |
| 2026-12-23 | Percentage-based tier cuts from the 196-country baseline; min eligible 5. |
| 2026-12-23 | Invalid answers blocked and retryable instead of scoring 0; timer keeps running. |
| 2026-12-23 | Sensitive topics unlocked and scheduled 2–3/day, weighted 4×; 26 sensitive metrics. Explicit child-abuse minors excluded. |
| 2026-12-23 | City cleanup: drop admin areas/townships; WHO PM2.5 4,620 → 1,645 real cities; rename Kaliningrad/Augusta. |
| 2026-12-23 | Prompt copy standardized to “Name a ___ with ___” questions (e.g. “Name a rich country with higher teen births.”), with the deeper line as subline. |
| 2026-12-23 | Not every prompt needs a frame: worldwide country/city prompts are frameless and hidden Frame boxes; frameless weight 8× (16 prompts in schedule). |
| 2026-12-23 | Added outside Europe/Asia/Africa/North America/South America/Oceania frames plus city joins. |
| 2026-12-23 | Added top-3-excluded variants on broad frames; ranks re-based after removing metric ranks 1–3; normal/excluded variants share pair slot. `localStorage` key bumped to v5. |
| 2026-12-23 | Derived McDonald's restaurant count metric (2024 per-million × 2024 World Bank population, rounded; ≥1 only; lower is deeper) with custom ask “fewer McDonald's restaurants while still having at least one”. Featured pairs with large, mid-size-or-larger and mid-size-or-smaller frames boosted to appear from day 2. |
| 2026-12-23 | NPC relaxed to anything outside the top 50%: Tourist cutoff is `max(immigrant + 1, ceil(N/2))` (196-field: Tourist #20–98, NPC #99+). |
| 2026-12-23 | Population size taxonomy aligned: microstates <500k, small <10M, mid-size 10–50M, mid-size or larger ≥10M, mid-size or smaller ≤50M, large >50M, giant >100M. Size frames get hover/focus tooltips (`.term-tip`) in the prompt title and frame label explaining the exact cut. Size frames weight 3×; localStorage key bumped to v6. |
| 2026-12-29 | Unified "mid-size or larger" prompt wording into "large country" and redefined large countries as population over 40 million (38 countries; adds Spain, Algeria, Iraq, Argentina, Afghanistan, Canada and Yemen over the old >50M cut). Legacy schedule-only frames keep the seeded 30-day plan stable; future days were upgraded (2026-12-27 McDonald's becomes very-rich, 2027-01-06 top-wine becomes middle-income to avoid duplicate frames/pairs). The Future preview shows each prompt's #1 answer, and the reveal shows the #1 answer alongside the 2–5 and 6–9 sample answers. |
| 2026-12-29 | Revised size ladder: large restored to >50M, new medium-large = >30M (replaces the >40M large move), new medium = >10M, mid-sized redefined to ≥20M, small <10M, giant >100M, mid-size or smaller ≤50M; old mid-size-or-larger kept context-only for the frozen archive. Added filters: FIFA World Cup 2026 qualified vs not, tropical vs not (capital within ±23.44° latitude), G20, G7, and city joins (e.g. city in a G20 country). Days through 2026-12-29 are frozen; future days regenerated (2027-01-01/02 swaps keep the richer autism prompt on Jan 2). |
| 2026-12-29 | Added death penalty filters: `death-penalty` (76 table countries retaining the death penalty in law for ordinary crimes, Amnesty International/Wikipedia 2026) vs `not-death-penalty`, with city joins `in-death-penalty` and `in-not-death-penalty`; future days regenerated and the 2027-01-02 autism prompt preserved via updated swaps. |
| 2026-12-30 | Shortened death-penalty prompt wording to “death penalty country” / “non-death-penalty country” and city forms; capped city prompts at 2 per day (5 country + 2 city) for days after 2026-12-29, regenerating future days and preserving the 2027-01-02 autism prompt with updated swaps. Frozen archive days before 2026-12-30 keep their original 4+3 line-up. |
| 2026-12-30 | Fixed `medium-countries` from an open-ended >10M frame into a real 10–20M range (now excludes large countries like the US, China and India); future days regenerated and swaps updated (east-hemisphere and outside-Europe coverage retained). |
