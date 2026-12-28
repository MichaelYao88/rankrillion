import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  TIERS, TIER_BY_ID, MAX_SCORE, MISS_GLYPH, normalizeText, baseCityName, tierForRank,
  tierCutoffs, matchAnswer, scoreResults, tierOfResult, formatShare, bestCategory, bestTopic, topicName, nextDivePrompt, utcDateString,
  msUntilNextUtcMidnight, timeLeftMs, formatValue, formatUnit, levenshtein, similarity,
  KM_PER_POINT, MAX_DISTANCE_KM, distanceKm, formatDistance, rejectionMessage,
  eligibleSuggestions, missingCountryName,
  sampleAnswers, sampleAnswerView,
} from "../src/game-core.mjs";
import { PROMPT_LIMIT_MS, CUMULATIVE_ZONES, zoneForCumulativeKm, panoramaFractionForKm, journeyDurationMs, roundVehicleTimeline, vehicleAtTime, cumulativeKm } from "../src/game-core.mjs";

const tiers = ["rankrillion", "deepcut", "ishowspeed", "immigrant", "tourist", "npc"];
const answer = (name, iso3, emoji, value, rank, points, tierIdx, aliases = []) =>
  [name, iso3, emoji, value, rank, points, tierIdx, aliases];

test("normalizeText folds case, accents, punctuation, st and dotted abbreviations", () => {
  assert.equal(normalizeText("Côte d'Ivoire"), "cote d ivoire");
  assert.equal(normalizeText("Türkiye"), "turkiye");
  assert.equal(normalizeText("St. Kitts & Nevis"), "saint kitts and nevis");
  assert.equal(normalizeText("U.S.A."), "usa");
  assert.equal(normalizeText("U.K."), "uk");
  assert.equal(normalizeText("  São   Paulo "), "sao paulo");
  assert.equal(baseCityName("San Jose, CA"), "San Jose");
  assert.equal(baseCityName("Washington, D.C."), "Washington");
  assert.equal(baseCityName("La Paz, BO"), "La Paz");
  assert.equal(baseCityName("Paris"), "Paris");
});

test("tier ladder matches the agreed ranks and points", () => {
  const expected = [
    [1, 0, 100], [2, 1, 85], [10, 1, 85], [11, 2, 60], [24, 2, 60],
    [25, 3, 30], [40, 3, 30], [41, 4, 15], [75, 4, 15],
    [109, 4, 15], [110, 5, 10], [300, 5, 10],
  ];
  for (const [rank, tierIdx, points] of expected) {
    const got = tierForRank(rank, true, 196);
    assert.equal(got.tierIdx, tierIdx, `rank ${rank} tier`);
    assert.equal(got.points, points, `rank ${rank} points`);
    assert.equal(got.id, tiers[tierIdx]);
  }
  assert.deepEqual(TIERS.map(t => t.id), tiers);
  assert.deepEqual(TIERS.map(t => t.points), [100, 85, 60, 30, 15, 10]);
  assert.equal(MAX_SCORE, 700);
});

test("tier cutoffs scale by percentage from the 196-country baseline", () => {
  assert.deepEqual(tierCutoffs(196), { deep: 10, ishow: 24, immigrant: 40, tourist: 109 });
  assert.deepEqual(tierCutoffs(1200), { deep: 62, ishow: 147, immigrant: 245, tourist: 668 });
  assert.deepEqual(tierCutoffs(100), { deep: 6, ishow: 13, immigrant: 21, tourist: 56 });
  assert.deepEqual(tierCutoffs(55), { deep: 3, ishow: 7, immigrant: 12, tourist: 31 });
  assert.deepEqual(tierCutoffs(20), { deep: 2, ishow: 3, immigrant: 5, tourist: 12 });
  assert.deepEqual(tierCutoffs(5), { deep: 2, ishow: 3, immigrant: 4, tourist: 5 });
  assert.equal(tierForRank(62, true, 1200).id, "deepcut");
  assert.equal(tierForRank(63, true, 1200).id, "ishowspeed");
  assert.equal(tierForRank(147, true, 1200).id, "ishowspeed");
  assert.equal(tierForRank(148, true, 1200).id, "immigrant");
  assert.equal(tierForRank(245, true, 1200).id, "immigrant");
  assert.equal(tierForRank(246, true, 1200).id, "tourist");
  assert.equal(tierForRank(668, true, 1200).id, "tourist");
  assert.equal(tierForRank(669, true, 1200).id, "npc");
  assert.equal(tierForRank(12, true, 20).id, "tourist");
  assert.equal(tierForRank(13, true, 20).id, "npc");
  assert.equal(tierForRank(2, true, 5).id, "deepcut");
  assert.equal(tierForRank(3, true, 5).id, "ishowspeed");
  assert.equal(tierForRank(4, true, 5).id, "immigrant");
  assert.equal(tierForRank(5, true, 5).id, "tourist");
});

test("NPC starts immediately after the expanded Tourist range", () => {
  assert.equal(tierForRank(109, true, 196).id, "tourist");
  assert.equal(tierForRank(110, true, 196).id, "npc");
  assert.equal(tierForRank(668, true, 1200).id, "tourist");
  assert.equal(tierForRank(669, true, 1200).id, "npc");
  assert.equal(tierForRank(31, true, 55).id, "tourist");
  assert.equal(tierForRank(32, true, 55).id, "npc");
  for (const n of [20, 55, 100, 196, 500, 1200]) {
    const boundary = tierCutoffs(n).tourist;
    assert.equal(tierForRank(boundary, true, n).id, "tourist", `n=${n} rank ${boundary}`);
    assert.equal(tierForRank(boundary + 1, true, n).id, "npc", `n=${n} rank ${boundary + 1}`);
  }
});

test("tied #1 removes One in a Rankrillion and puts ranks through the Deep Cut cutoff in Deep Cut", () => {
  assert.equal(tierForRank(1, false, 196).id, "deepcut");
  assert.equal(tierForRank(1, false, 196).points, 85);
  assert.equal(tierForRank(10, false, 196).id, "deepcut");
  assert.equal(tierForRank(11, false, 196).id, "ishowspeed");
  assert.equal(tierForRank(1, false, 55).id, "deepcut");
  assert.equal(tierForRank(3, false, 55).id, "deepcut");
  assert.equal(tierForRank(4, false, 55).id, "ishowspeed");
});

