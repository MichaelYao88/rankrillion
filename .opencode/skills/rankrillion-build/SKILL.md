---
name: Rankrillion Build Rules
description: Build, edit, schedule, and verify Rankrillion daily prompts, frames, filters, size tiers, swap rules, preview/reveal UI, and tests. Use for any change in C:\Users\Crims\code\rankrillion.
---

# Rankrillion Build Rules

Project root: `C:\Users\Crims\code\rankrillion`. This is the Rankrillion repo only (a separate `rankd` repo supplies the country/city snapshots; never edit `rankd` unless the user explicitly asks).

## Product invariants

- **7 prompts/day**, same for everyone, UTC rollover:
  - **5 country + 2 city** for generated days after `2026-12-29`.
  - **Maximum 2 city prompts/day** — never ship 3 city prompts on a future day.
  - Frozen archive days `2026-12-22 → 2026-12-29` keep their historical **4 country + 3 city** line-up; do not rewrite them just to match new rules.
- **45 seconds** per prompt; **one valid answer** per prompt.
- Invalid/ambiguous answers are blocked with an error and do **not** score or advance; the timer keeps running.
- Any eligible country/city scores; tier is determined by metric rank using percentage cutoffs, not fixed absolute ranks.
- **Sensitive topics are intentionally unlocked** and heavily scheduled: 2–3 sensitive country prompts/day (plus sensitive city prompts). Do not remove/sanitize them.
- Sensitive/controversial prompts use plain, direct wording; keep explicit child-abuse minors excluded.
- Same prompts for everyone; no accounts/backend; `localStorage` key is `rankrillion:v7:<date>`.

## Prompt copy and filters

- Prompt titles use plain, casual language: `Name a/an …` followed by `with …`, `where …` or `that …`, and end with a period. The `phrase` field in `content/metrics.json` supplies this wording. The precise metric and source remain in the reward screen's source box. Archived days also receive updated wording, while their answers and scores stay frozen.
- Avoid verbose filter phrasing when a short label works. For death penalty prompts use:
  - `Name a death penalty country with …`
  - `Name a non-death-penalty country with …`
  - `Name a city in a death penalty country with …`
  - `Name a city in a non-death-penalty country with …`
- Current group/climate filters:
  - **Death penalty countries**: `death-penalty` (76 countries in the 196 table retaining the death penalty in law for ordinary crimes, Amnesty International/Wikipedia 2026) vs `not-death-penalty`, plus city joins `in-death-penalty` / `in-not-death-penalty`.
  - **FIFA 2026 World Cup qualified** vs not qualified: `fifa-qualified` (46 countries in the table; England and Scotland map to the UK; Curaçao is not in the table) vs `not-fifa-qualified`, plus city joins.
  - **Tropical vs non-tropical**: `tropical` = capital latitude between `-23.44` and `23.44`; `not-tropical` is the complement; plus city joins.
  - **G20** (`g20`, 19 sovereign members) and **G7** (`g7`), plus city joins `in-g20` / `in-g7` (e.g. “Name a city in a G20 country with …”).
- Club lists live in `content/clubs.json`; frame wiring lives in `content/frames.json`. `countryNot` frames produce the “not” side; `cityCountry` frames produce city joins.

## Population-size ladder (keep these exact)

All size frames use World Bank 2024 population and must include a `tooltip` + `term` explaining the exact rule:

| Frame | Rule |
|---|---|
| `small-countries` | under 10 million |
| `medium-countries` | **range 10–20 million** (`op: "range"`, `min: 10000000`, `max: 20000000`) |
| `mid-size-countries` | 20 million or more (`>= 20000000`) |
| `mid-size-or-smaller` | 50 million or less |
| `medium-large` | over 30 million (`> 30000000`) |
| `big-countries` | large countries, over 50 million (`> 50000000`) |
| `giant-countries` | over 100 million (`> 100000000`) |

- **`medium` must stay a range** — never change it back to `> 10M` (that made it include all medium-or-greater countries such as USA/China/India). Tests assert medium prompts only contain 10–20M countries.
- `large` was restored from the temporary >40M definition to **>50M**; `medium-large` is the >30M frame.
- Old `mid-size-or-larger` (≥10M) is `contextOnly` archival only for the frozen 2026-12-24 prompt and hidden from Sources; never schedule it on future days.
- Income frames: `rich` = GDP pc >$20k, `very-rich` = >$50k; `richer` = >$40k is `swapOnly` and powers the curated 2027-01-02 autism prompt. Don't duplicate an existing frame with a synonym unless the user asks.
- Keep prompt copy concise: “medium country”, “mid-sized country”, “medium-large country”, “large country” — not “mid-size or larger country” for future days.

