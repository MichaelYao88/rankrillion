#!/usr/bin/env node
// Build the frozen daily puzzle files from content/catalog.json, content/countries.json,
// content/metrics.json and content/frames.json.
//
//   node tools/build-days.mjs --write --force   # regenerate and write
//   node tools/build-days.mjs --check           # fail if files are stale/tampered
//   node tools/build-days.mjs                   # dry run, print summary
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TIERS as TIER_DEFS, tierForRank } from "../src/game-core.mjs";
const TIERS = TIER_DEFS.map(t => t.id);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const WRITE = args.has("--write");
const FORCE = args.has("--force");
const CHECK = args.has("--check");

const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));

const catalog = readJson("content/catalog.json");
const countriesFile = readJson("content/countries.json");
const metricsCfg = readJson("content/metrics.json");
const framesCfg = readJson("content/frames.json");
const countryAliases = readJson("content/country-aliases.json");
const cityAliases = readJson("content/city-aliases.json");
const clubs = readJson("content/clubs.json");
const regions = readJson("content/regions.json");
const groups = { ...clubs, ...regions };
const featuredCfg = readJson("content/featured.json");
const featuredPairs = new Set((featuredCfg.pairs || []).map(p => p.metric + "|" + p.frame));
const FEATURED_MIN_DAY = Math.max(1, Number(featuredCfg.minDay) || 1);

const countries = countriesFile.countries;
const countryByIso = new Map(countries.map(c => [c.iso3, c]));
const canonical = new Set(countries.map(c => c.iso3));
const datasets = catalog.datasets;
const groupMembers = new Map();
for (const [groupId, group] of Object.entries(groups)) {
  const bad = (group.members || []).filter(m => !canonical.has(m));
  if (bad.length) throw new Error(`group ${groupId} has non-country members: ${bad.join(", ")}`);
  if (!group.label || !group.rule || !group.source || !group.sourceUrl) throw new Error(`group ${groupId} is missing metadata`);
  groupMembers.set(groupId, new Set(group.members));
}

const START_DATE = "2026-12-22";
const DAY_COUNT = 30;
const COUNTRY_PER_DAY = 4;
const CITY_PER_DAY = 3;
const MIN_ELIGIBLE = 5;
const MAX_ELIGIBLE = 1500;
const METRIC_GAP = 4;
const FRAME_GAP = 3;
const SENSITIVE_PER_DAY = 2;
const SENSITIVE_BOOST = 4;
const SCHEDULE_SEED = 20261222;

// ---------------------------------------------------------------------------
// Text + city key helpers
// ---------------------------------------------------------------------------
export function normalizeText(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bst\.?(?=\s|$)/g, "saint")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\b(?:[a-z]\s+){1,}[a-z]\b/g, m => m.replace(/\s+/g, " ").trim().replace(/ /g, ""));
}

export function baseCityName(name) {
  return String(name || "").replace(/,\s*(?:[A-Za-z]{2}|D\.?\s*C\.?)\s*$/i, "").trim();
}

export function cityKey(iso3, name) {
  return iso3 + "|" + normalizeText(baseCityName(name));
}