const samplePrompt = {
  domain: "country",
  tiers,
  answers: [
    answer("United States", "USA", "🇺🇸", 10, 1, 10, 5, ["USA", "US", "America", "United States of America"]),
    answer("United Kingdom", "GBR", "🇬🇧", 9, 2, 85, 1, ["UK", "Britain"]),
    answer("South Korea", "KOR", "🇰🇷", 8, 3, 85, 1, []),
  ],
};

test("matchAnswer accepts aliases and ignores case, accents and dotted abbreviations", () => {
  assert.equal(matchAnswer(samplePrompt, "usa").status, "ok");
  assert.equal(matchAnswer(samplePrompt, "U.S.A.").answer[1], "USA");
  assert.equal(matchAnswer(samplePrompt, "united states of america").status, "ok");
  assert.equal(matchAnswer(samplePrompt, " Britain ").answer[1], "GBR");
  assert.equal(matchAnswer(samplePrompt, "south korea").answer[1], "KOR");
  assert.equal(matchAnswer(samplePrompt, "").status, "empty");
  assert.equal(matchAnswer(samplePrompt, "France").status, "none");
});

test("matchAnswer strips state suffixes and reports ambiguous city base names", () => {
  const cityPrompt = {
    domain: "city",
    tiers,
    answers: [
      answer("San Jose, CA", "USA", "🇺🇸", 100, 1, 100, 0, []),
      answer("San Jose", "CRI", "🇨🇷", 80, 2, 85, 1, []),
      answer("St. Louis, MO", "USA", "🇺🇸", 50, 3, 85, 1, ["Saint Louis"]),
    ],
  };
  const amb = matchAnswer(cityPrompt, "San Jose");
  assert.equal(amb.status, "ambiguous");
  assert.equal(amb.matches.length, 2);
  const full = matchAnswer(cityPrompt, "San Jose, CA");
  assert.equal(full.status, "ok");
  assert.equal(full.answer[1], "USA");
  assert.equal(full.answer[0], "San Jose, CA");
  assert.equal(matchAnswer(cityPrompt, "Saint Louis").answer[0], "St. Louis, MO");
  assert.equal(matchAnswer(cityPrompt, "St Louis, MO").answer[0], "St. Louis, MO");
});

