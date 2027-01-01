import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TIERS, tierForRank, tierCutoffs, normalizeText, sampleAnswers, matchAnswer, eligibleSuggestions, remapCosmeticResults } from "../src/game-core.mjs";
import { eligibleCountrySet, frameMapHtml } from "../src/frame-map.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const daysDir = path.join(root, "src", "data", "days");
const dayFiles = fs.readdirSync(daysDir).filter(f => f.endsWith(".json")).sort();
const schedule = readJson("src/data/schedule.json");
const days = dayFiles.map(f => readJson(path.join("src", "data", "days", f)));
const expectedTiers = TIERS.map(t => t.id);

test("schedule and day files agree and cover 30 consecutive UTC days", () => {
  assert.equal(schedule.startDate, "2026-12-22");
  assert.equal(schedule.days.length, 30);
  assert.equal(dayFiles.length, 30);
  const start = Date.parse(schedule.startDate + "T00:00:00Z");
  schedule.days.forEach((entry, i) => {
    assert.equal(entry.day, i + 1);
    const expectedDate = new Date(start + i * 86400000).toISOString().slice(0, 10);
    assert.equal(entry.date, expectedDate);
    assert.equal(dayFiles[i], expectedDate + ".json");
    assert.equal(days[i].date, expectedDate);
    assert.equal(days[i].day, i + 1);
    assert.deepEqual(days[i].tiers, expectedTiers);
    assert.equal(days[i].rankdCommit, schedule.rankdCommit);
  });
});