## Preview and reveal UI rules

- `src/preview.mjs` / `preview.html`: Future preview lists upcoming days and each prompt's **#1 answer** (flag, name, value) via `formatUnit` and `.preview-top` styling. Keep the spoiler wording.
- Reveal after each guess shows **three sample answers in rank order**:
  1. `#1` answer (`SAMPLE_BUCKETS` label `#1`)
  2. seeded pick from ranks `2–5`
  3. seeded pick from ranks `6–9`
- Player's own answer is appended when outside the samples (max 4 rows total); seeds are deterministic from prompt id/metric; `samplePicks` curates a pick within its bucket. No percentage-share display.

## Schedule/build rules

- Main files: `content/frames.json`, `clubs.json`, `regions.json`, `metrics.json`, `featured.json`, `schedule-swaps.json`, `countries.json`, `catalog.json`, aliases/duplicates.
- Build: `tools/build-days.mjs`. UI/helpers: `src/game-core.mjs`, `src/app.mjs`, `src/preview.mjs`.
- Frozen cutoff: `FROZEN_THROUGH = "2026-12-29"` in `tools/build-days.mjs`; days on/before are kept verbatim and seed the scheduler. Update only intentionally when the calendar advances.
- Scheduler invariants:
  - pair `(metric, frame)` never repeats in 30 days; same metric ≥4 days apart; same frame ≥3 days apart;
  - no repeated frame or metric within a day (except explicit standard+lowest pair support);
  - no two prompts on the same metric share the same top 3 answers;
  - country prompts need ≥18 eligible answers; city prompts ≥36; max 1,500; at least `min(5, eligible)` distinct values; >3 tied at #1 drops prompt;
  - 2–3 sensitive country prompts/day; ≥2 sensitive prompts/day; sensitive metric weight 4×;
  - frameless weight 8×; size + new filter frames weight 3×; featured pairs in `content/featured.json` weight 80× from day 2;
  - natural frames exclude the metric's base #1 (except mandatory scope frames, featured pairs, swap-only targets).
- City prompts: only cities with UN WUP metro population ≥1,000,000; drop administrative regions/townships; canonical city dedupe/aliases handle spelling variants.
- **Changing frame membership/order can reshuffle the deterministic future schedule and break swap `out` targets.** After any frame/club/filter/size change:
  1. edit frames/clubs/featured;
  2. run `node tools/build-days.mjs --write --force`;
  3. if a `schedule-swaps.json` entry errors because its `out` prompt moved, either remove the old out entry temporarily to inspect the new generated day and then rewrite the swap with a valid `out`/`in` pair, or adjust via a valid replacement;
  4. preserve curated items: e.g. **2027-01-02 autism** must stay `Name a wealthy country where autism is the most common.` via `autism|richer`; keep frozen historical swaps (12-24, 12-25, 12-28) intact;
  5. verify swap validation (pair, cooldown, sensitive count, top-3, 5+2 composition) passes.
- Don't hand-edit generated `src/data/days/*.json` as a substitute for config changes; regenerate with the build tool. Keep `src/data/schedule.json`, `sources.json`, `schedule-swaps.json` consistent.

## Workflow checklist

1. Inspect `git status --short --branch` and don't overwrite unrelated user work.
2. Make target change in content/tools/src/tests and update `README.md`, `PLAN.md`, `src/how-to-play.html` where rules changed.
3. Regenerate: `node tools/build-days.mjs --write --force`.
4. Run full checks: `npm run check` (also runs build `--check`; ~135+ tests).
5. Commit and push to `main` using normal repo workflow; wait for **CI** and **Deploy to GitHub Pages** workflows with `gh run list` / `gh run watch`.
6. Verify live at `https://rankrillion.com/...` with cache-busting (`?cb=...`) for the changed day JSON/source/script; report commit, test count, and exact definitions changed.
7. Never touch `rankd` for Rankrillion work. Preserve user commits and unrelated changes.

## Test coverage expectations

- When changing population sizes, update `tests/content.test.mjs` and `tests/data.test.mjs` to assert thresholds, prompt titles, and sample answer membership (e.g. medium excludes USA/CHN/IND and includes NLD/PRT/GRC).
- When changing filters, assert club membership/source, frame wiring, scheduled appearance, and answer membership for country/city joins.
- When changing layout rules, update the 7-prompt composition test (frozen 4+3 vs future 5+2), `README.md`, `PLAN.md`, and `src/how-to-play.html`.
- Docs may retain historical changelog rows with old rules, but current-state bullets must match the live build.