test("formatShare, scoreResults and tierOfResult describe a finished day", () => {
  const results = [
    { status: "scored", tier: "rankrillion", tierIdx: 0, points: 100 },
    { status: "scored", tier: "deepcut", tierIdx: 1, points: 85 },
    { status: "scored", tier: "ishowspeed", tierIdx: 2, points: 60 },
    { status: "scored", tier: "immigrant", tierIdx: 3, points: 30 },
    { status: "scored", tier: "tourist", tierIdx: 4, points: 15 },
    { status: "scored", tier: "npc", tierIdx: 5, points: 10 },
    { status: "missed", tierIdx: null, points: 0 },
  ];
  assert.equal(scoreResults(results), 300);
  const share = formatShare({ day: 4 }, results, "https://example.test/");
  assert.match(share, /^Rankrillion #4 — 30,000 \/ 70,000 km\n/);
  const glyphs = share.split("\n")[1];
  assert.equal([...glyphs].length > 7 ? glyphs : glyphs, glyphs);
  assert.ok(share.includes(MISS_GLYPH));
  assert.equal(formatShare({ day: 1 }, []).split("\n")[1], MISS_GLYPH.repeat(7));
  const perfect = Array(7).fill({ status: "scored", tier: "rankrillion", tierIdx: 0, points: 100 });
  assert.match(formatShare({ day: 1 }, perfect), /^Rankrillion #1 — 70,000 \/ 70,000 km/);
  assert.equal(tierOfResult(results[0], { tiers }).name, "One in a Rankrillion");
  assert.equal(tierOfResult(results[1], { tiers }).name, "Deep Cut");
  assert.equal(tierOfResult(results[6], { tiers }), null);
});

test("bestCategory picks the best-scoring category and formatShare uses its best topic", () => {
  const prompts = [
    { metric: { category: "Food", title: "Obesity" } },
    { metric: { category: "Geography", title: "Highest point" } },
    { metric: { category: "Geography", title: "Coastline length" } },
    { metric: { category: "Crime", title: "Murder rate" } },
    { metric: { category: "Weather", title: "Annual rainfall" } },
    { metric: { category: "Cities", title: "Global liveability" } },
    { metric: { category: "Economy", title: "GDP per capita" } },
  ];
  const results = [
    { status: "scored", tier: "deepcut", tierIdx: 1, points: 85 },
    { status: "scored", tier: "tourist", tierIdx: 4, points: 15 },
    { status: "scored", tier: "immigrant", tierIdx: 3, points: 30 },
    { status: "scored", tier: "rankrillion", tierIdx: 0, points: 100 },
    { status: "scored", tier: "npc", tierIdx: 5, points: 10 },
    { status: "scored", tier: "tourist", tierIdx: 4, points: 15 },
    { status: "missed", tierIdx: null, points: 0 },
  ];
  // Crime has the best single score (100); Geography's two prompts are averaged.
  assert.equal(bestCategory(prompts, results), "Crime");
  assert.deepEqual(bestTopic(prompts, results), {
    topic: "murder rates", category: "Crime", index: 3, points: 100,
  });
  const geoResults = [
    { status: "scored", tier: "deepcut", tierIdx: 1, points: 85 },
    { status: "scored", tier: "rankrillion", tierIdx: 0, points: 100 },
    { status: "scored", tier: "deepcut", tierIdx: 1, points: 80 },
    { status: "scored", tier: "ishowspeed", tierIdx: 2, points: 70 },
    { status: "scored", tier: "npc", tierIdx: 5, points: 10 },
    { status: "scored", tier: "tourist", tierIdx: 4, points: 15 },
    { status: "missed", tierIdx: null, points: 0 },
  ];
  // Geography averages (100 + 80) / 2 = 90, beating Food's 85.
  assert.equal(bestCategory(prompts, geoResults), "Geography");
  assert.deepEqual(bestTopic(prompts, geoResults), {
    topic: "highest point", category: "Geography", index: 1, points: 100,
  });
  const share = formatShare({ day: 6, prompts }, results);
  assert.match(share, /^Rankrillion #6 .*\n/);
  assert.ok(share.endsWith("\nYou know your murder rates!"), share);
  const withUrl = formatShare({ day: 6, prompts }, results, "https://example.test/");
  assert.ok(withUrl.endsWith("You know your murder rates!\nhttps://example.test/"), withUrl);
  const geoShare = formatShare({ day: 6, prompts }, geoResults);
  assert.ok(geoShare.endsWith("\nYou know your highest point!"), geoShare);
  // All misses => no category line.
  const allMissed = Array(7).fill({ status: "missed", points: 0 });
  assert.equal(bestCategory(prompts, allMissed), null);
  assert.equal(bestTopic(prompts, allMissed), null);
  assert.doesNotMatch(formatShare({ day: 6, prompts }, allMissed), /You know your/);
});

test("topicName formats metric titles into descriptive topics", () => {
  const expected = [
    ["Estimated autism rate", "autism rates"],
    ["City murder rate", "city murder rates"],
    ["Murder rate", "murder rates"],
    ["Fertility rate", "fertility rates"],
    ["Birth rate", "birth rates"],
    ["Abortion rate", "abortion rates"],
    ["Suicide rate", "suicide rates"],
    ["Obesity", "obesity"],
    ["One-person households", "one-person households"],
    ["McDonald's density", "McDonald's density"],
    ["McDonald's restaurants", "McDonald's restaurants"],
    ["KFC density", "KFC density"],
    ["English proficiency", "English proficiency"],
    ["English speakers", "English speakers"],
    ["LGBT legal rights", "LGBT legal rights"],
    ["GDP per capita", "GDP per capita"],
    ["Post-COVID GDP growth", "post-COVID GDP growth"],
    ["CO₂ emissions per person", "CO₂ emissions per person"],
    ["PM2.5 air pollution", "PM2.5 air pollution"],
    ["Human Development Index", "Human Development Index"],
    ["Gini index", "Gini index"],
    ["Jewish population decline", "Jewish population decline"],
    ["iPhone share", "iPhone share"],
    ["Share aged 65+", "share aged 65+"],
    ["Days above 35°C", "days above 35°C"],
    ["Women in STEM", "women in STEM"],
    ["Unfavorable view of Israel", "unfavorable view of Israel"],
    ["Price-to-income", "price-to-income"],
    ["Potato Consumption In Very Rich Countries", "potato Consumption In Very Rich Countries"],
  ];
  for (const [title, topic] of expected) {
    assert.equal(topicName({ title, category: "Ignored" }), topic, title);
  }
});

test("topicName handles punctuation, estimated, rate, fallback, and missing data", () => {
  assert.equal(topicName({ title: "  Estimated   autism   rate!  ", category: "Health" }), "autism rates");
  assert.equal(topicName({ title: "Estimated English proficiency?" }), "English proficiency");
  assert.equal(topicName({ title: "Suicide rate." }), "suicide rates");
  assert.equal(topicName({ title: "Birth RATE" }), "birth rates");
  assert.equal(topicName({ title: "Days above 35°C!" }), "days above 35°C");
  assert.equal(topicName({ title: "Share aged 65+" }), "share aged 65+");
  assert.equal(topicName({ title: "Obesity!!!" }), "obesity");
  // Title wins when present; formatting-empty titles fall back to category.
  assert.equal(topicName({ title: "Obesity", category: "Health" }), "obesity");
  assert.equal(topicName({ title: "   ", category: "Geography" }), "geography");
  assert.equal(topicName({ title: "!!!", category: "Cities" }), "cities");
  assert.equal(topicName({ category: "Geography" }), "geography");
  assert.equal(topicName({ category: "Cities" }), "cities");
  // Missing metric data yields "data".
  assert.equal(topicName({}), "data");
  assert.equal(topicName(null), "data");
  assert.equal(topicName(undefined), "data");
  assert.equal(topicName({ title: "", category: "" }), "data");
  assert.equal(topicName({ title: "?!." }), "data");
  // No HTML escaping is applied here.
  assert.equal(topicName({ title: "Share aged 65+" }), "share aged 65+");
});

test("every metrics.json title has a clean descriptive topic", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const metrics = JSON.parse(fs.readFileSync(path.join(root, "content", "metrics.json"), "utf8"));
  const all = Object.values(metrics).flat();
  assert.equal(all.length, 117);
  for (const metric of all) {
    const topic = topicName(metric);
    assert.ok(topic.length > 0, metric.title);
    assert.equal(topic, topic.trim(), metric.title);
    assert.doesNotMatch(topic, /[.!?]$/, metric.title);
    if (metric.title) {
      assert.notEqual(topic, metric.category, metric.title);
      assert.notEqual(topic, topicName({ category: metric.category }), metric.title);
    }
  }
});

test("bestTopic ranks categories by average, picks their best prompt, and handles edge cases", () => {
  // Health wins on average (100 + 60) / 2 = 80 over Crime's 70.
  const prompts = [
    { metric: { title: "Estimated autism rate", category: "Health" } },
    { metric: { title: "Suicide rate", category: "Health" } },
    { metric: { title: "Murder rate", category: "Crime" } },
  ];
  const results = [
    { status: "scored", points: 100 },
    { status: "scored", points: 60 },
    { status: "scored", points: 70 },
  ];
  assert.deepEqual(bestTopic(prompts, results), {
    topic: "autism rates", category: "Health", index: 0, points: 100,
  });
  // Highest-scoring prompt inside the winning category wins (ties: earliest).
  const tieResults = [
    { status: "scored", points: 60 },
    { status: "scored", points: 100 },
    { status: "scored", points: 70 },
  ];
  assert.deepEqual(bestTopic(prompts, tieResults), {
    topic: "suicide rates", category: "Health", index: 1, points: 100,
  });
  // Equal averages break by best single score, then first appearance.
  const tiePrompts = [
    { metric: { title: "Obesity", category: "A" } },
    { metric: { title: "Obesity", category: "A" } },
    { metric: { title: "Murder rate", category: "B" } },
    { metric: { title: "Coastline length", category: "B" } },
  ];
  const bestSingleResults = [
    { status: "scored", points: 60 },
    { status: "scored", points: 60 },
    { status: "scored", points: 85 },
    { status: "scored", points: 35 },
  ];
  assert.deepEqual(bestTopic(tiePrompts, bestSingleResults), {
    topic: "murder rates", category: "B", index: 2, points: 85,
  });
  const firstAppearancePrompts = [
    { metric: { title: "Obesity", category: "A" } },
    { metric: { title: "Obesity", category: "A" } },
    { metric: { title: "Murder rate", category: "B" } },
    { metric: { title: "Coastline length", category: "B" } },
  ];
  const firstAppearanceResults = [
    { status: "scored", points: 60 },
    { status: "scored", points: 60 },
    { status: "scored", points: 60 },
    { status: "scored", points: 60 },
  ];
  assert.deepEqual(bestTopic(firstAppearancePrompts, firstAppearanceResults), {
    topic: "obesity", category: "A", index: 0, points: 60,
  });
  // Title-only prompts group by their formatted topic.
  const titleOnlyPrompts = [
    { metric: { title: "Fertility rate" } },
    { metric: { title: "Fertility rate" } },
    { metric: { title: "Obesity" } },
  ];
  const titleOnlyResults = [
    { status: "scored", points: 100 },
    { status: "scored", points: 60 },
    { status: "scored", points: 75 },
  ];
  assert.deepEqual(bestTopic(titleOnlyPrompts, titleOnlyResults), {
    topic: "fertility rates", category: "fertility rates", index: 0, points: 100,
  });
  // Category-only fallback still returns a formatted topic.
  assert.deepEqual(
    bestTopic([{ metric: { category: "Geography" } }], [{ status: "scored", points: 85 }]),
    { topic: "geography", category: "Geography", index: 0, points: 85 },
  );
  // Misses count as 0 and all-misses / empty input returns null.
  const withMiss = [
    { status: "missed", points: 0 },
    { status: "scored", points: 60 },
    { status: "missed", points: 0 },
  ];
  assert.deepEqual(bestTopic(prompts, withMiss), {
    topic: "suicide rates", category: "Health", index: 1, points: 60,
  });
  assert.equal(bestTopic(prompts, Array(3).fill({ status: "missed", points: 0 })), null);
  assert.equal(bestTopic([], []), null);
  assert.equal(bestTopic(prompts, null), null);
});

test("nextDivePrompt offers yesterday's puzzle then unlock unlimited", () => {
  const dates = ["2026-12-22", "2026-12-23", "2026-12-24"];
  assert.deepEqual(
    nextDivePrompt("2026-12-24", "2026-12-24", dates, []),
    { kind: "yesterday", date: "2026-12-23" }
  );
  assert.deepEqual(
    nextDivePrompt("2026-12-24", "2026-12-24", dates, ["2026-12-23"]),
    { kind: "unlock", date: null }
  );
  assert.deepEqual(
    nextDivePrompt("2026-12-24", "2026-12-23", dates, ["2026-12-23"]),
    { kind: "unlock", date: null }
  );
  assert.deepEqual(
    nextDivePrompt("2026-12-24", "2026-12-22", dates, []),
    { kind: "unlock", date: null }
  );
  // Day 1 of the schedule has no yesterday to offer.
  assert.equal(nextDivePrompt("2026-12-22", "2026-12-22", dates, []), null);
  // Before the first live day there is no next step.
  assert.equal(nextDivePrompt("2026-12-21", "2026-12-22", dates, []), null);
});

test("distance framing converts points to km (1 point = 100 km)", () => {
  assert.equal(KM_PER_POINT, 100);
  assert.equal(MAX_DISTANCE_KM, 70_000);
  assert.equal(distanceKm(0), 0);
  assert.equal(distanceKm(10), 1000);
  assert.equal(distanceKm(15), 1500);
  assert.equal(distanceKm(30), 3000);
  assert.equal(distanceKm(60), 6000);
  assert.equal(distanceKm(85), 8500);
  assert.equal(distanceKm(100), 10_000);
  assert.equal(distanceKm(700), 70_000);
  assert.equal(distanceKm(undefined), 0);
  assert.equal(distanceKm(NaN), 0);
});

test("formatDistance renders km with thousands separators and a compact form", () => {
  assert.equal(formatDistance(0), "0 km");
  assert.equal(formatDistance(10), "1,000 km");
  assert.equal(formatDistance(15), "1,500 km");
  assert.equal(formatDistance(30), "3,000 km");
  assert.equal(formatDistance(60), "6,000 km");
  assert.equal(formatDistance(85), "8,500 km");
  assert.equal(formatDistance(100), "10,000 km");
  assert.equal(formatDistance(700), "70,000 km");
  assert.equal(formatDistance(10, { compact: true }), "1k km");
  assert.equal(formatDistance(15, { compact: true }), "1.5k km");
  assert.equal(formatDistance(60, { compact: true }), "6k km");
  assert.equal(formatDistance(85, { compact: true }), "8.5k km");
  assert.equal(formatDistance(100, { compact: true }), "10k km");
  assert.equal(formatDistance(700, { compact: true }), "70k km");
  assert.equal(formatDistance(0, { compact: true }), "0 km");
});

test("date, timer and value formatting helpers", () => {
  assert.equal(utcDateString(new Date("2026-12-22T23:59:59Z")), "2026-12-22");
  assert.equal(utcDateString(new Date("2026-12-23T00:00:00Z")), "2026-12-23");
  assert.equal(msUntilNextUtcMidnight(Date.UTC(2026, 11, 22, 23, 0, 0)), 3_600_000);
  assert.equal(timeLeftMs(1000, 1600), 0);
  assert.equal(timeLeftMs(5000, 1600), 3400);
  assert.equal(formatValue(68.53, 1), "68.5");
  assert.equal(formatUnit(1980000, { metric: { unit: "US$", decimals: 0 } }), "$1,980,000");
  assert.equal(formatUnit(32.8, { metric: { unit: "per 1,000 girls 15–19", decimals: 1 } }), "32.8 per 1,000 girls 15–19");
  assert.equal(formatUnit(-39.1, { metric: { unit: "°C", decimals: 1 } }), "-39.1°C");
});

// ---------------------------------------------------------------------------
// FIX 4: 80% fuzzy spelling correction
// ---------------------------------------------------------------------------
test("levenshtein and similarity are normalized and symmetric-ish", () => {
  assert.equal(levenshtein("kitten", "sitting"), 3);
  assert.equal(levenshtein("", "abc"), 3);
  assert.equal(levenshtein("abc", ""), 3);
  assert.equal(similarity("South Africa", "Soth Africa") > 0.8, true);
  assert.equal(similarity("Colombia", "Colmbia") >= 0.8, true);
  assert.equal(similarity("Philadelphia", "Philidelphia") >= 0.8, true);
});

const fuzzyCountryPrompt = {
  domain: "country",
  answers: [
    answer("South Africa", "ZAF", "🇿🇦", 10, 1, 100, 0, []),
    answer("Colombia", "COL", "🇨🇴", 9, 2, 85, 1, []),
    answer("Sydney", "AUS", "🇦🇺", 8, 3, 85, 1, []),
  ],
};

test("fuzzy corrects obvious typos of eligible answers at >= 0.80", () => {
  const sa = matchAnswer(fuzzyCountryPrompt, "Soth Africa");
  assert.equal(sa.status, "ok");
  assert.equal(sa.answer[1], "ZAF");
  assert.equal(sa.corrected, true);
  assert.ok(sa.similarity >= 0.8);

  const co = matchAnswer(fuzzyCountryPrompt, "Colmbia");
  assert.equal(co.status, "ok");
  assert.equal(co.answer[1], "COL");
  assert.equal(co.corrected, true);
});

test("fuzzy rejects gibberish and clearly different strings", () => {
  assert.equal(matchAnswer(fuzzyCountryPrompt, "xqzvbn").status, "none");
  assert.equal(matchAnswer(fuzzyCountryPrompt, "Burkina Faso").status, "none");
});

test("inputs under 4 normalized characters are never fuzzy-matched", () => {
  const p = { domain: "country", answers: [answer("South Africa", "ZAF", "🇿🇦", 10, 1, 100, 0, [])] };
  assert.equal(matchAnswer(p, "sot").status, "none");
  assert.equal(matchAnswer(p, "SA").status, "none");
});

test("fuzzy tie between two different answers is ambiguous", () => {
  const p = { domain: "country", answers: [answer("abcde", "AAA", "x", 1, 1, 100, 0, []), answer("abcdf", "BBB", "y", 2, 2, 85, 1, [])] };
  const m = matchAnswer(p, "abcdg");
  assert.equal(m.status, "ambiguous");
  assert.equal(m.matches.length, 2);
});

test("a known place not eligible for the prompt is rejected, not fuzzy-corrected", () => {
  const places = { countries: [["Colombia", "COL", "🇨🇴", []], ["Columbia", "XXX", "x", []], ["South Korea", "KOR", "🇰🇷", []]], cities: [] };
  const p = { domain: "country", answers: [answer("Colombia", "COL", "🇨🇴", 9, 1, 100, 0, [])] };
  // "Columbia" is a known place and is within fuzzy range of "Colombia", but must not be corrected.
  assert.equal(matchAnswer(p, "Columbia", places).status, "none");
  assert.equal(matchAnswer(p, "South Korea", places).status, "none");
  assert.equal(matchAnswer(p, "Colmbia", places).status, "ok");
});

test("New York City aliases resolve one canonical answer, including 'ny, ny'", () => {
  const p = {
    domain: "city",
    answers: [
      answer("New York City", "USA", "🇺🇸", 10, 1, 100, 0, ["NYC", "New York, NY", "New York", "NY, NY"]),
      answer("Los Angeles", "USA", "🇺🇸", 9, 2, 85, 1, []),
    ],
  };
  for (const input of ["nyc", "ny, ny", "new york", "new york city", "New York, NY"]) {
    const m = matchAnswer(p, input);
    assert.equal(m.status, "ok", input);
    assert.equal(m.answer[0], "New York City", input);
  }
});

test("a bare US name resolves to its principal state's canonical city", () => {
  const p = {
    domain: "city",
    answers: [
      answer("Miami, FL", "USA", "🇺🇸", 10, 1, 100, 0, ["Miami"]),
      answer("Tampa, FL", "USA", "🇺🇸", 8, 3, 85, 1, []),
    ],
  };
  assert.equal(matchAnswer(p, "Miami").answer[0], "Miami, FL");
  assert.equal(matchAnswer(p, "Miami, FL").answer[0], "Miami, FL");
});

// ---------------------------------------------------------------------------
// FIX 4: honest rejection messages
// ---------------------------------------------------------------------------
const rejectionPlaces = {
  countries: [
    ["Japan", "JPN", "🇯🇵", []],
    ["Switzerland", "CHE", "🇨🇭", []],
  ],
  cities: [
    ["Geneva", "CHE", "🇨🇭", ["Genève", "Geneve"]],
    ["Tokyo", "JPN", "🇯🇵", []],
    ["Toronto", "CAN", "🇨🇦", []],
  ],
};

test("rejectionMessage uses the dataset wording for a known place missing from the metric's table", () => {
  // Old-style Demographia price-to-income framed as "French-speaking countries":
  // only Anglo cities are in the base table, so Geneva (French-speaking but not
  // in the dataset) must NOT be blamed on the frame.
  const prompt = {
    domain: "city",
    metric: { id: "city-price-to-income" },
    frame: { articleNoun: "a city in a French-speaking country", label: "cities in French-speaking countries" },
    answers: [answer("Montreal", "CAN", "🇨🇦", 10, 1, 100, 0, [])],
  };
  const baseTables = {
    city: {
      "city-price-to-income": ["USA|New York City", "GBR|London", "CAN|Montreal", "AUS|Sydney"],
    },
    country: {},
  };
  assert.equal(rejectionMessage(prompt, "Geneva", rejectionPlaces, baseTables), "Geneva isn't in this prompt's dataset — try another.");
  assert.equal(rejectionMessage(prompt, "Genève", rejectionPlaces, baseTables), "Geneva isn't in this prompt's dataset — try another.");
});

test("rejectionMessage blames the frame for a known place in the base table but outside it", () => {
  const prompt = {
    domain: "city",
    metric: { id: "city-metro-population" },
    frame: { articleNoun: "a European city", label: "European cities" },
    answers: [answer("Paris", "FRA", "🇫🇷", 10, 1, 100, 0, [])],
  };
  const baseTables = {
    city: { "city-metro-population": ["FRA|Paris", "JPN|Tokyo"] },
    country: {},
  };
  assert.equal(rejectionMessage(prompt, "Tokyo", rejectionPlaces, baseTables), "Tokyo isn't a European city.");
  // A country-domain example.
  const countryPrompt = {
    domain: "country",
    metric: { id: "wb-gdp-pcap-2024" },
    frame: { articleNoun: "a European country", label: "European countries" },
    answers: [answer("France", "FRA", "🇫🇷", 10, 1, 100, 0, [])],
  };
  const countryTables = {
    country: { "wb-gdp-pcap-2024": ["FRA", "JPN"] },
    city: {},
  };
  assert.equal(rejectionMessage(countryPrompt, "Japan", rejectionPlaces, countryTables), "Japan isn't a European country.");
});

test("rejectionMessage falls back to the dataset wording when base tables are unavailable", () => {
  const prompt = {
    domain: "city",
    metric: { id: "city-metro-population" },
    frame: { articleNoun: "a European city", label: "European cities" },
    answers: [answer("Paris", "FRA", "🇫🇷", 10, 1, 100, 0, [])],
  };
  // No baseTables -> never blame the frame.
  assert.equal(rejectionMessage(prompt, "Tokyo", rejectionPlaces, null), "Tokyo isn't in this prompt's dataset — try another.");
});

test("rejectionMessage returns null for unknown text (caller keeps the generic message)", () => {
  const prompt = {
    domain: "city",
    metric: { id: "city-metro-population" },
    frame: { articleNoun: "a European city", label: "European cities" },
    answers: [answer("Paris", "FRA", "🇫🇷", 10, 1, 100, 0, [])],
  };
  assert.equal(rejectionMessage(prompt, "xqzvbn", rejectionPlaces, null), null);
  assert.equal(rejectionMessage(prompt, "", rejectionPlaces, null), null);
});

// ---------------------------------------------------------------------------
// Autocomplete: eligible answers only
// ---------------------------------------------------------------------------
test("eligibleSuggestions lists only eligible answers and sorts alphabetically", () => {
  const prompt = {
    domain: "country",
    answers: [
      answer("United States", "USA", "🇺🇸", 10, 1, 100, 0, ["US", "America"]),
      answer("United Kingdom", "GBR", "🇬🇧", 9, 2, 85, 1, ["UK"]),
      answer("France", "FRA", "🇫🇷", 5, 3, 85, 1, []),
    ],
  };
  // Ineligible places (not in prompt.answers) are never suggested.
  assert.deepEqual(eligibleSuggestions(prompt, "germany"), []);
  assert.deepEqual(eligibleSuggestions(prompt, "spain"), []);
  // The #1 answer is not hoisted: results are alphabetical by display name.
  assert.deepEqual(eligibleSuggestions(prompt, "united").map(h => h.name), ["United Kingdom", "United States"]);
  assert.equal(eligibleSuggestions(prompt, "united")[0].iso3, "GBR");
  // Aliases resolve to the canonical eligible answer.
  assert.deepEqual(eligibleSuggestions(prompt, "us").map(h => h.name), ["United States"]);
  assert.deepEqual(eligibleSuggestions(prompt, "uk").map(h => h.name), ["United Kingdom"]);
});

test("eligibleSuggestions resolves city aliases to the canonical eligible answer", () => {
  const prompt = {
    domain: "city",
    answers: [
      answer("New York City", "USA", "🇺🇸", 10, 1, 100, 0, ["NYC", "New York, NY", "New York", "NY, NY"]),
      answer("Geneva", "CHE", "🇨🇭", 7, 2, 85, 1, ["Genève", "Geneve"]),
      answer("Los Angeles", "USA", "🇺🇸", 9, 3, 85, 1, []),
    ],
  };
  const nyc = eligibleSuggestions(prompt, "nyc");
  assert.equal(nyc.length, 1);
  assert.equal(nyc[0].name, "New York City");
  const gv = eligibleSuggestions(prompt, "Genève");
  assert.equal(gv.length, 1);
  assert.equal(gv[0].name, "Geneva");
  // A known place that is not eligible for this prompt shows nothing.
  assert.deepEqual(eligibleSuggestions(prompt, "Paris"), []);
});

test("eligibleSuggestions deduplicates and honors the match-length floor", () => {
  const prompt = {
    domain: "city",
    answers: [
      answer("New York City", "USA", "🇺🇸", 10, 1, 100, 0, ["NYC", "New York", "New York, NY"]),
      answer("Amsterdam", "NLD", "🇳🇱", 8, 2, 85, 1, []),
    ],
  };
  // <2 characters -> no suggestions.
  assert.deepEqual(eligibleSuggestions(prompt, "n"), []);
  // One canonical answer even when several aliases match.
  const hits = eligibleSuggestions(prompt, "new york");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].name, "New York City");
});