test("every day has 7 prompts: 5 country and 2 city from 2026-12-30 (frozen archive keeps 4+3), with no repeated frame or metric", () => {
  for (const day of days) {
    assert.equal(day.prompts.length, 7, day.date);
    const countryCount = day.prompts.filter(p => p.domain === "country").length;
    const cityCount = day.prompts.filter(p => p.domain === "city").length;
    const frozen = day.date <= "2026-12-29";
    assert.equal(countryCount, frozen ? 4 : 5, `${day.date} country count`);
    assert.equal(cityCount, frozen ? 3 : 2, `${day.date} city count`);
    assert.ok(cityCount <= 2 || frozen, `${day.date} has more than 2 city prompts`);
    const variantKey = p => p.variant || "standard";
    const metrics = day.prompts.map(p => p.metric.id + "|" + variantKey(p));
    const frames = day.prompts.map(p => p.frame.id + "|" + variantKey(p));
    assert.equal(new Set(metrics).size, 7, `${day.date} duplicate metric`);
    assert.equal(new Set(frames).size, 7, `${day.date} duplicate frame`);
    day.prompts.forEach((p, i) => {
      assert.equal(p.id, `${day.date}-${i + 1}`);
      assert.match(p.title, /^Name (?:a|an) /, p.title);
      assert.ok(p.title.endsWith("."), p.title);
      assert.ok((p.question || "").endsWith("."), p.question);
      assert.ok(p.topic && p.topic.length > 3);
      assert.equal(typeof p.frameless, "boolean");
      assert.equal("excludedTop" in p, false, `${p.id} should not carry excludedTop`);
      assert.equal("excludedPlaces" in p, false, `${p.id} should not carry excludedPlaces`);
      assert.doesNotMatch(p.title, /excluded/i, p.title);
      assert.equal(p.frameless, !!p.frame.frameless);
      assert.ok(p.frame.rule.length > 3);
      assert.match(p.frame.sourceUrl, /^https?:\/\//);
      assert.match(p.metric.sourceUrl, /^https?:\/\//);
      assert.ok(p.metric.stat.length > 0);
      assert.ok(p.metric.year !== undefined);
    });
  }
});

test("prompts meet the answer minimums: countries at least 18, cities at least 36", () => {
  for (const day of days) {
    for (const p of day.prompts) {
      const min = p.domain === "city" ? 36 : 18;
      assert.ok(p.eligible >= min, `${day.date} ${p.title} (${p.domain}) has only ${p.eligible} eligible answers; needs ${min}`);
      assert.equal(p.answers.length, p.eligible, `${p.id} eligible count matches answers`);
    }
  }
});

test("country answers carry current aliases, including England for the UK", () => {
  for (const day of days) {
    for (const p of day.prompts) {
      if (p.domain !== "country") continue;
      for (const a of p.answers) {
        if (a[1] !== "GBR") continue;
        assert.ok((a[7] || []).includes("England"), `${p.id} GBR answer should include England alias`);
      }
    }
  }
});

test("answers follow competition ranking, the tier ladder, and tie rules", () => {
  for (const day of days) {
    for (const p of day.prompts) {
      const a = p.answers;
      assert.ok(Array.isArray(a), `${p.id} answers array`);
      assert.equal(p.eligible, a.length, `${p.id} eligible`);
      assert.ok(a.length >= 18 && a.length <= 1500, `${p.id} eligible size ${a.length}`);
      const dir = p.metric.direction === "low" ? -1 : 1;
      const isMostAverage = p.variant === "most-average";
      const mean = isMostAverage ? a.reduce((sum, x) => sum + Number(x[3]), 0) / a.length : 0;
      const dist = x => Math.abs(Number(x[3]) - mean);
      const values = new Set();
      for (let i = 0; i < a.length; i++) {
        const [name, iso3, emoji, value, rank, points, tierIdx, aliases] = a[i];
        assert.equal(typeof name, "string");
        assert.ok(name.length > 0);
        assert.match(iso3, /^[A-Z]{3}$/, `${p.id} ${name} iso3`);
        assert.equal(typeof emoji, "string");
        assert.ok(Number.isFinite(value), `${p.id} ${name} value`);
        assert.ok(Array.isArray(aliases));
        values.add(value);
        if (i > 0) {
          const prev = a[i - 1];
          if (isMostAverage) assert.ok(dist(a[i]) + 1e-9 >= dist(prev), `${p.id} distance sort order at ${i}`);
          else assert.ok((value - prev[3]) * dir <= 0, `${p.id} sort order at ${i}`);
        }
        const tied = i > 0 && (isMostAverage ? Math.abs(dist(a[i]) - dist(a[i - 1])) < 1e-9 : value === a[i - 1][3]);
        const expectedRank = tied ? a[i - 1][4] : i + 1;
        assert.equal(rank, expectedRank, `${p.id} ${name} rank`);
        const expectedTierName = expectedTiers[tierIdx];
        assert.ok(expectedTierName, `${p.id} tier idx ${tierIdx}`);
      }
      assert.ok(values.size >= Math.min(5, a.length), `${p.id} too few distinct values (${values.size})`);
      const top = a.filter(x => x[4] === 1);
      const uniqueTop = top.length === 1;
      const cuts = tierCutoffs(a.length);
      assert.ok(top.length <= 3, `${p.id} top tie too wide`);
      for (const x of a) {
        const expected = tierForRank(x[4], uniqueTop, a.length);
        assert.equal(x[5], expected.points, `${p.id} ${x[0]} points`);
        assert.equal(day.tiers[x[6]], expected.id, `${p.id} ${x[0]} tier`);
      }
      // Each answer must be uniquely addressable by normalized display name + iso3.
      const keys = new Set(a.map(x => normalizeText(x[0]) + "|" + x[1]));
      assert.equal(keys.size, a.length, `${p.id} duplicate answers`);
      // Tied #1 means no 100-point answer; unique #1 means exactly one.
      if (uniqueTop) {
        assert.equal(top.length, 1);
        assert.equal(top[0][6], 0);
        assert.equal(top[0][5], 100);
      } else {
        assert.ok(top.every(x => x[6] === 1 && x[5] === 85), `${p.id} tied top should be Deep Cut`);
        assert.ok(a.filter(x => x[4] <= cuts.deep).every(x => x[6] === 1 && x[5] === 85), `${p.id} tied-top Deep Cut cutoff`);
      }
    }
  }
});

test("schedule respects pair, metric, and frame cooldowns", () => {
  const metricDays = new Map();
  const frameDays = new Map();
  const pairs = new Set();
  for (const day of days) {
    for (const p of day.prompts) {
      const variant = p.variant || "standard";
      const pair = `${p.domain}|${p.metric.id}|${p.frame.id}|${variant}`;
      assert.equal(pairs.has(pair), false, `repeated pair ${pair}`);
      pairs.add(pair);
      const mk = p.domain + "|" + p.metric.id;
      const fk = p.domain + "|" + p.frame.id;
      if (metricDays.has(mk)) {
        const prev = metricDays.get(mk);
        assert.ok(prev === day.day || day.day - prev >= 4, `metric ${mk} reused too soon (day ${prev} -> ${day.day})`);
      }
      if (frameDays.has(fk)) {
        const prev = frameDays.get(fk);
        assert.ok(prev === day.day || day.day - prev >= 3, `frame ${fk} reused too soon (day ${prev} -> ${day.day})`);
      }
      metricDays.set(mk, day.day);
      frameDays.set(fk, day.day);
    }
  }
});

test("prompts use Name-a wording, can be frameless, and include broad outside frames", () => {
  const all = days.flatMap(day => day.prompts);
  const frameless = all.filter(p => p.frameless);
  const outside = all.filter(p => /^(?:in-)?outside-/.test(p.frame.id));
  assert.ok(frameless.length >= 8, `expected recurring frameless prompts, got ${frameless.length}`);
  assert.ok(outside.length >= 6, `expected broad outside frame prompts, got ${outside.length}`);
  assert.ok(outside.some(p => p.frame.id === "outside-europe" || p.frame.id === "in-outside-europe"));
  assert.ok(outside.some(p => p.frame.id === "outside-asia" || p.frame.id === "in-outside-asia"));
  assert.ok(frameless.some(p => p.domain === "country" && p.title.startsWith("Name a country with ")));
  assert.ok(frameless.some(p => p.domain === "city" && p.title.startsWith("Name a city with ")));
  for (const p of frameless) {
    assert.equal(p.frame.frameless, true);
    assert.equal(/^Name (?:a|an) (country|city) (?:with|where|that|and has)/.test(p.title), true, p.title);
  }
  for (const p of all) {
    assert.doesNotMatch(p.title, /\(top \d+ excluded\)/i, p.title);
    assert.doesNotMatch(p.title, /\bwithout\b.*\bwith\b/, `awkward title: ${p.title}`);
    assert.doesNotMatch(p.title, /\bthat (?:has|drives|have)\b.*\bwith\b/, `awkward title: ${p.title}`);
  }
});

test("no two prompts on the same metric share the same top 3 answers", () => {
  const byMetric = new Map();
  for (const day of days) {
    for (const p of day.prompts) {
      const key = `${p.domain}|${p.metric.id}`;
      if (!byMetric.has(key)) byMetric.set(key, []);
      byMetric.get(key).push({ date: day.date, p });
    }
  }
  for (const [key, list] of byMetric) {
    if (list.length < 2) continue;
    const seen = new Map();
    for (const { date, p } of list) {
      if (p.frameless) continue; // the frameless base prompt is the reference ranking
      const sig = p.answers.slice(0, 3).map(a => `${a[1]}|${normalizeText(a[0])}`).join(",");
      assert.equal(seen.has(sig), false, `${key}: ${seen.get(sig)} and ${date} share the same top 3`);
      seen.set(sig, date);
    }
  }
});

test("natural frames disinclude the metric's base #1 answer", () => {
  const all = days.flatMap(day => day.prompts);
  const onePerson = all.filter(p => p.metric.id === "one-person-households");
  assert.ok(onePerson.length >= 1, "one-person-households should appear in the schedule");
  for (const p of onePerson) {
    assert.ok(!p.answers.some(a => a[1] === "NOR"), "Norway is the worldwide #1 and must not be eligible");
  }
  const femaleHomicide = all.filter(p => p.metric.id === "unodc-homicide-female");
  assert.ok(femaleHomicide.length >= 1, "unodc-homicide-female should appear in the schedule");
  for (const p of femaleHomicide) {
    assert.ok(!p.answers.some(a => a[1] === "ZAF"), "South Africa is the worldwide #1 and is outside the Northern Hemisphere frame");
  }
});

test("size tooltips, featured McDonald's prompts, and size frames are in the schedule", () => {
  const all = days.flatMap(day => day.prompts);
  const mcd = all.filter(p => p.metric.id === "mcdonalds-restaurants-2024");
  assert.ok(mcd.length >= 1, "McDonald's restaurant count prompt should be in rotation");
  for (const p of mcd) {
    assert.match(p.title, /^Name a .* (?:with|that has|and has) (?:fewer|the fewest) McDonald's restaurants while still having at least one\.$/);
    assert.equal(p.metric.direction, "low");
    assert.equal(p.answers.some(a => a[3] === 0), false, "McDonald's prompt must only include countries with at least one");
  }
  for (const frameId of ["big-countries", "mid-size-or-smaller"]) {
    assert.ok(mcd.some(p => p.frame.id === frameId), `featured McDonald's prompt missing frame ${frameId}`);
  }
  // medium-large is one of the featured McDonald's pairs in content/featured.json,
  // but another McDonald's frame's top-3 can block it from the 30-day schedule.
  assert.ok(readJson("content/featured.json").pairs.some(p => p.frame === "medium-large"));
  const sized = all.filter(p => p.frame.tooltip && p.frame.term);
  assert.ok(sized.length >= 10, `expected size-tooltip prompts, got ${sized.length}`);
  for (const p of sized) {
    assert.ok(p.title.toLowerCase().includes(p.frame.term.toLowerCase()), `${p.title} should include tooltip term ${p.frame.term}`);
    assert.match(p.frame.tooltip, /World Bank, 2024/);
  }
  // Frozen archive days may retain old wording; future days use the current
  // population ladder: medium >10M, mid-sized ≥20M, medium-large >30M, large >50M.
  const future = days.filter(d => d.date > "2026-12-29").flatMap(d => d.prompts);
  // giant-countries (population > 100M) has fewer than 18 members, so it is
  // intentionally unschedulable under the 18-answer minimum.
  for (const frameId of ["small-countries", "medium-countries", "mid-size-countries", "medium-large", "big-countries"]) {
    assert.ok(future.some(p => p.frame.id === frameId), `size frame ${frameId} should appear in future days`);
  }
  assert.ok(all.some(p => p.frame.id === "mid-size-or-smaller"), "mid-size-or-smaller frame should appear in the schedule");
  assert.equal(future.some(p => p.frame.id === "mid-size-or-larger"), false, "future days must not use the retired mid-size-or-larger frame");
  assert.equal(future.some(p => /mid-size or larger/i.test(p.title)), false, "future days must not say mid-size or larger");
  // Microstates were retired and repaired out of every day.
  const allDays = days.flatMap(d => d.prompts);
  assert.equal(allDays.some(p => p.frame.id === "microstates"), false, "microstates must not appear in any day");
});

test("population ladder uses medium 10–20M, mid-sized ≥20M, medium-large >30M and large >50M", () => {
  const frames = readJson("content/frames.json");
  const get = id => frames.country.find(f => f.id === id);
  const mediumFrame = get("medium-countries");
  assert.equal(mediumFrame.op, "range");
  assert.equal(mediumFrame.min, 10000000);
  assert.equal(mediumFrame.max, 20000000);
  assert.equal(get("mid-size-countries").value, 20000000);
  assert.equal(get("medium-large").value, 30000000);
  assert.equal(get("big-countries").value, 50000000);
  const future = days.filter(d => d.date > "2026-12-29").flatMap(d => d.prompts);
  const medium = future.find(p => p.frame.id === "medium-countries");
  assert.ok(medium);
  assert.match(medium.title, /^Name a medium country (?:with|where|that|and) /);
  assert.equal(medium.frame.rule, "Population between 10 and 20 million (World Bank, 2024)");
  const countries = readJson("content/countries.json").countries;
  const popByIso = new Map(countries.map(c => [c.iso3, c.population]));
  for (const a of medium.answers) {
    const pop = popByIso.get(a[1]);
    assert.ok(pop >= 10000000 && pop <= 20000000, `${a[0]} (${pop}) should be in the 10–20M medium range`);
  }
  const mediumIsos = new Set(medium.answers.map(a => a[1]));
  for (const iso of ["USA", "CHN", "IND"]) assert.equal(mediumIsos.has(iso), false, `${iso} is too large for medium`);
  for (const iso of ["NLD", "PRT", "GRC"]) assert.ok(mediumIsos.has(iso), `${iso} should be in the medium range`);
  const mid = future.find(p => p.frame.id === "mid-size-countries");
  assert.ok(mid);
  assert.match(mid.title, /^Name a mid-sized country (?:with|where|that|and) /);
  assert.equal(mid.frame.rule, "Population 20 million or more (World Bank, 2024)");
  assert.ok(mid.answers.some(a => ["POL", "CAN", "AUS"].includes(a[1])), "20M+ should include Canada/Australia/Poland");
  const midLarge = future.find(p => p.frame.id === "medium-large");
  assert.ok(midLarge);
  assert.match(midLarge.title, /^Name a medium-large country (?:with|where|that|and) /);
  assert.equal(midLarge.frame.rule, "Population over 30 million (World Bank, 2024)");
  const large = future.find(p => p.frame.id === "big-countries");
  assert.ok(large);
  assert.match(large.title, /^Name a large country (?:with|where|that|and) /);
  assert.equal(large.frame.rule, "Population over 50 million (World Bank, 2024)");
  assert.equal(large.eligible <= 31, true);
});

test("new group and climate filters are in the schedule and in their prompts", () => {
  const frames = readJson("content/frames.json");
  const clubs = readJson("content/clubs.json");
  const futureDays = days.filter(d => d.date > "2026-12-29");
  const future = futureDays.flatMap(d => d.prompts);
  const filterFrames = ["g20", "g7", "fifa-qualified", "not-fifa-qualified", "tropical", "not-tropical", "death-penalty", "not-death-penalty", "in-g20", "in-g7", "in-fifa-qualified", "in-not-fifa-qualified", "in-tropical", "in-not-tropical", "in-death-penalty", "in-not-death-penalty"];
  for (const frameId of filterFrames) {
    assert.ok(frames.country.some(f => f.id === frameId) || frames.city.some(f => f.id === frameId), `missing frame ${frameId}`);
  }
  for (const frameId of filterFrames.filter(id => id !== "g7" && id !== "in-not-tropical")) {
    assert.ok(future.some(p => p.frame.id === frameId), `filter ${frameId} should appear in future days`);
  }
  const g20Iso = new Set(clubs.g20.members);
  const fifaIso = new Set(clubs["fifa-qualified"].members);
  const deathIso = new Set(clubs["death-penalty"].members);
  const countries = readJson("content/countries.json").countries;
  const latByIso = new Map(countries.map(c => [c.iso3, c.capitalLat]));
  for (const p of future) {
    if (p.frame.id === "death-penalty") {
      assert.ok(/^Name a death penalty country (?:with|where|that|and) /.test(p.title), p.title);
      for (const a of p.answers) assert.ok(deathIso.has(a[1]), `${a[0]} should retain the death penalty`);
    }
    if (p.frame.id === "not-death-penalty") {
      assert.ok(/^Name a non-death-penalty country (?:with|where|that|and) /.test(p.title), p.title);
      for (const a of p.answers) assert.equal(deathIso.has(a[1]), false, `${a[0]} should not retain the death penalty`);
    }
    if (p.frame.id === "in-death-penalty") {
      assert.ok((/^Name a city in a death penalty country (?:with|where|that|and) /.test(p.title) || p.title.endsWith(", in a death penalty country.")), p.title);
      for (const a of p.answers) assert.ok(deathIso.has(a[1]), `${a[0]} should be in a country that retains the death penalty`);
    }
    if (p.frame.id === "in-not-death-penalty") {
      assert.ok(/^Name a city in a non-death-penalty country (?:with|where|that|and) /.test(p.title), p.title);
      for (const a of p.answers) assert.equal(deathIso.has(a[1]), false, `${a[0]} should be in a country without the death penalty`);
    }
    if (p.frame.id === "g20") {
      assert.ok(p.title.startsWith("Name a G20 country "), p.title);
      for (const a of p.answers) assert.ok(g20Iso.has(a[1]), `${a[0]} should be a G20 country`);
    }
    if (p.frame.id === "in-g20") {
      assert.ok((p.title.startsWith("Name a city in a G20 country ") || p.title.endsWith(", in a G20 country.")), p.title);
      for (const a of p.answers) assert.ok(g20Iso.has(a[1]), `${a[0]} should be in a G20 country`);
    }
    if (p.frame.id === "fifa-qualified") {
      assert.ok(/^Name a 2026 World Cup country (?:with|where|that) /.test(p.title), p.title);
      for (const a of p.answers) assert.ok(fifaIso.has(a[1]), `${a[0]} should be a 2026 World Cup qualifier`);
    }
    if (p.frame.id === "not-fifa-qualified") {
      assert.ok(/^Name a country missing from the 2026 World Cup (?:with|where|that) /.test(p.title), p.title);
      for (const a of p.answers) assert.equal(fifaIso.has(a[1]), false, `${a[0]} should not be a 2026 World Cup qualifier`);
    }
    if (p.frame.id === "in-fifa-qualified") {
      for (const a of p.answers) assert.ok(fifaIso.has(a[1]), `${a[0]} should be in a 2026 World Cup qualifier`);
    }
    if (p.frame.id === "in-not-fifa-qualified") {
      for (const a of p.answers) assert.equal(fifaIso.has(a[1]), false, `${a[0]} should not be in a 2026 World Cup qualifier`);
    }
    if (p.frame.id === "tropical" || p.frame.id === "in-tropical") {
      assert.match(p.title, /tropical country/);
      for (const a of p.answers) {
        const lat = latByIso.get(a[1]);
        assert.ok(lat >= -23.44 && lat <= 23.44, `${a[0]} (${lat}) should have a tropical capital`);
      }
    }
    if (p.frame.id === "not-tropical" || p.frame.id === "in-not-tropical") {
      assert.match(p.title, /country outside the tropics/);
      for (const a of p.answers) {
        const lat = latByIso.get(a[1]);
        assert.ok(lat > 23.44 || lat < -23.44, `${a[0]} (${lat}) should have a non-tropical capital`);
      }
    }
  }
});

test("combined South, Southeast and East Asian region frames are in rotation", () => {
  const frames = readJson("content/frames.json");
  const combined = ["west-south-asia", "south-southeast-asia", "east-southeast-asia"];
  for (const id of combined) {
    assert.ok(frames.country.some(f => f.id === id), `missing combined country frame ${id}`);
    assert.ok(frames.city.some(f => f.id === "in-" + id), `missing combined city frame in-${id}`);
  }
  const all = days.flatMap(d => d.prompts);
  const combinedUsed = all.filter(p => combined.some(id => p.frame.id === id || p.frame.id === "in-" + id));
  assert.ok(combinedUsed.length >= 3, `expected combined Asian frames in the schedule, got ${combinedUsed.length}`);
  assert.ok(combinedUsed.some(p => p.domain === "country"), "combined Asian country frame should be used");
  assert.ok(combinedUsed.some(p => p.domain === "city"), "combined Asian city frame should be used");
});

test("west and east hemisphere frames are used for countries and cities", () => {
  const frames = readJson("content/frames.json");
  for (const id of ["western-hemisphere", "eastern-hemisphere"]) assert.ok(frames.country.some(f => f.id === id), `missing ${id}`);
  for (const id of ["in-western-hemisphere", "in-eastern-hemisphere"]) assert.ok(frames.city.some(f => f.id === id), `missing ${id}`);
  const future = days.filter(d => d.date > "2026-12-25").flatMap(d => d.prompts);
  const used = new Set(future.map(p => p.frame.id));
  for (const id of ["western-hemisphere", "eastern-hemisphere"]) {
    assert.ok(used.has(id), `future schedule should use ${id}`);
  }
  assert.ok(used.has("in-western-hemisphere") || used.has("in-eastern-hemisphere"), "future schedule should use a city hemisphere frame");
  const countries = readJson("content/countries.json").countries;
  const lonByIso = new Map(countries.map(c => [c.iso3, c.capitalLon]));
  for (const p of future) {
    if (p.domain !== "country") continue;
    if (p.frame.id === "western-hemisphere") {
      for (const a of p.answers) assert.ok(lonByIso.get(a[1]) < 0, `${a[0]} should have a capital west of the prime meridian`);
    }
    if (p.frame.id === "eastern-hemisphere") {
      for (const a of p.answers) assert.ok(lonByIso.get(a[1]) > 0, `${a[0]} should have a capital east of the prime meridian`);
    }
  }
});

test("sensitive topics are unlocked and used heavily, with subregion frames in rotation", () => {
  const regions = readJson("content/regions.json");
  const regionFrames = new Set([...Object.keys(regions), ...Object.keys(regions).map(id => "in-" + id)]);
  const sensitiveByDay = days.map(day => day.prompts.filter(p => p.metric.sensitive).length);
  const sensitiveCountryByDay = days.map(day => day.prompts.filter(p => p.metric.sensitive && p.domain === "country").length);
  assert.ok(sensitiveByDay.every(n => n >= 2), `every day needs sensitive prompts: ${sensitiveByDay}`);
  assert.ok(sensitiveCountryByDay.every(n => n >= 2 && n <= 3), `country sensitive per day: ${sensitiveCountryByDay}`);
  assert.ok(sensitiveByDay.reduce((a, b) => a + b, 0) >= 60, "sensitive topics should be a large share of prompts");
  assert.ok(days.some(day => day.prompts.some(p => regionFrames.has(p.frame.id))), "subregion frames should appear");
  assert.ok(days.some(day => day.prompts.some(p => p.answers.length < 20)), "small region prompts should be allowed");
  for (const day of days) {
    for (const p of day.prompts) {
      assert.equal(typeof p.metric.sensitive, "boolean");
      if (p.eligible < 20) assert.equal(p.answers.length, p.eligible);
    }
  }
});

test("all 30 days are framed as one country + one city blend and use valid source links", () => {
  const sources = readJson("src/data/sources.json");
  const metricIds = new Set(sources.metrics.map(m => m.id));
  const frameIds = new Set(sources.frames.map(f => f.id));
  for (const day of days) {
    for (const p of day.prompts) {
      assert.ok(metricIds.has(p.metric.id), `metric ${p.metric.id} not in sources`);
      assert.ok(frameIds.has(p.frame.id), `frame ${p.frame.id} not in sources`);
      assert.notEqual(p.frame.id, "usa", "context-only usa frame must not be scheduled directly");
    }
  }
});

// ---------------------------------------------------------------------------
// FIX 4: sparse datasets / mismatched frames
// ---------------------------------------------------------------------------
function cityFrameGroupings(frameId, cityById, countryById, stack = new Set()) {
  const f = cityById.get(frameId);
  if (!f || stack.has(frameId)) return [];
  stack.add(frameId);
  if (f.type === "cityCountry") {
    const cf = countryById.get(f.countryFrame);
    return cf && !cf.contextOnly ? [f.countryFrame] : [];
  }
  if (f.type === "cityAllOf") {
    const out = [];
    for (const c of f.allOf) out.push(...cityFrameGroupings(c, cityById, countryById, stack));
    return out;
  }
  return [];
}

test("no city prompt slices a geographic/language/club frame into 1-2 countries", () => {
  const frames = readJson("content/frames.json");
  const clubs = readJson("content/clubs.json");
  const regions = readJson("content/regions.json");
  const groups = { ...clubs, ...regions };
  const countryById = new Map(frames.country.map(f => [f.id, f]));
  const cityById = new Map(frames.city.map(f => [f.id, f]));
  for (const day of days) {
    for (const p of day.prompts) {
      if (p.domain !== "city") continue;
      const groupings = cityFrameGroupings(p.frame.id, cityById, countryById);
      if (!groupings.length) continue;
      const countries = new Set(p.answers.map(a => a[1]));
      const n = countries.size;
      if (n >= 3) continue;
      let ok = false;
      for (const cfId of groupings) {
        const cf = countryById.get(cfId);
        if (cf && cf.type === "club") {
          const members = (groups[cf.club] || {}).members?.length || 0;
          if (members > 0 && members <= 10 && n * 2 >= members) ok = true;
        }
      }
      assert.ok(ok, `${p.id} frame ${p.frame.id} has only ${n} countries (${[...countries].join(", ")})`);
    }
  }
});

test("sparse regional dataset price-to-income is pinned to the honest English-speaking frame", () => {
  const all = days.flatMap(day => day.prompts);
  const pti = all.filter(p => p.metric.id === "city-price-to-income");
  assert.ok(pti.length >= 1, "city-price-to-income should appear in the schedule");
  for (const p of pti) {
    assert.equal(p.frame.id, "in-english-speaking", `price-to-income must be pinned, got ${p.frame.id}`);
    const countries = new Set(p.answers.map(a => a[1]));
    assert.ok(countries.size >= 3, `pinned prompt should be multi-country, got ${countries.size}`);
    assert.ok(p.eligible >= 18, `pinned prompt must stay valid, got ${p.eligible}`);
    assert.ok(!p.answers.some(a => a[1] === "CAN" && countries.size === 1), "must not collapse to a single country");
  }
  // No misleading sparse frame may ever be applied to price-to-income again.
  for (const p of all) {
    if (p.metric.id === "city-price-to-income") {
      assert.ok(["in-english-speaking"].includes(p.frame.id), `misleading frame ${p.frame.id} on price-to-income`);
    }
  }
});

test("most-middle prompts are removed; lowest price-to-income remains alongside highest", () => {
  const all = days.flatMap(day => day.prompts);
  assert.equal(all.some(p => p.variant === "most-average"), false, "most-middle prompts should be gone");
  assert.equal(all.some(p => /most in the middle|most average/i.test(p.title)), false, "no most-middle wording remains");
  const day = days.find(d => d.date === "2026-12-25");
  const pti = day.prompts.filter(p => p.metric.id === "city-price-to-income");
  const highest = pti.find(p => !p.variant);
  const lowest = pti.find(p => p.variant === "lowest");
  assert.ok(highest, "highest price-to-income prompt stays on 2026-12-25");
  assert.ok(lowest, "lowest price-to-income prompt is added on 2026-12-25");
  assert.match(highest.title, /least affordable homes/);
  assert.match(lowest.title, /most affordable homes/);
  assert.equal(lowest.metric.direction, "low");
  assert.equal(lowest.answers[0][3], Math.min(...lowest.answers.map(a => a[3])));
  const demDay = days.find(d => d.date === "2026-12-28");
  const dem = demDay.prompts.find(p => p.metric.id === "eiu-democracy-2024");
  assert.ok(dem, "curated democracy prompt exists on 2026-12-28");
  assert.equal(dem.variant, "lowest");
  assert.equal(dem.frame.id, "rich");
  assert.match(dem.title, /^Name a rich country with the weakest democracy\.$/);
  assert.equal(dem.metric.direction, "low");
  assert.equal(dem.answers[0][3], Math.min(...dem.answers.map(a => a[3])));
});

test("2026-12-25 partner-violence prompt uses the Eurasian frame with Finland as a sample answer", () => {
  const day = days.find(d => d.date === "2026-12-25");
  assert.ok(day, "2026-12-25 exists");
  const p = day.prompts.find(x => x.metric.id === "who-ipv-lifetime");
  assert.ok(p, "partner-violence prompt exists on 2026-12-25");
  assert.equal(p.frame.id, "eurasia");
  assert.match(p.title, /^Name a country in Europe or Asia where /);
  assert.ok(p.answers.some(a => a[1] === "FIN"), "Finland must be eligible in the Eurasian frame");
  assert.ok(p.samplePicks.includes("FIN"));
  assert.ok(sampleAnswers(p).some(s => s.answer[1] === "FIN"), "Finland must be one of the reveal sample answers");
});

test("female homicide metric is pinned to the Northern Hemisphere frame", () => {
  const all = days.flatMap(day => day.prompts);
  const fh = all.filter(p => p.metric.id === "unodc-homicide-female");
  assert.ok(fh.length >= 1, "unodc-homicide-female should appear in the schedule");
  const countries = readJson("content/countries.json");
  const latByIso = new Map(countries.countries.map(c => [c.iso3, c.capitalLat]));
  for (const p of fh) {
    assert.equal(p.frame.id, "northern-hemisphere", `female homicide must be pinned to northern-hemisphere, got ${p.frame.id}`);
    assert.ok(p.eligible >= 18 && p.eligible <= 1500, `northern-hemisphere female homicide must stay valid, got ${p.eligible}`);
    for (const a of p.answers) {
      const lat = latByIso.get(a[1]);
      assert.ok(lat !== null && lat !== undefined && Number(lat) > 0, `${a[0]} should have a capital north of the Equator, got ${lat}`);
    }
  }
});

test("city homicide merges Wikipedia worldwide with UNODC 2023 city rates; the mixed-source table is retired", () => {
  const catalog = readJson("content/catalog.json");
  const metrics = readJson("content/metrics.json");
  assert.equal(catalog.datasets["city-homicide-mixed"], undefined, "city-homicide-mixed should be retired");
  assert.equal(metrics.city.some(m => m.id === "city-homicide-mixed"), false);
  const ds = catalog.datasets["city-homicide-world"];
  assert.ok(ds, "city-homicide-world exists");
  assert.equal(ds.url, "https://en.wikipedia.org/wiki/List_of_cities_by_homicide_rate");
  assert.match(ds.src, /Wikipedia/);
  assert.match(ds.src, /UNODC/);
  assert.match(ds.caveat, /UNODC/);
  const isos = new Set(ds.rows.map(r => r[1]));
  assert.ok(ds.rows.length >= 250, `expected a broad merged worldwide table, got ${ds.rows.length}`);
  assert.ok(isos.size >= 30, `expected many countries, got ${isos.size}`);
  for (const iso of ["MEX", "USA", "BRA", "ZAF", "FRA", "NLD", "TUR", "CAN", "HKG", "AUT", "DEU", "ITA", "ESP", "POL", "CZE", "GRC"]) {
    assert.ok(isos.has(iso), `merged city homicide table should include ${iso}`);
  }
  const extra = readJson("content/city-homicide-unodc-2023.json");
  assert.ok(extra.rows.length >= 60, `expected UNODC 2023 rows, got ${extra.rows.length}`);
  const mergedByKey = new Set(ds.rows.map(r => r[1] + "|" + normalizeText(r[0])));
  for (const [name, iso3] of extra.rows) {
    assert.ok(mergedByKey.has(iso3 + "|" + normalizeText(name)), `UNODC city missing from merged table: ${name} (${iso3})`);
  }
  const cityHomicidePrompts = days.flatMap(day => day.prompts).filter(p => p.metric.id === "city-homicide-world");
  assert.ok(cityHomicidePrompts.length >= 1, "city homicide should appear in the schedule");
  for (const day of days) {
    for (const p of day.prompts) {
      assert.notEqual(p.metric.id, "city-homicide-mixed", `${day.date} still uses the mixed homicide table`);
      assert.doesNotMatch(JSON.stringify(p.metric), /mixed sources/i, `${day.date} mentions mixed sources`);
    }
  }
});

test("2027-01-02 autism prompt uses the richer (>$40k) frame including Germany, Finland and Australia", () => {
  const day = days.find(d => d.date === "2027-01-02");
  assert.ok(day, "2027-01-02 exists");
  const p = day.prompts.find(x => x.metric.id === "autism");
  assert.ok(p, "autism prompt exists on 2027-01-02");
  assert.equal(p.frame.id, "richer");
  assert.match(p.title, /^Name a wealthy country where autism is the most common\.$/);
  assert.equal(p.frame.rule, "GDP per capita over $40,000 (World Bank, 2024)");
  assert.ok(p.eligible >= 18, `needs at least 18 eligible answers, got ${p.eligible}`);
  assert.equal(p.eligible, 27);
  for (const iso3 of ["DEU", "FIN", "AUS"]) {
    assert.ok(p.answers.some(a => a[1] === iso3), `${iso3} should be eligible`);
  }
  for (const iso3 of ["USA", "CAN", "FRA", "GBR", "ITA", "NZL", "NLD", "CHE"]) {
    assert.ok(p.answers.some(a => a[1] === iso3), `${iso3} should be eligible in the richer frame`);
  }
  for (const iso3 of ["BRN", "JPN", "KOR", "ESP"]) {
    assert.equal(p.answers.some(a => a[1] === iso3), false, `${iso3} is below the >$40k threshold`);
  }
  assert.equal(day.prompts.some(x => x.metric.id === "autism" && x.frame.id === "landlocked"), false);
  const frames = readJson("content/frames.json");
  const richer = frames.country.find(f => f.id === "richer");
  assert.ok(richer && richer.swapOnly === true);
  assert.equal(richer.value, 40000);
});

test("curated schedule swaps put the new metrics into the current days", () => {
  const swaps = readJson("content/schedule-swaps.json").swaps;
  assert.ok(swaps.length >= 1);
  for (const s of swaps) {
    const day = days.find(d => d.date === s.date);
    assert.ok(day, s.date);
    assert.ok(day.prompts.some(p => p.metric.id === s.in.metric && p.frame.id === s.in.frame), `${s.date} should include ${s.in.metric}|${s.in.frame}`);
    assert.equal(day.prompts.some(p => p.metric.id === s.out.metric && (!s.out.frame || p.frame.id === s.out.frame)), false, `${s.date} should drop ${s.out.metric}`);
  }
  const today = days.find(d => d.date === "2026-12-24");
  assert.ok(today.prompts.some(p => p.metric.id === "sex-workers"));
  assert.equal(today.prompts.some(p => p.metric.id === "bar-density"), false, "bar-density was repaired out under the 36-city minimum");
});

test("plastic surgery prompts include South Korea across answers, autocomplete and maps", () => {
  const prompts = days.flatMap(d => d.prompts).filter(p => p.metric.id === "isaps-procedures-per-capita");
  assert.equal(prompts.length, 2);
  const places = readJson("src/data/places.json");
  const base = readJson("src/data/base-tables.json");
  const map = readJson("src/data/world-map.json");
  assert.ok(base.country["isaps-procedures-per-capita"].includes("KOR"));
  for (const p of prompts) {
    const korea = p.answers.find(a => a[1] === "KOR");
    assert.ok(korea, p.id);
    assert.equal(korea[3], 38);
    assert.equal(korea[4], 2);
    const matched = matchAnswer(p, "South Korea", places);
    assert.equal(matched.status, "ok");
    assert.equal(matched.answer[1], "KOR");
    assert.deepEqual(eligibleSuggestions(p, "South Kor").map(s => s.iso3), ["KOR"]);
    assert.equal(eligibleSuggestions(p, "Hong Kong").length, 0);
    assert.notEqual(matchAnswer(p, "Hong Kong", places).status, "ok");
    assert.ok(eligibleCountrySet(p).has("KOR"));
    assert.match(frameMapHtml(map, p), new RegExp('data-eligible="' + p.eligible + '"'));
    assert.equal(sampleAnswers(p)[0].answer[1], "GRC");
    assert.equal(p.metric.year, "2025");
    assert.match(p.metric.sourceUrl, /isaps-global-survey_2025/);
    for (const iso of ["ROU", "SYR"]) assert.ok(p.answers.some(a => a[1] === iso));

    const saved = [{ status: "scored", guess: "France", answerIndex: 3, points: 50, tierIdx: 3 }];
    assert.equal(remapCosmeticResults({ prompts: [p] }, saved), true);
    assert.equal(p.answers[saved[0].answerIndex][0], "France");
    assert.equal(saved[0].points, 50);
    assert.equal(remapCosmeticResults({ prompts: [p] }, saved), false);
  }
});