function addDays(isoDate, offset) {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(items, weights, rng) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return items[Math.floor(rng() * items.length)];
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

// ---------------------------------------------------------------------------
// Frame evaluation
// ---------------------------------------------------------------------------
const countryFrameDefs = new Map(framesCfg.country.map(f => [f.id, f]));
const cityFrameDefs = new Map(framesCfg.city.map(f => [f.id, f]));
const countryFrameSets = new Map();

// Club frames and city-to-country frames inherit their visible rule/source text.
for (const frame of framesCfg.country) {
  if (frame.type === "club") {
    const group = groups[frame.club];
    if (!group) throw new Error(`unknown group ${frame.club}`);
    frame.rule = frame.rule || group.rule;
    frame.ruleShort = frame.ruleShort || group.label;
    frame.source = frame.source || group.source;
    frame.sourceUrl = frame.sourceUrl || group.sourceUrl;
  }
}
for (const frame of framesCfg.city) {
  if (frame.type === "cityCountry") {
    const cf = countryFrameDefs.get(frame.countryFrame);
    if (!cf) throw new Error(`unknown country frame ${frame.countryFrame}`);
    frame.rule = frame.rule || cf.rule;
    frame.ruleShort = frame.ruleShort || cf.ruleShort;
    frame.source = frame.source || cf.source;
    frame.sourceUrl = frame.sourceUrl || cf.sourceUrl;
  }
}

function datasetCountryValues(id) {
  const ds = datasets[id];
  if (!ds) throw new Error(`missing dataset for frame: ${id}`);
  return new Map(ds.rows.map(([iso3, value]) => [iso3, value]));
}

function compareValue(value, op, expected) {
  if (op === "exists") return value !== undefined && value !== null && Number.isFinite(Number(value));
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return false;
  const v = Number(value);
  if (op === "range") return v >= expected.min && v <= expected.max;
  switch (op) {
    case ">": return v > expected;
    case ">=": return v >= expected;
    case "<": return v < expected;
    case "<=": return v <= expected;
    case "==": return v === expected;
    default: throw new Error(`unknown op ${op}`);
  }
}

function countryFrameMembers(frameId, stack = new Set()) {
  if (countryFrameSets.has(frameId)) return countryFrameSets.get(frameId);
  const frame = countryFrameDefs.get(frameId);
  if (!frame) throw new Error(`unknown country frame ${frameId}`);
  if (stack.has(frameId)) throw new Error(`circular country frame ${frameId}`);
  stack.add(frameId);
  const members = new Set();
  if (frame.type === "all") {
    for (const c of countries) members.add(c.iso3);
  } else if (frame.type === "countryAttr") {
    for (const c of countries) {
      const value = c[frame.field];
      if (frame.op === "range") {
        if (Number.isFinite(Number(value)) && Number(value) >= frame.min && Number(value) <= frame.max) members.add(c.iso3);
      } else if (frame.op === "==" ? value === frame.value : compareValue(value, frame.op, frame.value)) members.add(c.iso3);
    }
  } else if (frame.type === "countryMetric") {
    const values = datasetCountryValues(frame.datasetId);
    if (frame.op === "range") {
      for (const [iso3, value] of values) {
        if (canonical.has(iso3) && value >= frame.min && value <= frame.max) members.add(iso3);
      }
    } else if (frame.op === "exists") {
      for (const iso3 of values.keys()) if (canonical.has(iso3)) members.add(iso3);
    } else {
      for (const [iso3, value] of values) {
        if (canonical.has(iso3) && compareValue(value, frame.op, frame.value)) members.add(iso3);
      }
    }
  } else if (frame.type === "club") {
    const membersSet = groupMembers.get(frame.club);
    if (!membersSet) throw new Error(`unknown group ${frame.club}`);
    for (const iso3 of membersSet) if (canonical.has(iso3)) members.add(iso3);
  } else if (frame.type === "countryNot") {
    const base = countryFrameMembers(frame.notFrame, stack);
    for (const c of countries) if (!base.has(c.iso3)) members.add(c.iso3);
  } else if (frame.type === "countryAllOf") {
    const sets = frame.allOf.map(id => countryFrameMembers(id, stack));
    for (const c of countries) if (sets.every(s => s.has(c.iso3))) members.add(c.iso3);
  } else {
    throw new Error(`unknown country frame type ${frame.type}`);
  }
  stack.delete(frameId);
  countryFrameSets.set(frameId, members);
  return members;
}

const capitalKeys = new Set();
for (const c of countries) {
  if (c.capital) capitalKeys.add(cityKey(c.iso3, c.capital));
}

const cityFrameKeySets = new Map();
function cityMetricKeySet(datasetId, op, value) {
  const ds = datasets[datasetId];
  if (!ds) throw new Error(`missing city dataset for frame: ${datasetId}`);
  const set = new Set();
  for (const [name, iso3, , v] of ds.rows) {
    if (op === "exists" || compareValue(v, op, value)) set.add(cityKey(iso3, name));
  }
  return set;
}

function cityFrameTest(frameId, stack = new Set()) {
  const frame = cityFrameDefs.get(frameId);
  if (!frame) throw new Error(`unknown city frame ${frameId}`);
  if (cityFrameKeySets.has(frameId)) {
    const cached = cityFrameKeySets.get(frameId);
    return cached;
  }
  if (stack.has(frameId)) throw new Error(`circular city frame ${frameId}`);
  stack.add(frameId);
  let test;
  if (frame.type === "all") {
    test = () => true;
  } else if (frame.type === "cityCapitals") {
    test = (_iso3, key) => capitalKeys.has(key);
  } else if (frame.type === "cityMetric") {
    const keys = cityMetricKeySet(frame.datasetId, frame.op, frame.value);
    test = (_iso3, key) => keys.has(key);
  } else if (frame.type === "cityCountry") {
    const members = countryFrameMembers(frame.countryFrame);
    test = (iso3) => members.has(iso3);
  } else if (frame.type === "cityAllOf") {
    const tests = frame.allOf.map(id => cityFrameTest(id, stack));
    test = (iso3, key) => tests.every(t => t(iso3, key));
  } else {
    throw new Error(`unknown city frame type ${frame.type}`);
  }
  stack.delete(frameId);
  const wrapped = (iso3, key) => test(iso3, key);
  cityFrameKeySets.set(frameId, wrapped);
  return wrapped;
}

function frameAvoidMetrics(frameId, domain) {
  const defs = domain === "country" ? countryFrameDefs : cityFrameDefs;
  const frame = defs.get(frameId);
  const out = new Set(frame?.avoidMetrics || []);
  if (frame?.type === "cityAllOf") {
    for (const child of frame.allOf) for (const m of frameAvoidMetrics(child, "city")) out.add(m);
  }
  if (frame?.type === "cityCountry") {
    for (const m of frameAvoidMetrics(frame.countryFrame, "country")) out.add(m);
  }
  if (frame?.type === "countryNot") {
    for (const m of frameAvoidMetrics(frame.notFrame, "country")) out.add(m);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Prompt candidate builder
// ---------------------------------------------------------------------------
function scoreForRank(rank, uniqueTop, total) {
  const t = tierForRank(rank, uniqueTop, total);
  return { tierIdx: t.tierIdx, points: t.points };
}

function countryAnswerAliases(iso3) {
  return (countryAliases[iso3] || []).filter(a => normalizeText(a) !== "" && normalizeText(a) !== normalizeText(countryByIso.get(iso3)?.name || ""));
}

function cityAnswerAliases(iso3, name) {
  const base = normalizeText(baseCityName(name));
  const full = normalizeText(name);
  const keys = new Set([`${iso3}|${base}`, `${iso3}|${full}`]);
  const out = [];
  for (const k of keys) {
    for (const a of cityAliases[k] || []) {
      const na = normalizeText(a);
      if (na && na !== base && na !== full) out.push(a);
    }
  }
  return [...new Set(out)];
}

function rankEntries(entries, direction) {
  const dir = direction === "low" ? 1 : -1;
  const sorted = entries.slice().sort((a, b) => {
    const d = (a.value - b.value) * dir;
    if (d !== 0) return d;
    return (a.iso3 + a.name).localeCompare(b.iso3 + b.name);
  });
  let prevValue = null;
  let prevRank = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i].value === prevValue) sorted[i].rank = prevRank;
    else { sorted[i].rank = i + 1; prevRank = sorted[i].rank; prevValue = sorted[i].value; }
  }
  return sorted;
}