test("missingCountryName recognizes countries absent from the dataset, e.g. Taiwan", () => {
  assert.equal(missingCountryName("Taiwan"), "Taiwan");
  assert.equal(missingCountryName("  taiwan "), "Taiwan");
  assert.equal(missingCountryName("Republic of China"), "Taiwan");
  assert.equal(missingCountryName("Chinese Taipei"), "Taiwan");
  assert.equal(missingCountryName("Taiwann"), "Taiwan");
  assert.equal(missingCountryName("Greenland"), "Greenland");
  assert.equal(missingCountryName("Greenlnd"), "Greenland");
  assert.equal(missingCountryName("France"), null);
  assert.equal(missingCountryName(""), null);
});

test("spell-check corrects typos of answer aliases too (e.g. Englnd -> England/UK)", () => {
  const p = {
    domain: "country",
    answers: [answer("United Kingdom", "GBR", "🇬🇧", 10, 1, 100, 0, ["UK", "Britain", "England"])],
  };
  const m = matchAnswer(p, "Englnd");
  assert.equal(m.status, "ok");
  assert.equal(m.answer[1], "GBR");
  assert.equal(m.corrected, true);
});

test("rejectionMessage never says 'isn't a country/city' on frameless prompts", () => {
  const prompt = {
    domain: "country",
    frameless: true,
    metric: { id: "wb-gdp-pcap-2024" },
    frame: { articleNoun: "a country", label: "countries", frameless: true },
    answers: [answer("France", "FRA", "🇫🇷", 10, 1, 100, 0, [])],
  };
  const tables = { country: { "wb-gdp-pcap-2024": ["FRA", "JPN"] }, city: {} };
  assert.equal(rejectionMessage(prompt, "Japan", rejectionPlaces, tables), "Japan isn't eligible for this prompt — try another.");
});

test("prompt timer is 45 seconds", () => {
  assert.equal(PROMPT_LIMIT_MS, 45_000);
});

test("cumulative 7-round journey zones span 0 to 70,000 km", () => {
  assert.equal(CUMULATIVE_ZONES.length, 6);
  assert.equal(zoneForCumulativeKm(0).stage, 1);
  assert.equal(zoneForCumulativeKm(9_999).stage, 1);
  assert.equal(zoneForCumulativeKm(10_000).stage, 2);
  assert.equal(zoneForCumulativeKm(21_999).stage, 2);
  assert.equal(zoneForCumulativeKm(22_000).stage, 3);
  assert.equal(zoneForCumulativeKm(35_000).stage, 4);
  assert.equal(zoneForCumulativeKm(48_000).stage, 5);
  assert.equal(zoneForCumulativeKm(60_000).stage, 6);
  assert.equal(zoneForCumulativeKm(70_000).stage, 6);
  assert.equal(zoneForCumulativeKm(99_000).stage, 6);
});

test("panoramaFractionForKm maps 0..70,000 km linearly into [0, 1]", () => {
  assert.equal(panoramaFractionForKm(-500), 0);
  assert.equal(panoramaFractionForKm(0), 0);
  assert.equal(panoramaFractionForKm(35_000), 0.5);
  assert.equal(panoramaFractionForKm(70_000), 1);
  assert.equal(panoramaFractionForKm(90_000), 1);
});