function sentenceCase(text) {
  const s = String(text || "");
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function makeCandidate(domain, metric, frame, rawEntries, excludeTop = 0) {
  const ranked = rankEntries(rawEntries, metric.direction);
  const kept = excludeTop > 0 ? rankEntries(ranked.filter(e => e.rank > excludeTop), metric.direction) : ranked;
  const uniqueTop = kept.filter(e => e.rank === 1).length === 1;
  const answers = kept.map(e => {
    const { tierIdx, points } = scoreForRank(e.rank, uniqueTop, kept.length);
    return [e.name, e.iso3, e.emoji, e.value, e.rank, points, tierIdx, e.aliases];
  });
  const ask = metric.ask || metric.deep.replace(/\s+go(?:es)? deeper$/, "");
  const noun = frame.articleNoun;
  const titleBase = /\b(?:that|who)\b/.test(noun)
    ? `Name ${noun} and has ${ask}`
    : /\bwithout\b/.test(noun)
      ? `Name ${noun} that has ${ask}`
      : `Name ${noun} with ${ask}`;
  const title = excludeTop > 0 ? `${titleBase} (top ${excludeTop} excluded).` : `${titleBase}.`;
  const topicBase = `${metric.title} in ${frame.label}`;
  const topic = excludeTop > 0 ? `${topicBase} (top ${excludeTop} excluded)` : topicBase;
  return {
    domain,
    metricId: metric.id,
    frameId: frame.id,
    pairKey: metric.id + "|" + frame.id,
    excludeTop,
    featured: excludeTop === 0 && featuredPairs.has(metric.id + "|" + frame.id),
    metric,
    frame,
    eligible: kept.length,
    answers,
    signature: domain + "|" + metric.id + "|" + excludeTop + "|" + kept.map(e => domain === "country" ? e.iso3 : `${e.iso3}:${normalizeText(e.name)}`).join(","),
    title,
    topic,
    question: `${sentenceCase(metric.deep)}.`,
  };
}

function candidateEligible(domain, metric, frame, rawEntries, excludeTop) {
  if (rawEntries.length < MIN_ELIGIBLE || rawEntries.length > MAX_ELIGIBLE) return null;
  const ranked = rankEntries(rawEntries, metric.direction);
  const kept = excludeTop > 0 ? rankEntries(ranked.filter(e => e.rank > excludeTop), metric.direction) : ranked;
  if (kept.length < MIN_ELIGIBLE || kept.length > MAX_ELIGIBLE) return null;
  const distinctValues = new Set(kept.map(e => e.value)).size;
  if (distinctValues < Math.min(5, kept.length)) return null;
  const topTie = kept.filter(e => e.rank === 1).length;
  if (topTie > 3) return null;
  return makeCandidate(domain, metric, frame, rawEntries, excludeTop);
}

const BROAD_FRAME_RE = /^(?:all-countries|cities|outside-|in-outside-)/;

function buildCandidatesForDomain(domain) {
  const metricList = metricsCfg[domain] || [];
  const frameList = framesCfg[domain] || [];
  const out = [];
  const diagnostics = [];
  for (const mcfg of metricList) {
    const ds = datasets[mcfg.id];
    if (!ds) throw new Error(`missing dataset ${mcfg.id}`);
    if (ds.domain !== domain) throw new Error(`domain mismatch for ${mcfg.id}`);
    const metric = {
      id: mcfg.id,
      title: mcfg.title,
      category: mcfg.category || "Other",
      direction: mcfg.direction || "high",
      deep: mcfg.deep,
      ask: mcfg.ask || "",
      stat: ds.stat,
      unit: ds.unit,
      year: ds.year,
      source: ds.src,
      sourceUrl: ds.url,
      caveat: ds.caveat || "",
      decimals: ds.dec,
      emoji: ds.emoji || "",
      scope: ds.scope || "",
      rankdTitle: ds.rankdTitle || mcfg.id,
      sensitive: !!mcfg.sensitive,
      weight: Number(mcfg.weight) || 1,
    };
    const perSignature = new Map();
    for (const frame of frameList) {
      if (frame.contextOnly) continue;
      if (frameAvoidMetrics(frame.id, domain).has(metric.id)) continue;
      let rawEntries = [];
      if (domain === "country") {
        const members = countryFrameMembers(frame.id);
        for (const [iso3, value] of ds.rows) {
          if (!members.has(iso3)) continue;
          const c = countryByIso.get(iso3);
          if (!c) continue;
          rawEntries.push({
            iso3,
            name: c.name,
            emoji: c.emoji,
            value,
            aliases: countryAnswerAliases(iso3),
          });
        }
      } else {
        const test = cityFrameTest(frame.id);
        const seen = new Set();
        for (const [name, iso3, emoji, value] of ds.rows) {
          const key = cityKey(iso3, name);
          if (!test(iso3, key)) continue;
          const exact = `${iso3}:${normalizeText(name)}`;
          if (seen.has(exact)) continue;
          seen.add(exact);
          rawEntries.push({
            iso3,
            name,
            emoji: emoji || countryByIso.get(iso3)?.emoji || "",
            value,
            aliases: cityAnswerAliases(iso3, name),
          });
        }
      }
      if (rawEntries.length < MIN_ELIGIBLE || rawEntries.length > MAX_ELIGIBLE) continue;
      const variants = [0];
      if (BROAD_FRAME_RE.test(frame.id)) variants.push(3);
      for (const excludeTop of variants) {
        const cand = candidateEligible(domain, metric, frame, rawEntries, excludeTop);
        if (!cand) continue;
        // Frames that produce the same set for the same metric are duplicate prompts.
        // Prefer in-usa when it is present, otherwise the earliest configured frame.
        const existing = perSignature.get(cand.signature);
        const prefer = c => (c.frameId === "in-usa" ? -1 : 0);
        if (!existing || prefer(cand) < prefer(existing)) perSignature.set(cand.signature, cand);
      }
    }
    const metricCands = [...perSignature.values()];
    out.push(...metricCands);
    diagnostics.push({ metricId: metric.id, count: metricCands.length, frames: metricCands.map(c => c.frameId + ":" + c.eligible) });
  }
  return { candidates: out, diagnostics };
}

// ---------------------------------------------------------------------------
// Scheduler: independent per domain. Randomised greedy with deterministic seed.
// ---------------------------------------------------------------------------
function scheduleDomain(candidates, perDay, seed, label, { minSensitive = 0, maxSensitive = perDay } = {}) {
  if (minSensitive > perDay) throw new Error(`${label}: minSensitive ${minSensitive} exceeds perDay ${perDay}`);
  for (let attempt = 0; attempt < 4000; attempt++) {
    const rng = mulberry32(seed + attempt * 104729);
    const lastMetric = new Map();
    const lastFrame = new Map();
    const usageMetric = new Map();
    const usageFrame = new Map();
    const usedPairs = new Set();
    const plan = [];
    let ok = true;
    for (let day = 1; day <= DAY_COUNT && ok; day++) {
      const chosen = [];
      const framesToday = new Set();
      const metricsToday = new Set();
      let sensitiveToday = 0;
      for (let slot = 0; slot < perDay; slot++) {
        const available = candidates.filter(c =>
          !(c.featured && day < FEATURED_MIN_DAY) &&
          !framesToday.has(c.frameId) &&
          !metricsToday.has(c.metricId) &&
          !usedPairs.has(c.pairKey) &&
          (!lastMetric.has(c.metricId) || day - lastMetric.get(c.metricId) >= METRIC_GAP) &&
          (!lastFrame.has(c.frameId) || day - lastFrame.get(c.frameId) >= FRAME_GAP)
        );
        if (!available.length) { ok = false; break; }
        let pool = available;
        if (slot < minSensitive) {
          pool = available.filter(c => c.metric.sensitive);
        } else if (sensitiveToday >= maxSensitive) {
          pool = available.filter(c => !c.metric.sensitive);
        }
        if (!pool.length) { ok = false; break; }
        const weights = pool.map(c => {
          const mUse = usageMetric.get(c.metricId) || 0;
          const fUse = usageFrame.get(c.frameId) || 0;
          // Prefer under-used metrics/frames so scarce metrics are not left behind.
          // Frameless (worldwide) prompts get a boost so "Name a country/city" is common.
          const base = 1 / (1 + mUse * 2 + fUse);
          const frameBoost = c.frame.frameless ? 8 : 1;
          const featuredBoost = c.featured ? 80 : 1;
          return base * frameBoost * featuredBoost * (c.metric.weight || 1) * (c.frame.weight || 1) * (c.metric.sensitive ? SENSITIVE_BOOST : 1);
        });
        const pick = pickWeighted(pool, weights, rng);
        chosen.push(pick);
        framesToday.add(pick.frameId);
        metricsToday.add(pick.metricId);
        if (pick.metric.sensitive) sensitiveToday += 1;
        usedPairs.add(pick.pairKey);
        usageMetric.set(pick.metricId, (usageMetric.get(pick.metricId) || 0) + 1);
        usageFrame.set(pick.frameId, (usageFrame.get(pick.frameId) || 0) + 1);
        lastMetric.set(pick.metricId, day);
        lastFrame.set(pick.frameId, day);
      }
      if (ok) plan.push(chosen);
    }
    if (ok) {
      if (attempt > 0) console.log(`${label}: schedule found on attempt ${attempt}`);
      return plan;
    }
  }
  throw new Error(`${label}: could not schedule ${DAY_COUNT} days; add frames or relax gaps`);
}

// ---------------------------------------------------------------------------
// Build days
// ---------------------------------------------------------------------------
function buildAll() {
  const countryResult = buildCandidatesForDomain("country");
  const cityResult = buildCandidatesForDomain("city");

  console.log("Country metric candidates:", countryResult.candidates.length);
  for (const d of countryResult.diagnostics) console.log(` country ${d.metricId}: ${d.count} (${d.frames.slice(0, 6).join(", ")}${d.frames.length > 6 ? ", …" : ""})`);
  console.log("City metric candidates:", cityResult.candidates.length);
  for (const d of cityResult.diagnostics) console.log(` city ${d.metricId}: ${d.count} (${d.frames.slice(0, 8).join(", ")}${d.frames.length > 8 ? ", …" : ""})`);

  const countryPlan = scheduleDomain(countryResult.candidates, COUNTRY_PER_DAY, SCHEDULE_SEED, "country", { minSensitive: SENSITIVE_PER_DAY, maxSensitive: SENSITIVE_PER_DAY + 1 });
  const cityPlan = scheduleDomain(cityResult.candidates, CITY_PER_DAY, SCHEDULE_SEED + 99991, "city");

  const days = [];
  for (let i = 0; i < DAY_COUNT; i++) {
    const date = addDays(START_DATE, i);
    const dayNo = i + 1;
    const picked = [...countryPlan[i], ...cityPlan[i]];
    const rng = mulberry32(SCHEDULE_SEED + 7777 + dayNo * 31);
    for (let j = picked.length - 1; j > 0; j--) {
      const k = Math.floor(rng() * (j + 1));
      [picked[j], picked[k]] = [picked[k], picked[j]];
    }
    const prompts = picked.map((c, idx) => ({
      id: `${date}-${idx + 1}`,
      domain: c.domain,
      title: c.title,
      topic: c.topic,
      question: c.question,
      frameless: !!c.frame.frameless,
      excludedTop: c.excludeTop || 0,
      frame: {
        id: c.frame.id,
        label: c.frame.label,
        rule: c.frame.rule,
        ruleShort: c.frame.ruleShort,
        frameless: !!c.frame.frameless,
        tooltip: c.frame.tooltip || "",
        term: c.frame.term || "",
        source: c.frame.source,
        sourceUrl: c.frame.sourceUrl,
      },
      metric: {
        id: c.metric.id,
        title: c.metric.title,
        stat: c.metric.stat,
        unit: c.metric.unit,
        year: c.metric.year,
        source: c.metric.source,
        sourceUrl: c.metric.sourceUrl,
        caveat: c.metric.caveat,
        decimals: c.metric.decimals,
        direction: c.metric.direction,
        deep: c.metric.deep,
        category: c.metric.category,
        sensitive: !!c.metric.sensitive,
      },
      eligible: c.eligible,
      answers: c.answers,
    }));
    days.push({
      day: dayNo,
      date,
      rankdCommit: catalog.source.commit,
      tiers: TIERS,
      prompts,
    });
  }

  const schedule = {
    startDate: START_DATE,
    days: days.map(d => ({ day: d.day, date: d.date })),
    rankdCommit: catalog.source.commit,
    generatedAt: catalog.source.syncedAt,
  };

  const sources = {
    snapshot: catalog.source,
    frames: [...framesCfg.country, ...framesCfg.city].map(f => ({
      id: f.id, domain: f.domain, label: f.label, rule: f.rule, source: f.source, sourceUrl: f.sourceUrl, contextOnly: !!f.contextOnly,
    })),
    metrics: [...(metricsCfg.country || []), ...(metricsCfg.city || [])].map(m => {
      const ds = datasets[m.id];
      return {
        id: m.id, domain: ds.domain, title: m.title, category: m.category, direction: m.direction,
        stat: ds.stat, unit: ds.unit, year: ds.year, source: ds.src, sourceUrl: ds.url, caveat: ds.caveat,
        rankdTitle: ds.rankdTitle, sensitive: !!m.sensitive,
      };
    }),
  };

  const places = {
    countries: countries.map(c => [c.name, c.iso3, c.emoji || ""]),
    cities: (() => {
      const map = new Map();
      for (const ds of Object.values(datasets)) {
        if (ds.domain !== "city") continue;
        for (const [name, iso3, emoji] of ds.rows) {
          const key = iso3 + "|" + normalizeText(baseCityName(name));
          if (!map.has(key)) map.set(key, [name, iso3, emoji || countryByIso.get(iso3)?.emoji || ""]);
        }
      }
      return [...map.values()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    })(),
  };

  return { days, schedule, sources, places, countryResult, cityResult };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
const built = buildAll();
const daysDir = path.join(root, "src", "data", "days");
fs.mkdirSync(daysDir, { recursive: true });

const files = [];
for (const d of built.days) {
  files.push({ rel: path.join("src", "data", "days", `${d.date}.json`), content: JSON.stringify(d) + "\n" });
}
files.push({ rel: "src/data/schedule.json", content: JSON.stringify(built.schedule, null, 2) + "\n" });
files.push({ rel: "src/data/sources.json", content: JSON.stringify(built.sources, null, 2) + "\n" });
files.push({ rel: "src/data/places.json", content: JSON.stringify(built.places) + "\n" });

let changed = 0;
const diffs = [];
for (const f of files) {
  const abs = path.join(root, f.rel);
  const old = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
  if (old !== f.content) {
    changed++;
    diffs.push(f.rel + (old === null ? " (new)" : " (changed)"));
    if (WRITE) {
      if (old !== null && !FORCE && f.rel.includes("/days/")) {
        console.error(`refusing to overwrite frozen day ${f.rel}; pass --force to regenerate`);
        process.exit(1);
      }
      fs.writeFileSync(abs, f.content);
    }
  }
}
console.log(`days: ${built.days.length}, files: ${files.length}, changed: ${changed}`);
if (diffs.length) console.log(diffs.slice(0, 12).join("\n") + (diffs.length > 12 ? `\n... ${diffs.length - 12} more` : ""));

if (CHECK && changed) {
  console.error("generated day files are stale; run: node tools/build-days.mjs --write --force");
  process.exit(1);
}
if (WRITE) {
  console.log("wrote generated day files");
} else if (!CHECK && changed) {
  console.log("dry run only; pass --write --force to regenerate");
}

// Print day 1 line-up for a quick sanity check.
const d1 = built.days[0];
console.log(`\nDay 1 (${d1.date}):`);
for (const p of d1.prompts) {
  const top = p.answers.filter(a => a[4] === 1).map(a => `${a[0]} (${a[3]})`).join(" / ");
  console.log(` ${p.domain === "country" ? "🌍" : "🌆"} ${p.title} — ${p.eligible} answers; #1 ${top}`);
}