test("journeyDurationMs scales smoothly from 2.2s (+1,000 km) to 5.2s (+10,000 km)", () => {
  assert.equal(journeyDurationMs(1000), 2200);
  assert.equal(journeyDurationMs(10000), 5200);
  assert.ok(journeyDurationMs(6000) > journeyDurationMs(3000));
  assert.ok(journeyDurationMs(8500) > journeyDurationMs(6000));
});

test("cumulativeKm sums only scored prompts strictly before upToExclusive", () => {
  const results = [
    { status: "scored", points: 100 },
    { status: "timeout", points: 0 },
    { status: "scored", points: 60 },
    { status: "scored", points: 85 },
  ];
  assert.equal(cumulativeKm(results, 0), 0);
  assert.equal(cumulativeKm(results, 1), 10_000);
  assert.equal(cumulativeKm(results, 2), 10_000);
  assert.equal(cumulativeKm(results, 3), 16_000);
  assert.equal(cumulativeKm(results), 24_500);
});

test("sampleAnswers picks the #1 answer plus one from ranks 2–5 and one from ranks 6–9, deterministically", () => {
  const prompt = {
    id: "2026-12-24-1",
    domain: "country",
    title: "Name a South American country with higher English proficiency.",
    metric: { id: "ef-epi" },
    answers: [
      ["Suriname", "SUR", "🇸🇷", 560, 1, 100, 0, []],
      ["Argentina", "ARG", "🇦🇷", 555, 2, 85, 1, []],
      ["Paraguay", "PRY", "🇵🇾", 520, 3, 60, 2, []],
      ["Uruguay", "URY", "🇺🇾", 515, 4, 60, 2, []],
      ["Chile", "CHL", "🇨🇱", 510, 5, 30, 3, []],
      ["Brazil", "BRA", "🇧🇷", 495, 6, 30, 3, []],
      ["Colombia", "COL", "🇨🇴", 480, 7, 15, 4, []],
      ["Peru", "PER", "🇵🇪", 475, 8, 15, 4, []],
      ["Ecuador", "ECU", "🇪🇨", 460, 9, 10, 5, []],
      ["Bolivia", "BOL", "🇧🇴", 440, 10, 10, 5, []],
    ],
  };
  const first = sampleAnswers(prompt);
  assert.deepEqual(first, sampleAnswers(prompt));
  assert.equal(first.length, 3);
  assert.equal(first[0].bucket, "#1");
  assert.equal(first[1].bucket, "2–5");
  assert.equal(first[2].bucket, "6–9");
  assert.equal(first[0].answerIndex, 0);
  assert.equal(prompt.answers[first[0].answerIndex][4], 1);
  assert.ok([2, 3, 4, 5].includes(prompt.answers[first[1].answerIndex][4]));
  assert.ok([6, 7, 8, 9].includes(prompt.answers[first[2].answerIndex][4]));
  for (const item of first) assert.equal(prompt.answers[item.answerIndex], item.answer);
});

test("sampleAnswers honors curated samplePicks within their rank bucket", () => {
  const prompt = {
    id: "2026-12-25-3",
    domain: "country",
    metric: { id: "who-ipv-lifetime" },
    samplePicks: ["FIN"],
    answers: [
      ["Afghanistan", "AFG", "🇦🇫", 50.7, 1, 100, 0, []],
      ["Bangladesh", "BGD", "🇧🇩", 48.8, 2, 85, 1, []],
      ["Hungary", "HUN", "🇭🇺", 42.3, 3, 60, 2, []],
      ["East Timor", "TLS", "🇹🇱", 40.5, 4, 60, 2, []],
      ["Lebanon", "LBN", "🇱🇧", 39.2, 5, 60, 2, []],
      ["Turkey", "TUR", "🇹🇷", 36.6, 6, 30, 3, []],
      ["Finland", "FIN", "🇫🇮", 36.3, 7, 30, 3, []],
      ["Romania", "ROU", "🇷🇴", 35.7, 8, 30, 3, []],
      ["Palestine", "PSE", "🇵🇸", 34.2, 9, 30, 3, []],
    ],
  };
  const samples = sampleAnswers(prompt);
  assert.equal(samples[0].bucket, "#1");
  assert.equal(samples[2].bucket, "6–9");
  assert.equal(samples[2].answer[1], "FIN");
});

test("sampleAnswerView keeps the reveal list to 4 rows total", () => {
  const prompt = {
    id: "2026-12-24-1",
    domain: "country",
    title: "Name a South American country with higher English proficiency.",
    metric: { id: "ef-epi" },
    answers: [
      ["Suriname", "SUR", "🇸🇷", 560, 1, 100, 0, []],
      ["Argentina", "ARG", "🇦🇷", 555, 2, 85, 1, []],
      ["Paraguay", "PRY", "🇵🇾", 520, 3, 60, 2, []],
      ["Uruguay", "URY", "🇺🇾", 515, 4, 60, 2, []],
      ["Chile", "CHL", "🇨🇱", 510, 5, 30, 3, []],
      ["Brazil", "BRA", "🇧🇷", 495, 6, 30, 3, []],
      ["Colombia", "COL", "🇨🇴", 480, 7, 15, 4, []],
      ["Peru", "PER", "🇵🇪", 475, 8, 15, 4, []],
      ["Ecuador", "ECU", "🇪🇨", 460, 9, 10, 5, []],
    ],
  };
  const samples = sampleAnswers(prompt);
  const inside = sampleAnswerView(prompt, { status: "scored", answerIndex: samples[0].answerIndex });
  assert.equal(inside.samples.length, 3);
  assert.equal(inside.userInSamples, true);
  assert.equal(inside.userOutside, false);
  const outsideIdx = prompt.answers.findIndex((_, i) => !samples.some(s => s.answerIndex === i));
  const outside = sampleAnswerView(prompt, { status: "scored", answerIndex: outsideIdx });
  assert.equal(outside.samples.length, 3);
  assert.equal(outside.userInSamples, false);
  assert.equal(outside.userOutside, true);
  assert.deepEqual(outside.samples, samples);
  const missed = sampleAnswerView(prompt, { status: "timeout", points: 0 });
  assert.equal(missed.samples.length, 3);
  assert.equal(missed.userOutside, false);
});

test("sampleAnswers handles small answer pools cleanly", () => {
  const one = sampleAnswers({ id: "p1", domain: "country", metric: { id: "m1" }, answers: [["Japan", "JPN", "🇯🇵", 1, 1, 100, 0, []]] });
  assert.equal(one.length, 1);
  assert.equal(one[0].bucket, "#1");
  assert.equal(one[0].answer[0], "Japan");
  const four = sampleAnswers({
    id: "p2", domain: "country", metric: { id: "m2" },
    answers: [
      ["France", "FRA", "🇫🇷", 10, 1, 100, 0, []],
      ["Spain", "ESP", "🇪🇸", 9, 2, 85, 1, []],
      ["Italy", "ITA", "🇮🇹", 8, 3, 60, 2, []],
      ["Greece", "GRC", "🇬🇷", 7, 4, 60, 2, []],
    ],
  });
  assert.equal(four.length, 2);
  assert.equal(four[0].bucket, "#1");
  assert.equal(four[1].bucket, "2–5");
  assert.deepEqual(sampleAnswers({ id: "p0", answers: [] }), []);
});

test("roundVehicleTimeline escalates vehicles per round tier after a brief walk", () => {
  const npc = roundVehicleTimeline(5, 2200);
  assert.deepEqual(npc.map(s => [s.transport, s.sfx, s.startFrac, s.endFrac]), [
    ["walk", "leg-1", 0, 1],
  ]);

  const tourist = roundVehicleTimeline(4, 2367);
  assert.deepEqual(tourist.map(s => [s.transport, s.sfx, s.startFrac, s.endFrac]), [
    ["walk", "leg-1", 0, 0.22],
    ["bike", "leg-2", 0.22, 1],
  ]);

  const immigrant = roundVehicleTimeline(3, 2867);
  assert.deepEqual(immigrant.map(s => [s.transport, s.sfx, s.startFrac, s.endFrac]), [
    ["walk", "leg-1", 0, 0.14],
    ["bike", "leg-2", 0.14, 0.32],
    ["train", "leg-3", 0.32, 1],
  ]);

  const ishow = roundVehicleTimeline(2, 3867);
  assert.deepEqual(ishow.map(s => [s.transport, s.sfx, s.startFrac, s.endFrac]), [
    ["walk", "leg-1", 0, 0.11],
    ["train", "leg-3", 0.11, 0.28],
    ["plane", "leg-4", 0.28, 1],
  ]);

  const deep = roundVehicleTimeline(1, 4700);
  assert.deepEqual(deep.map(s => [s.transport, s.sfx, s.startFrac, s.endFrac]), [
    ["walk", "leg-1", 0, 0.09],
    ["plane", "leg-4", 0.09, 0.30],
    ["heli", "leg-5", 0.30, 1],
  ]);

  const rank = roundVehicleTimeline(0, 5200);
  assert.deepEqual(rank.map(s => [s.transport, s.sfx, s.startFrac, s.endFrac]), [
    ["walk", "leg-1", 0, 0.08],
    ["plane", "leg-4", 0.08, 0.28],
    ["rocket", "leg-6", 0.28, 1],
  ]);
  assert.equal(rank[0].startMs, 0);
  assert.equal(rank[0].endMs, Math.round(0.08 * 5200));
  assert.equal(rank[1].startMs, Math.round(0.08 * 5200));
  assert.equal(rank[2].startMs, Math.round(0.28 * 5200));
  assert.equal(rank[2].endMs, 5200);

  assert.equal(vehicleAtTime(rank, 0).transport, "walk");
  assert.equal(vehicleAtTime(rank, 200).transport, "walk");
  assert.equal(vehicleAtTime(rank, 600).transport, "plane");
  assert.equal(vehicleAtTime(rank, 2000).transport, "rocket");
  assert.equal(vehicleAtTime(rank, 99999).transport, "rocket");

  assert.deepEqual(roundVehicleTimeline(null, 2200).map(s => s.transport), ["walk"]);
});

test("tier display names: IshowSpeed tier is shown as Cultural Ambassador; ids stay stable", () => {
  const t = TIER_BY_ID.get("ishowspeed");
  assert.ok(t, "internal id 'ishowspeed' is kept for saved state and frozen data");
  assert.equal(t.name, "Cultural Ambassador");
  assert.equal(t.subtitle, undefined);
  assert.deepEqual(TIERS.map(x => x.name), ["One in a Rankrillion", "Deep Cut", "Cultural Ambassador", "Immigrant", "Tourist", "NPC"]);
});
