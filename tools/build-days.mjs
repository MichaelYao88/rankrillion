#!/usr/bin/env node
// Build the frozen daily puzzle files from content/catalog.json, content/countries.json,
// content/metrics.json and content/frames.json.
//
//   node tools/build-days.mjs --write --force   # regenerate and write
//   node tools/build-days.mjs --check           # fail if files are stale/tampered
//   node tools/build-days.mjs                   # dry run, print summary
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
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
const cityDupCfg = readJson("content/city-duplicates.json");
const clubs = readJson("content/clubs.json");
const regions = readJson("content/regions.json");
const groups = { ...clubs, ...regions };
const featuredCfg = readJson("content/featured.json");
const featuredPairs = new Set((featuredCfg.pairs || []).map(p => p.metric + "|" + p.frame));
const FEATURED_MIN_DAY = Math.max(1, Number(featuredCfg.minDay) || 1);
const swapsCfg = fs.existsSync(path.join(root, "content", "schedule-swaps.json"))
  ? readJson("content/schedule-swaps.json")
  : { swaps: [] };
// Swap-target pairs are built as candidates so a curated swap can use a
// swap-only frame (e.g. richer = GDP > $35k), but they are never offered to
// the scheduler on their own.
const swapAllowedPairs = new Set((swapsCfg.swaps || []).map(s => s.in.metric + "|" + s.in.frame));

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
const COUNTRY_PER_DAY = 5;
const CITY_PER_DAY = 2;
const MIN_ELIGIBLE_BY_DOMAIN = { country: 18, city: 36 };
const minEligibleFor = domain => MIN_ELIGIBLE_BY_DOMAIN[domain] || 18;
const MAX_ELIGIBLE = 1500;
const MIN_CITY_POPULATION = 1_000_000;
// Days through this date are already published and kept verbatim.
const FROZEN_THROUGH = "2026-12-29";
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

// ---------------------------------------------------------------------------
// Canonical city identity (FIX 1: deduplicate cities)
// ---------------------------------------------------------------------------
// Each city resolves to ONE canonical key ("ISO3|<normalized identity>") and ONE
// display name. Variant spellings (different datasets, trailing country suffixes,
// "<X>" vs "<X> City") fold onto the canonical entry and become aliases so a
// prompt in any spelling accepts every other spelling of the same real city.
const cityMerge = (cityDupCfg.merge || {});
const cityCanonicalName = (cityDupCfg.names || {});

const US_STATES = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK",
  oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI",
  wyoming: "WY", "district of columbia": "DC",
};

// Territories appear in city tables but not the 196-country table.
const territoryNames = {
  TWN: "Taiwan", HKG: "Hong Kong", MAC: "Macau", PRI: "Puerto Rico",
  CUW: "Curaçao", ESH: "Western Sahara", NCL: "New Caledonia", REU: "Réunion",
};

// trailing ", <country>" suffixes to strip, per ISO3, built from the country's
// own name, aliases and ISO3 code (a redundant self-reference). Blocks a couple
// of over-broad alias tokens ("America").
const selfCountryTokens = new Map();
function addSelfTokens(iso3, name) {
  const tokens = selfCountryTokens.get(iso3) || new Set();
  for (const t of [name, iso3, ...(countryAliases[iso3] || [])]) {
    const n = normalizeText(t);
    if (n && !["america"].includes(n)) tokens.add(n);
  }
  selfCountryTokens.set(iso3, tokens);
}
for (const c of countries) addSelfTokens(c.iso3, c.name);
for (const [iso3, name] of Object.entries(territoryNames)) addSelfTokens(iso3, name);

function stripSelfCountrySuffix(iso3, name) {
  const tokens = selfCountryTokens.get(iso3);
  if (!tokens) return String(name || "").trim();
  const s = String(name || "").trim();
  const m = s.match(/^(.*),\s*([^,]+)$/);
  if (m) {
    const suffix = m[2];
    if (tokens.has(normalizeText(suffix))) return m[1].trim();
    // "Venezuela (Bolivarian Republic of)" -> "Venezuela" (country + parenthetical).
    const noParen = suffix.replace(/\([^)]*\)/g, " ").trim();
    if (noParen !== suffix && tokens.has(normalizeText(noParen))) return m[1].trim();
  }
  return s;
}

// Split a US row into { base, state } where state is a 2-letter code (or null).
// Metro-area labels ("Chicago, IL-IN-WI") and unqualified names keep no state.
function splitUsName(name) {
  const s = String(name || "").trim();
  let m = s.match(/^(.*),\s*([A-Za-z]{2})\s*$/);
  if (m && /^[a-z]{2}$/i.test(m[2])) return { base: m[1].trim(), state: m[2].toUpperCase() };
  m = s.match(/^(.*),\s*(D\.?\s*C\.?)\s*$/i);
  if (m) return { base: m[1].trim(), state: "DC" };
  m = s.match(/^(.*),\s*([A-Za-z][A-Za-z\s]+)\s*$/);
  if (m) {
    const code = US_STATES[m[2].trim().toLowerCase()];
    if (code) return { base: m[1].trim(), state: code };
  }
  return { base: s, state: null };
}

// US base names that occur in more than one state must keep their state suffix,
// so "Portland, OR" and "Portland, ME" stay distinct (but "Boise, ID" → "Boise").
const usAmbiguousBases = new Set();
// dataset counts per state per base, for the principal-state heuristic.
const usStateDatasetCounts = new Map();
(function buildUsAmbiguity() {
  const byState = new Map();
  for (const ds of Object.values(datasets)) {
    if (ds.domain !== "city") continue;
    for (const [name, iso3] of ds.rows) {
      if (iso3 !== "USA") continue;
      const { base, state } = splitUsName(stripSelfCountrySuffix("USA", name));
      const normBase = normalizeText(base);
      if (!normBase) continue;
      if (!byState.has(normBase)) byState.set(normBase, new Set());
      byState.get(normBase).add(state || "(none)");
      if (state) {
        if (!usStateDatasetCounts.has(normBase)) usStateDatasetCounts.set(normBase, new Map());
        const counts = usStateDatasetCounts.get(normBase);
        if (!counts.has(state)) counts.set(state, new Set());
        counts.get(state).add(ds.id);
      }
    }
  }
  for (const [base, states] of byState) {
    const real = new Set([...states].filter(s => s !== "(none)"));
    if (real.size > 1) usAmbiguousBases.add(base);
  }
})();

// Principal state for an ambiguous US base name: explicit curated map first,
// then a dataset-count strict majority, else null (leave the bare name as-is).
const usPrincipalStates = cityDupCfg.usPrincipalStates || {};
function principalStateOf(base) {
  if (usPrincipalStates[base]) return usPrincipalStates[base];
  const counts = usStateDatasetCounts.get(base);
  if (!counts) return null;
  let best = null;
  let bestCount = 0;
  let tied = false;
  for (const [state, set] of counts) {
    const n = set.size;
    if (n > bestCount) { best = state; bestCount = n; tied = false; }
    else if (n === bestCount) { tied = true; }
  }
  return !tied && best ? best : null;
}

// ---------------------------------------------------------------------------
// Non-US province/region/state qualifiers (FIX B): a trailing ", <province>"
// folds into the bare name of the same country when the bare name maps to
// exactly one distinct qualifier (mirrors the US principal logic). Ambiguous
// bases with two or more qualifiers stay split.
// ---------------------------------------------------------------------------
function splitNonUsQualifier(name) {
  const m = String(name || "").match(/^(.*),\s*([^,]+)\s*$/);
  if (m) return { base: m[1].trim(), qualifier: m[2].trim() };
  return { base: String(name || "").trim(), qualifier: null };
}

const nonUsFoldBases = new Set(); // "${iso3}|${normBase}" -> fold qualified spelling into bare
(function buildNonUsQualifiers() {
  const info = new Map();
  for (const ds of Object.values(datasets)) {
    if (ds.domain !== "city") continue;
    for (const [name, iso3] of ds.rows) {
      if (iso3 === "USA") continue;
      let stripped = stripSelfCountrySuffix(iso3, name);
      stripped = stripped.replace(/,\s*[A-Za-z]{2,3}\s*$/i, "").replace(/,\s*Stadt\s*$/i, "").trim();
      if (iso3 === "KOR" || iso3 === "PRK" || iso3 === "JPN") {
        stripped = stripped.replace(/[\s-]+(?:si|shi)$/i, "").trim();
      }
      const { base, qualifier } = splitNonUsQualifier(stripped);
      const normBase = normalizeText(base);
      if (!normBase) continue;
      const key = iso3 + "|" + normBase;
      if (!info.has(key)) info.set(key, { qualifiers: new Set(), bare: false });
      const e = info.get(key);
      if (qualifier) e.qualifiers.add(normalizeText(qualifier));
      else e.bare = true;
    }
  }
  // Never fold a qualified spelling that appears in the SAME dataset as the bare
  // name or as another spelling of that base: those are separate rows for
  // different cities (e.g. "Suzhou" (Jiangsu, 6.3M) vs "Suzhou, Anhui" (1.1M),
  // "Fuzhou" (Fujian) vs "Fuzhou, Jiangxi").
  const coOccur = new Set();
  for (const ds of Object.values(datasets)) {
    if (ds.domain !== "city") continue;
    const seen = new Map();
    for (const [name, iso3] of ds.rows) {
      if (iso3 === "USA") continue;
      let stripped = stripSelfCountrySuffix(iso3, name).trim();
      const { base } = splitNonUsQualifier(stripped);
      const key = iso3 + "|" + normalizeText(base);
      if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key).add(stripped.includes(",") ? "Q:" + normalizeText(stripped) : "B:" + normalizeText(stripped));
    }
    for (const [key, spellings] of seen) if (spellings.size > 1 && [...spellings].some(s => s.startsWith("Q:")) && [...spellings].some(s => s.startsWith("B:"))) coOccur.add(key);
  }
  for (const [key, e] of info) {
    if (e.bare && e.qualifiers.size === 1 && !coOccur.has(key)) nonUsFoldBases.add(key);
  }
})();

function cityIdentityKey(iso3, rawName) {
  const name = String(rawName || "").trim();
  const stripped = stripSelfCountrySuffix(iso3, name);
  if (iso3 === "USA") {
    const { base, state } = splitUsName(stripped);
    const normBase = normalizeText(base);
    if (state && usAmbiguousBases.has(normBase)) return base + ", " + state;
    if (!state && usAmbiguousBases.has(normBase)) {
      const principal = principalStateOf(normBase);
      if (principal) return base + ", " + principal;
    }
    return base;
  }
  let ident = stripped.replace(/,\s*[A-Za-z]{2,3}\s*$/i, "").replace(/,\s*Stadt\s*$/i, "").trim();
  // Korean "-si" and Japanese "-shi" are the "city" suffix (Ansan-si → Ansan,
  // Nara-shi → Nara); strip them so both spellings fold to one city.
  if (ident && (iso3 === "KOR" || iso3 === "PRK" || iso3 === "JPN")) {
    ident = ident.replace(/[\s-]+(?:si|shi)$/i, "").trim();
  }
  // Fold a trailing ", <province/region>" into the bare name when it is the only
  // such qualifier for this base in this country (e.g. "Suzhou, Anhui" → "Suzhou").
  const q = ident.match(/^(.*),\s*([^,]+)\s*$/);
  if (q && nonUsFoldBases.has(iso3 + "|" + normalizeText(q[1]))) {
    ident = q[1].trim();
  }
  return ident;
}

export function cityKey(iso3, name) {
  return iso3 + "|" + normalizeText(cityIdentityKey(iso3, name));
}

// Canonical key + identity for a city row. `direct` is true when the row's own
// identity is already the canonical key (no merge), so its spelling is a clean
// candidate for the canonical display name.
function cityIdentity(iso3, name) {
  const ident = cityIdentityKey(iso3, name);
  const key = iso3 + "|" + normalizeText(ident);
  const canonicalKey = cityMerge[key] || key;
  return { key: canonicalKey, ident, direct: key === canonicalKey };
}

function pickDisplayName(entry) {
  if (entry.directIdents.size) {
    return [...entry.directIdents].sort((a, b) => {
      const aq = /,\s*[A-Za-z .'()-]+$/.test(a) ? 0 : 1; // prefer a state/full spelling
      const bq = /,\s*[A-Za-z .'()-]+$/.test(b) ? 0 : 1;
      return aq - bq || b.length - a.length || a.localeCompare(b);
    })[0];
  }
  const merged = [...entry.mergedIdents];
  if (merged.length) return merged.sort((a, b) => b.length - a.length || a.localeCompare(b))[0];
  return entry.name;
}

// Build the canonical city registry once: canonicalKey -> { iso3, key, name, emoji, raws }.
const cityRegistry = new Map();
const cityCollisions = [];
const collisionSeen = new Set();
for (const ds of Object.values(datasets)) {
  if (ds.domain !== "city") continue;
  for (const [name, iso3, emoji, value] of ds.rows) {
    const { key, ident, direct } = cityIdentity(iso3, name);
    let entry = cityRegistry.get(key);
    if (!entry) {
      entry = {
        iso3, key, name: ident,
        emoji: emoji || countryByIso.get(iso3)?.emoji || "",
        raws: new Set(), values: new Set(),
        directIdents: new Set(), mergedIdents: new Set(),
      };
      cityRegistry.set(key, entry);
    }
    entry.raws.add(name);
    entry.values.add(value);
    (direct ? entry.directIdents : entry.mergedIdents).add(ident);
  }
}
for (const entry of cityRegistry.values()) {
  entry.name = cityCanonicalName[entry.key] || pickDisplayName(entry);
}

// City population universe: only cities whose UN WUP metro population is at
// least 1,000,000 are kept in the running for any city prompt.
const cityPopulationByKey = new Map();
for (const [name, iso3, , value] of datasets["city-metro-population"].rows) {
  const { key } = cityIdentity(iso3, name);
  cityPopulationByKey.set(key, Math.max(cityPopulationByKey.get(key) || 0, Number(value) || 0));
}
function cityMeetsPopulation(iso3, name) {
  const { key } = cityIdentity(iso3, name);
  return (cityPopulationByKey.get(key) || 0) >= MIN_CITY_POPULATION;
}

function cityAliasesFor(entry) {
  const out = new Set();
  for (const r of entry.raws) if (r !== entry.name) out.add(r);
  const keyLookups = new Set([entry.key]);
  for (const r of entry.raws) {
    keyLookups.add(entry.iso3 + "|" + normalizeText(baseCityName(r)));
    keyLookups.add(entry.iso3 + "|" + normalizeText(r));
  }
  for (const k of keyLookups) {
    for (const a of cityAliases[k] || []) {
      if (typeof a === "string" && a && a !== entry.name) out.add(a);
    }
  }
  return [...out];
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
// A city frame "claims a geographic/language/club grouping" when it is (or
// transitively contains) a cityCountry frame whose countryFrame is a
// multi-country group (not the single-country `usa` frame). Returns the list of
// country frame ids involved in such claims; empty for pure attribute frames
// (capitals, megacities, million-plus) and the frameless "cities" frame.
function cityFrameGroupings(frameId, stack = new Set()) {
  const frame = cityFrameDefs.get(frameId);
  if (!frame) return [];
  if (stack.has(frameId)) throw new Error(`circular city frame ${frameId}`);
  stack.add(frameId);
  let out = [];
  if (frame.type === "cityCountry") {
    const cf = countryFrameDefs.get(frame.countryFrame);
    if (cf && !cf.contextOnly) out.push(frame.countryFrame);
  } else if (frame.type === "cityAllOf") {
    for (const child of frame.allOf) out.push(...cityFrameGroupings(child, stack));
  }
  stack.delete(frameId);
  return out;
}

// A grouping frame must honestly cover multiple countries. A sparse dataset
// sliced by a language/region/club frame must not collapse to 1-2 countries
// (e.g. Demographia's 6 Canadian cities framed as "French-speaking countries").
// Small clubs/regions (<= 10 members) may pass with >= 50% of their members
// instead of a hard 3-country floor.
function groupingCoverageOk(distinctCountries, countryFrameIds) {
  if (distinctCountries >= 3) return true;
  for (const cfId of countryFrameIds) {
    const cf = countryFrameDefs.get(cfId);
    if (cf && cf.type === "club") {
      const n = groupMembers.get(cf.club)?.size || 0;
      if (n > 0 && n <= 10 && distinctCountries * 2 >= n) return true;
    }
  }
  return false;
}

function scoreForRank(rank, uniqueTop, total) {
  const t = tierForRank(rank, uniqueTop, total);
  return { tierIdx: t.tierIdx, points: t.points };
}

function countryAnswerAliases(iso3) {
  return (countryAliases[iso3] || []).filter(a => normalizeText(a) !== "" && normalizeText(a) !== normalizeText(countryByIso.get(iso3)?.name || ""));
}

function rankEntries(entries, direction) {
  const dir = direction === "low" ? 1 : -1;
  // Clone entries before assigning ranks: callers reuse the raw entry objects
  // and an in-place rank mutation leaks one ranking into another.
  const sorted = entries.map(e => ({ ...e })).sort((a, b) => {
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

// Display-only wording. A phrase starts with "with", "where" or "that".
function promptTitle(noun, metric) {
  const phrase = metric.phrase;
  if (phrase) {
    // Put city descriptions next to "city" so they don't seem to describe its country.
    const city = /^(a city|a capital city|a huge city) ((?:in|outside) .+)$/.exec(noun);
    if (city && (phrase.startsWith('that ') || /\b(?:that|who|where|with|without)\b/.test(noun))) {
      return "Name " + city[1] + " " + phrase + ", " + city[2] + ".";
    }
    const relative = /\b(?:that|who)\b/.test(noun);
    if (phrase.startsWith("with ")) {
      const rest = phrase.slice(5);
      if (relative) return "Name " + noun + " and has " + rest + ".";
      if (/\b(?:without|with|where)\b/.test(noun)) return "Name " + noun + " that has " + rest + ".";
      return "Name " + noun + " with " + rest + ".";
    }
    if (relative && phrase.startsWith("that ")) return "Name " + noun + " and " + phrase.slice(5) + ".";
    if (relative && phrase.startsWith("where ")) return "Name " + noun + ", " + phrase + ".";
    return "Name " + noun + " " + phrase + ".";
  }
  const ask = metric.ask || metric.deep.replace(/\s+go(?:es)? deeper$/, "");
  const titleBase = /\b(?:that|who)\b/.test(noun)
    ? "Name " + noun + " and has " + ask
    : /\bwithout\b/.test(noun)
      ? "Name " + noun + " that has " + ask
      : "Name " + noun + " with " + ask;
  return titleBase + ".";
}

function makeCandidate(domain, metric, frame, rawEntries) {
  const kept = rankEntries(rawEntries, metric.direction);
  const uniqueTop = kept.filter(e => e.rank === 1).length === 1;
  const answers = kept.map(e => {
    const { tierIdx, points } = scoreForRank(e.rank, uniqueTop, kept.length);
    return [e.name, e.iso3, e.emoji, e.value, e.rank, points, tierIdx, e.aliases];
  });
  const title = promptTitle(frame.articleNoun, metric);
  const topic = `${metric.title} in ${frame.label}`;
  const topSignature = kept.slice(0, 3).map(e => e.iso3 + "|" + normalizeText(e.name)).join("|");
  return {
    domain,
    metricId: metric.id,
    frameId: frame.id,
    pairKey: metric.id + "|" + frame.id,
    featured: featuredPairs.has(metric.id + "|" + frame.id),
    swapOnly: !!frame.swapOnly && swapAllowedPairs.has(metric.id + "|" + frame.id),
    metric,
    frame,
    eligible: kept.length,
    answers,
    topSignature,
    signature: domain + "|" + metric.id + "|" + kept.map(e => domain === "country" ? e.iso3 : `${e.iso3}:${normalizeText(e.name)}`).join(","),
    title,
    topic,
    question: `${sentenceCase(metric.deep)}.`,
  };
}

function candidateEligible(domain, metric, frame, rawEntries) {
  const minEligible = minEligibleFor(domain);
  if (rawEntries.length < minEligible || rawEntries.length > MAX_ELIGIBLE) return null;
  const kept = rankEntries(rawEntries, metric.direction);
  if (kept.length < minEligible || kept.length > MAX_ELIGIBLE) return null;
  const distinctValues = new Set(kept.map(e => e.value)).size;
  if (distinctValues < Math.min(5, kept.length)) return null;
  const topTie = kept.filter(e => e.rank === 1).length;
  if (topTie > 3) return null;
  return makeCandidate(domain, metric, frame, rawEntries);
}

// ---------------------------------------------------------------------------
// FIX 2: scope detection for partial-coverage metrics
// ---------------------------------------------------------------------------
// A metric whose rows cover only a geographic subset (a single country for city
// metrics, a single continent for country metrics) gets a mandatory scope frame.
// Detected from the actual rows, not the "scope" string (which lies for
// city-population-density / city-days-above-35). An explicit mcfg.scopeFrame
// can override.

// Sparse dataset pinning (FIX 4): a city metric whose rows come almost entirely
// from a single club or region (e.g. Demographia's price-to-income covers only
// ~8 mostly English-speaking economies) is pinned to that honest group frame so
// random frames cannot slice it into a misleading "6 Canadian cities =
// French-speaking" subset. Detected from the actual rows, not the "scope" string.
const REGIONAL_MIN_COVERAGE = 0.9;

function metricRegionalFrame(domain, ds) {
  if (domain !== "city") return null;
  const isos = new Set();
  for (const r of ds.rows) {
    const iso3 = r[1];
    if (countryByIso.has(iso3)) isos.add(iso3);
  }
  if (isos.size < 3) return null; // single/small countries handled elsewhere
  let best = null;
  for (const [groupId, members] of groupMembers) {
    let overlap = 0;
    for (const iso3 of isos) if (members.has(iso3)) overlap++;
    const frac = overlap / isos.size;
    if (frac >= REGIONAL_MIN_COVERAGE) {
      if (!best || frac > best.frac || (frac === best.frac && members.size < best.size)) {
        best = { groupId, frac, size: members.size };
      }
    }
  }
  if (!best) return null;
  const frameId = "in-" + best.groupId;
  const f = cityFrameDefs.get(frameId);
  if (f && f.type === "cityCountry") return frameId;
  return null;
}

function metricScopeFrame(domain, ds, mcfg) {
  if (mcfg.scopeFrame) return mcfg.scopeFrame;
  const isos = new Set();
  for (const r of ds.rows) {
    const iso3 = domain === "country" ? r[0] : r[1];
    if (countryByIso.has(iso3)) isos.add(iso3);
  }
  if (isos.size < 1) return null;

  // Single-country scope.
  if (isos.size === 1) {
    const iso3 = [...isos][0];
    if (domain === "city") {
      const frameId = "in-" + iso3.toLowerCase();
      const f = cityFrameDefs.get(frameId);
      if (f && f.type === "cityCountry" && (f.countryFrame || "").toLowerCase() === iso3.toLowerCase()) return frameId;
    }
    return null; // no usable single-country frame for country metrics (usa is context-only)
  }

  // Single-continent scope.
  const continents = new Set();
  for (const iso3 of isos) {
    const cont = countryByIso.get(iso3)?.continent;
    if (!cont) return null;
    continents.add(cont);
  }
  if (continents.size === 1) {
    const cont = [...continents][0].toLowerCase();
    const id = domain === "country" ? cont : "in-" + cont;
    const f = (domain === "country" ? countryFrameDefs : cityFrameDefs).get(id);
    if (f && f.type === (domain === "country" ? "countryAttr" : "cityCountry")) return id;
  }

  // Regional/club coverage (FIX 4): e.g. city-price-to-income -> in-english-speaking.
  const regional = metricRegionalFrame(domain, ds);
  if (regional) return regional;
  return null;
}

function answerIdentity(a) {
  // [name, iso3, ...] — a stable identity for "same answer" comparison across frames.
  return a[1] + "|" + normalizeText(a[0]);
}

// FIX C: the base universe's #1 answer(s), computed directly from the metric's
// rows (the mandatory scope set for scoped metrics, otherwise all rows),
// canonicalized the same way as answers. This is independent of whether a
// frameless/base candidate is schedulable (e.g. worldwide sets over MAX_ELIGIBLE,
// or frameless rejected for >3 tied #1s).
function metricBaseTop(domain, metric, ds, scopeFrameId) {
  const rawEntries = [];
  if (domain === "country") {
    const members = scopeFrameId ? countryFrameMembers(scopeFrameId) : null;
    for (const [iso3, value] of ds.rows) {
      if (members && !members.has(iso3)) continue;
      const c = countryByIso.get(iso3);
      if (!c) continue;
      rawEntries.push({ iso3, name: c.name, value });
    }
  } else {
    const test = scopeFrameId ? cityFrameTest(scopeFrameId) : () => true;
    const groups = new Map();
    for (const [name, iso3, , value] of ds.rows) {
      if (!cityMeetsPopulation(iso3, name)) continue;
      const idn = cityIdentity(iso3, name);
      if (!test(iso3, idn.key)) continue;
      if (!groups.has(idn.key)) groups.set(idn.key, { iso3, name: cityRegistry.get(idn.key)?.name || idn.ident, value });
    }
    for (const e of groups.values()) rawEntries.push(e);
  }
  const ranked = rankEntries(rawEntries, metric.direction);
  return new Set(ranked.filter(e => e.rank === 1).map(e => e.iso3 + "|" + normalizeText(e.name)));
}

function buildCandidatesForDomain(domain) {
  const metricList = metricsCfg[domain] || [];
  const frameList = framesCfg[domain] || [];
  const out = [];
  const diagnostics = [];
  const baseTopByMetric = new Map();
  for (const mcfg of metricList) {
    const currentDs = datasets[mcfg.id];
    const ds = currentDs && currentDs.scheduleRows ? { ...currentDs, rows: currentDs.scheduleRows } : currentDs;
    if (!ds) throw new Error(`missing dataset ${mcfg.id}`);
    if (ds.domain !== domain) throw new Error(`domain mismatch for ${mcfg.id}`);
    const metric = {
      id: mcfg.id,
      title: mcfg.title,
      category: mcfg.category || "Other",
      direction: mcfg.direction || "high",
      deep: mcfg.deep,
      ask: mcfg.ask || "",
      phrase: mcfg.phrase || "",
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
    const scopeFrameId = metricScopeFrame(domain, ds, mcfg);
    // Data-derived scope frames (single-country, single-continent, sparse club
    // coverage) are mandatory because the metric only covers that scope. An
    // explicit mcfg.scopeFrame (e.g. Northern Hemisphere female homicide) is a
    // chosen frame and is held to the same top-#1 exclusion rule as any other.
    const dataScoped = !!scopeFrameId && !mcfg.scopeFrame;
    const disincludeTop = metricBaseTop(domain, metric, ds, null);
    const perSignature = new Map();
    for (const frame of frameList) {
      if (frame.contextOnly) continue;
      if (frame.swapOnly && !swapAllowedPairs.has(metric.id + "|" + frame.id)) continue;
      if (frameAvoidMetrics(frame.id, domain).has(metric.id)) continue;
      if (scopeFrameId && frame.id !== scopeFrameId) continue;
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
        const groups = new Map();
        for (const [name, iso3, emoji, value] of ds.rows) {
          if (!cityMeetsPopulation(iso3, name)) continue;
          const idn = cityIdentity(iso3, name);
          if (!test(iso3, idn.key)) continue;
          if (!groups.has(idn.key)) groups.set(idn.key, []);
          groups.get(idn.key).push({ name: cityRegistry.get(idn.key)?.name || idn.ident, iso3, emoji: emoji || countryByIso.get(iso3)?.emoji || "", value, raw: name });
        }
        for (const [key, rows] of groups) {
          if (rows.length > 1) {
            const vals = new Set(rows.map(r => r.value));
            if (vals.size > 1 && !collisionSeen.has(metric.id + "|" + key)) {
              collisionSeen.add(metric.id + "|" + key);
              cityCollisions.push({ metric: metric.id, key, spellings: [...new Set(rows.map(r => r.raw))], values: [...vals], kept: rows[0].raw });
            }
          }
          const canonicalSpelling = rows.find(r => r.raw === rows[0].name);
          const winner = canonicalSpelling || rows.reduce((best, r) => (r.raw.length > best.raw.length ? r : best), rows[0]);
          rawEntries.push({
            iso3: winner.iso3,
            name: winner.name,
            emoji: winner.emoji,
            value: winner.value,
            aliases: (cityRegistry.get(key) ? cityAliasesFor(cityRegistry.get(key)) : []),
          });
        }
      }
      // FIX 4: geographic/language/club grouping frames must honestly cover
      // multiple countries. Drop any framed candidate whose eligible cities come
      // from 1-2 countries while the frame claims a broad group (e.g. a 6-city
      // "French-speaking countries" slice of an Anglo-only dataset).
      if (domain === "city") {
        const groupings = cityFrameGroupings(frame.id);
        if (groupings.length) {
          const distinctCountries = new Set(rawEntries.map(e => e.iso3)).size;
          if (!groupingCoverageOk(distinctCountries, groupings)) continue;
        }
      }
      if (rawEntries.length < minEligibleFor(domain) || rawEntries.length > MAX_ELIGIBLE) continue;
      // Natural frames must disinclude the metric's base #1 answer, so a frame
      // never republishes the same #1 puzzle. Frameless worldwide is the base,
      // data-derived scope frames are mandatory, and featured pairs are curated
      // size slices that intentionally reuse the base metric.
      const isBaseFrame = !!frame.frameless || (dataScoped && frame.id === scopeFrameId);
      const isFeatured = featuredPairs.has(metric.id + "|" + frame.id);
      if (!isBaseFrame && !isFeatured && disincludeTop.size) {
        const frameIds = new Set(rawEntries.map(e => e.iso3 + "|" + normalizeText(e.name)));
        if ([...disincludeTop].some(id => frameIds.has(id))) continue;
      }
      const cand = candidateEligible(domain, metric, frame, rawEntries);
      if (!cand) continue;
      // Frames that produce the same set for the same metric are duplicate prompts.
      // Prefer in-usa when it is present, otherwise the earliest configured frame.
      const existing = perSignature.get(cand.signature);
      const prefer = c => (c.frameId === "in-usa" ? -1 : 0);
      if (!existing || prefer(cand) < prefer(existing)) perSignature.set(cand.signature, cand);
    }
    let metricCands = [...perSignature.values()];
    // FIX 3: prefer framed candidates whose #1 differs from the base universe's #1.
    // Base universe = the mandatory scope candidate (FIX 2) or the frameless
    // worldwide candidate. Among the framed candidates, if any have a #1 answer
    // other than the base #1, drop the framed candidates that keep the base #1.
    // Frameless candidates (worldwide prompts) always stay; featured pairs are
    // never dropped by this rule.
    const baseFrameId = scopeFrameId || (domain === "country" ? "all-countries" : "cities");
    const baseTop = metricBaseTop(domain, metric, ds, scopeFrameId);
    baseTopByMetric.set(domain + "|" + metric.id, [...baseTop]);
    if (baseTop.size) {
      const framed = metricCands.filter(c => c.frameId !== baseFrameId);
      const excludes = framed.filter(c => !c.answers.some(a => a[4] === 1 && baseTop.has(answerIdentity(a))));
      const keeps = framed.filter(c => !excludes.includes(c));
      const featuredKeeps = keeps.filter(c => c.featured);
      if (excludes.length) {
        metricCands = metricCands.filter(c => c.frameId === baseFrameId || excludes.includes(c) || featuredKeeps.includes(c));
      }
    }
    out.push(...metricCands);
    diagnostics.push({ metricId: metric.id, scopeFrameId: scopeFrameId || "", count: metricCands.length, frames: metricCands.map(c => c.frameId + ":" + c.eligible) });
  }
  return { candidates: out, diagnostics, baseTopByMetric };
}

// ---------------------------------------------------------------------------
// Scheduler: independent per domain. Randomised greedy with deterministic seed.
// ---------------------------------------------------------------------------
function metricCandidateCounts(candidates) {
  const counts = new Map();
  for (const c of candidates) counts.set(c.metricId, (counts.get(c.metricId) || 0) + 1);
  return counts;
}

function scheduleDomain(candidates, perDay, seed, label, { minSensitive = 0, maxSensitive = perDay, scarcity = false, pinned = [] } = {}) {
  if (minSensitive > perDay) throw new Error(`${label}: minSensitive ${minSensitive} exceeds perDay ${perDay}`);
  const candidateCounts = scarcity ? metricCandidateCounts(candidates) : null;
  for (let attempt = 0; attempt < 4000; attempt++) {
    const rng = mulberry32(seed + attempt * 104729);
    const lastMetric = new Map();
    const lastFrame = new Map();
    const usageMetric = new Map();
    const usageFrame = new Map();
    const usedPairs = new Set();
    const usedTopSigs = new Set();
    const plan = [];
    let ok = true;
    // Seed scheduling state from already-published days. Their prompts stay
    // verbatim; future days must still respect pairs, cooldowns and top-3 sets.
    for (let i = 0; i < pinned.length; i++) {
      const day = i + 1;
      for (const pick of pinned[i]) {
        usedPairs.add(pick.pairKey);
        usedTopSigs.add(pick.metricId + "|" + pick.topSignature);
        usageMetric.set(pick.metricId, (usageMetric.get(pick.metricId) || 0) + 1);
        usageFrame.set(pick.frameId, (usageFrame.get(pick.frameId) || 0) + 1);
        lastMetric.set(pick.metricId, day);
        lastFrame.set(pick.frameId, day);
      }
      plan.push(pinned[i]);
    }
    for (let day = pinned.length + 1; day <= DAY_COUNT && ok; day++) {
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
          !usedTopSigs.has(c.metricId + "|" + c.topSignature) &&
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
          // Scarce metrics (e.g. a sparse dataset pinned to a single honest frame)
          // get a strong boost so they are not left out of the 30-day schedule.
          const scarcityBoost = candidateCounts && (candidateCounts.get(c.metricId) || 0) <= 1 ? 10 : 1;
          return base * scarcityBoost * frameBoost * featuredBoost * (c.metric.weight || 1) * (c.frame.weight || 1) * (c.metric.sensitive ? SENSITIVE_BOOST : 1);
        });
        const pick = pickWeighted(pool, weights, rng);
        chosen.push(pick);
        framesToday.add(pick.frameId);
        metricsToday.add(pick.metricId);
        if (pick.metric.sensitive) sensitiveToday += 1;
        usedPairs.add(pick.pairKey);
        usedTopSigs.add(pick.metricId + "|" + pick.topSignature);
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
// Curated per-day swaps (content/schedule-swaps.json)
// ---------------------------------------------------------------------------
// The scheduler is deterministic; a swap replaces one generated prompt with
// another valid candidate (same domain) on a chosen date. The result is still
// checked against the same rules the tests enforce.
function makePrompt(date, idx, c) {
  return {
    id: `${date}-${idx + 1}`,
    domain: c.domain,
    title: c.title,
    topic: c.topic,
    question: c.question,
    frameless: !!c.frame.frameless,
    frame: {
      id: c.frame.id,
      label: c.frame.label,
      articleNoun: c.frame.articleNoun,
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
  };
}

function validateSwappedSchedule(days) {
  const metricDays = new Map();
  const frameDays = new Map();
  const pairs = new Set();
  const topSeen = new Map();
  const variantKey = p => p.variant || "standard";
  for (const day of days) {
    const country = day.prompts.filter(p => p.domain === "country").length;
    const city = day.prompts.filter(p => p.domain === "city").length;
    const expectedCountry = day.date <= FROZEN_THROUGH ? 4 : COUNTRY_PER_DAY;
    const expectedCity = day.date <= FROZEN_THROUGH ? 3 : CITY_PER_DAY;
    if (day.prompts.length !== 7 || country !== expectedCountry || city !== expectedCity) {
      throw new Error(`swapped day ${day.date} must stay ${expectedCountry} country + ${expectedCity} city`);
    }
    const metrics = new Set(day.prompts.map(p => p.metric.id + "|" + variantKey(p)));
    const frames = new Set(day.prompts.map(p => p.frame.id + "|" + variantKey(p)));
    if (metrics.size !== 7) throw new Error(`swapped day ${day.date} repeats a metric`);
    if (frames.size !== 7) throw new Error(`swapped day ${day.date} repeats a frame`);
    const sensCountry = day.prompts.filter(p => p.metric.sensitive && p.domain === "country").length;
    const sensAll = day.prompts.filter(p => p.metric.sensitive).length;
    if (sensCountry < 2 || sensCountry > 3) throw new Error(`swapped day ${day.date} has ${sensCountry} sensitive country prompts`);
    if (sensAll < 2) throw new Error(`swapped day ${day.date} has fewer than 2 sensitive prompts`);
    for (const p of day.prompts) {
      const pair = `${p.domain}|${p.metric.id}|${p.frame.id}|${variantKey(p)}`;
      if (pairs.has(pair)) throw new Error(`swap repeats pair ${pair}`);
      pairs.add(pair);
      const mk = p.domain + "|" + p.metric.id;
      const fk = p.domain + "|" + p.frame.id;
      if (metricDays.has(mk) && metricDays.get(mk) !== day.day && day.day - metricDays.get(mk) < METRIC_GAP) throw new Error(`swap reuses ${mk} too soon (day ${metricDays.get(mk)} -> ${day.day})`);
      if (frameDays.has(fk) && frameDays.get(fk) !== day.day && day.day - frameDays.get(fk) < FRAME_GAP) throw new Error(`swap reuses ${fk} too soon (day ${frameDays.get(fk)} -> ${day.day})`);
      metricDays.set(mk, day.day);
      frameDays.set(fk, day.day);
      if (!p.frameless) {
        const sig = p.domain + "|" + p.metric.id + "|" + p.answers.slice(0, 3).map(a => a[1] + "|" + normalizeText(a[0])).join(",");
        if (topSeen.has(sig)) throw new Error(`swap repeats top 3 for ${p.metric.id} (${topSeen.get(sig)} and ${day.date})`);
        topSeen.set(sig, day.date);
      }
    }
  }
}

function lowerFirstTitle(title) {
  const s = String(title || "");
  if (/^[A-Z0-9]{2,}/.test(s)) return s;
  return s ? s[0].toLowerCase() + s.slice(1) : s;
}

function rescorePrompt(prompt) {
  const answers = Array.isArray(prompt.answers) ? prompt.answers : [];
  const total = answers.length;
  const uniqueTop = answers.filter(a => a[4] === 1).length === 1;
  return {
    ...prompt,
    answers: answers.map(a => {
      const t = tierForRank(a[4], uniqueTop, total);
      return [a[0], a[1], a[2], a[3], a[4], t.points, t.tierIdx, a[7] || []];
    }),
  };
}

// Trim a frozen city prompt to the >=1M population universe and re-rank it.
function refreshCountryAliases(prompt) {
  if (prompt.domain !== "country") return prompt;
  return {
    ...prompt,
    answers: prompt.answers.map(a => [a[0], a[1], a[2], a[3], a[4], a[5], a[6], countryAnswerAliases(a[1])]),
  };
}

function filterCityPrompt(prompt) {
  if (prompt.domain !== "city") return prompt;
  const kept = prompt.answers.filter(a => cityMeetsPopulation(a[1], a[0]));
  if (kept.length === prompt.answers.length) return prompt;
  const entries = kept.map(a => ({ iso3: a[1], name: a[0], emoji: a[2], value: a[3], aliases: a[7] || [] }));
  const ranked = rankEntries(entries, prompt.metric.direction);
  const total = ranked.length;
  const uniqueTop = ranked.filter(e => e.rank === 1).length === 1;
  const answers = ranked.map(e => {
    const t = tierForRank(e.rank, uniqueTop, total);
    return [e.name, e.iso3, e.emoji, e.value, e.rank, t.points, t.tierIdx, e.aliases || []];
  });
  return { ...prompt, eligible: total, answers };
}

// "Lowest" category: reverse the direction on a normally-high metric so the
// lowest value leads (used for price-to-income alongside the highest prompt).
function lowestPrompt(prompt, askText) {
  const sortable = prompt.answers.map(a => ({ a }));
  sortable.sort((x, y) => Number(x.a[3]) - Number(y.a[3]) ||
    (x.a[1] + "|" + normalizeText(x.a[0])).localeCompare(y.a[1] + "|" + normalizeText(y.a[0])));
  let prevVal = null;
  let prevRank = 0;
  const ranked = sortable.map((e, i) => {
    let rank;
    if (i > 0 && Number(e.a[3]) === prevVal) rank = prevRank;
    else { rank = i + 1; prevRank = rank; prevVal = Number(e.a[3]); }
    return { a: e.a, rank };
  });
  const n = ranked.length;
  const uniqueTop = ranked.filter(x => x.rank === 1).length === 1;
  const answers = ranked.map(({ a, rank }) => {
    const t = tierForRank(rank, uniqueTop, n);
    return [a[0], a[1], a[2], a[3], rank, t.points, t.tierIdx, a[7] || []];
  });
  const ask = askText || `the lowest ${lowerFirstTitle(prompt.metric.title)}`;
  const deep = `${ask} go deeper`;
  return {
    ...prompt,
    variant: "lowest",
    baseCategory: prompt.metric.category,
    title: `Name ${prompt.frame.articleNoun} with ${ask}.`,
    topic: `${prompt.metric.title} in ${prompt.frame.label} (lowest)`,
    question: `${sentenceCase(deep)}.`,
    eligible: n,
    answers,
    metric: { ...prompt.metric, direction: "low", category: "Lowest", deep },
  };
}

function buildLowestCandidate(metricId, frameId, askOverride) {
  const mcfg = [...(metricsCfg.country || []), ...(metricsCfg.city || [])].find(m => m.id === metricId);
  if (!mcfg) throw new Error(`curated lowest: unknown metric ${metricId}`);
  const ds = datasets[metricId];
  if (!ds) throw new Error(`curated lowest: missing dataset ${metricId}`);
  const domain = ds.domain;
  const frameDefs = domain === "country" ? countryFrameDefs : cityFrameDefs;
  const frame = frameDefs.get(frameId);
  if (!frame) throw new Error(`curated lowest: unknown frame ${frameId}`);
  const rawEntries = [];
  if (domain === "country") {
    const members = countryFrameMembers(frameId);
    for (const [iso3, value] of ds.rows) {
      if (!members.has(iso3)) continue;
      const c = countryByIso.get(iso3);
      if (!c) continue;
      rawEntries.push({ iso3, name: c.name, emoji: c.emoji, value, aliases: countryAnswerAliases(iso3) });
    }
  } else {
    const test = cityFrameTest(frameId);
    const groups = new Map();
    for (const [name, iso3, emoji, value] of ds.rows) {
      if (!cityMeetsPopulation(iso3, name)) continue;
      const idn = cityIdentity(iso3, name);
      if (!test(iso3, idn.key)) continue;
      if (!groups.has(idn.key)) groups.set(idn.key, []);
      groups.get(idn.key).push({ name: cityRegistry.get(idn.key)?.name || idn.ident, iso3, emoji: emoji || countryByIso.get(iso3)?.emoji || "", value, raw: name });
    }
    for (const [key, rows] of groups) {
      const canonicalSpelling = rows.find(r => r.raw === rows[0].name);
      const winner = canonicalSpelling || rows.reduce((best, r) => (r.raw.length > best.raw.length ? r : best), rows[0]);
      rawEntries.push({
        iso3: winner.iso3, name: winner.name, emoji: winner.emoji, value: winner.value,
        aliases: cityRegistry.get(key) ? cityAliasesFor(cityRegistry.get(key)) : [],
      });
    }
  }
  const sorted = rawEntries.slice().sort((a, b) => (a.value - b.value) || (a.iso3 + "|" + a.name).localeCompare(b.iso3 + "|" + b.name));
  const n = sorted.length;
  if (n < minEligibleFor(domain) || n > MAX_ELIGIBLE) throw new Error(`curated lowest: ${metricId}|${frameId} has ${n} eligible answers`);
  let prevVal = null, prevRank = 0;
  const ranked = sorted.map((e, i) => {
    let rank;
    if (i > 0 && e.value === prevVal) rank = prevRank;
    else { rank = i + 1; prevRank = rank; prevVal = e.value; }
    return { ...e, rank };
  });
  const uniqueTop = ranked.filter(e => e.rank === 1).length === 1;
  if (ranked.filter(e => e.rank === 1).length > 3) throw new Error(`curated lowest: ${metricId}|${frameId} top tie too wide`);
  if (new Set(ranked.map(e => e.value)).size < Math.min(5, n)) throw new Error(`curated lowest: ${metricId}|${frameId} too few distinct values`);
  const answers = ranked.map(e => {
    const t = tierForRank(e.rank, uniqueTop, n);
    return [e.name, e.iso3, e.emoji, e.value, e.rank, t.points, t.tierIdx, e.aliases || []];
  });
  const ask = askOverride || "the lowest " + lowerFirstTitle(mcfg.title);
  const phrase = /^(with|where|that) /.test(ask) ? ask : "with " + ask;
  const deep = "The closer your answer is to #1, the farther you travel";
  const metric = {
    id: mcfg.id, title: mcfg.title, stat: ds.stat, unit: ds.unit, year: ds.year,
    source: ds.src, sourceUrl: ds.url, caveat: ds.caveat || "", decimals: ds.dec,
    direction: "low", deep, category: "Lowest", sensitive: !!mcfg.sensitive,
  };
  const fobj = {
    id: frame.id, label: frame.label, articleNoun: frame.articleNoun, rule: frame.rule,
    ruleShort: frame.ruleShort, frameless: !!frame.frameless, tooltip: frame.tooltip || "",
    term: frame.term || "", source: frame.source, sourceUrl: frame.sourceUrl,
  };
  return {
    domain, metric, frame: fobj, eligible: n, answers,
    title: promptTitle(frame.articleNoun, { phrase }), topic: `${mcfg.title} in ${frame.label} (lowest)`, question: `${sentenceCase(deep)}.`,
    variant: "lowest", baseCategory: mcfg.category || "Other",
  };
}

function applySwaps(days, countryResult, cityResult) {
  const swaps = (swapsCfg.swaps || []);
  if (!swaps.length) return;
  const byMetricFrame = new Map();
  for (const c of [...countryResult.candidates, ...cityResult.candidates]) {
    const key = c.metricId + "|" + c.frameId;
    if (!byMetricFrame.has(key)) byMetricFrame.set(key, c);
  }
  const framesFor = metricId => [...new Set([...countryResult.candidates, ...cityResult.candidates].filter(c => c.metricId === metricId).map(c => c.frameId))];
  const byDate = new Map(days.map(d => [d.date, d]));
  for (const s of swaps) {
    // Frozen days already contain their published swaps verbatim.
    if (s.date <= FROZEN_THROUGH) continue;
    const day = byDate.get(s.date);
    if (!day) throw new Error(`schedule-swaps: unknown date ${s.date}`);
    const idx = day.prompts.findIndex(p => p.metric.id === s.out.metric && (!s.out.frame || p.frame.id === s.out.frame));
    if (idx < 0) throw new Error(`schedule-swaps: ${s.date} has no ${s.out.metric}${s.out.frame ? "|" + s.out.frame : ""}`);
    const cand = s.in.direction === "low"
      ? buildLowestCandidate(s.in.metric, s.in.frame, s.in.ask)
      : byMetricFrame.get(s.in.metric + "|" + s.in.frame);
    if (!cand) throw new Error(`schedule-swaps: no candidate ${s.in.metric}|${s.in.frame}; available: ${framesFor(s.in.metric).join(", ")}`);
    if (cand.domain !== day.prompts[idx].domain) throw new Error(`schedule-swaps: ${s.in.metric} is ${cand.domain}, cannot replace ${day.prompts[idx].domain}`);
    const swappedPrompt = makePrompt(day.date, idx, cand);
    if (cand.variant) {
      swappedPrompt.variant = cand.variant;
      swappedPrompt.baseCategory = cand.baseCategory;
    }
    day.prompts[idx] = swappedPrompt;
    console.log(`swap ${s.date}: ${s.out.metric}${s.out.frame ? "|" + s.out.frame : ""} -> ${s.in.metric}|${s.in.frame}`);
  }
  validateSwappedSchedule(days);
}

// Replace any already-published prompt that no longer satisfies the current
// rules (city prompts below 36 eligible answers, or retired frames such as
// microstates). The rest of each frozen day stays untouched.
function repairLegacyPrompts(days, countryResult, cityResult) {
  const byDomain = {
    country: countryResult.candidates.filter(c => !c.swapOnly),
    city: cityResult.candidates.filter(c => !c.swapOnly),
  };
  for (const day of days) {
    for (let idx = 0; idx < day.prompts.length; idx++) {
      const p = day.prompts[idx];
      const defs = p.domain === "country" ? countryFrameDefs : cityFrameDefs;
      if (p.eligible >= minEligibleFor(p.domain) && defs.has(p.frame.id)) continue;
      const sameDayMetrics = new Set(day.prompts.filter((_, i) => i !== idx).map(x => x.metric.id));
      const sameDayFrames = new Set(day.prompts.filter((_, i) => i !== idx).map(x => x.frame.id));
      const usedPairs = new Set();
      const otherPrompts = [];
      for (const d of days) {
        for (let j = 0; j < d.prompts.length; j++) {
          if (d.date === day.date && j === idx) continue;
          const q = d.prompts[j];
          otherPrompts.push({ day: d.day, p: q });
          usedPairs.add(q.metric.id + "|" + q.frame.id);
        }
      }
      const valid = byDomain[p.domain].filter(c => {
        if (sameDayMetrics.has(c.metricId) || sameDayFrames.has(c.frameId)) return false;
        if (usedPairs.has(c.pairKey)) return false;
        for (const o of otherPrompts) {
          const gap = Math.abs(o.day - day.day);
          if (o.p.metric.id === c.metricId && gap < METRIC_GAP) return false;
          if (o.p.frame.id === c.frameId && gap < FRAME_GAP) return false;
          if (!o.p.frameless && o.p.metric.id === c.metricId &&
              o.p.answers.slice(0, 3).map(a => a[1] + "|" + normalizeText(a[0])).join("|") === c.topSignature) return false;
        }
        const sensCountry = day.prompts.filter((x, i) => i !== idx && x.metric.sensitive && x.domain === "country").length +
          (c.metric.sensitive && c.domain === "country" ? 1 : 0);
        const sensAll = day.prompts.filter((x, i) => i !== idx && x.metric.sensitive).length +
          (c.metric.sensitive ? 1 : 0);
        if (sensCountry < 2 || sensCountry > 3 || sensAll < 2) return false;
        return true;
      }).sort((a, b) => (a.metricId + "|" + a.frameId).localeCompare(b.metricId + "|" + b.frameId));
      if (!valid.length) throw new Error(`no valid replacement for ${p.id} (${p.metric.id}|${p.frame.id})`);
      const pick = valid[(day.day * 7 + idx) % valid.length];
      console.log(`repair ${day.date} #${idx + 1}: ${p.metric.id}|${p.frame.id} (${p.eligible}) -> ${pick.metricId}|${pick.frameId} (${pick.eligible})`);
      day.prompts[idx] = makePrompt(day.date, idx, pick);
    }
  }
  validateSwappedSchedule(days);
}

// ---------------------------------------------------------------------------
// Build days
// ---------------------------------------------------------------------------
// Updated datasets keep the previous rows only for deterministic scheduling.
// The published prompt itself always uses the current data.
function refreshUpdatedCountryData(days) {
  for (const day of days) {
    if (day.date <= FROZEN_THROUGH) continue;
    for (let i = 0; i < day.prompts.length; i++) {
      const p = day.prompts[i];
      const ds = datasets[p.metric.id];
      if (p.domain !== "country" || !ds?.scheduleRows || p.variant) continue;
      const members = countryFrameMembers(p.frame.id);
      const entries = [];
      for (const [iso3, value] of ds.rows) {
        const c = countryByIso.get(iso3);
        if (c && members.has(iso3)) entries.push({ iso3, name: c.name, emoji: c.emoji, value, aliases: countryAnswerAliases(iso3) });
      }
      const ranked = rankEntries(entries, p.metric.direction);
      const uniqueTop = ranked.filter(e => e.rank === 1).length === 1;
      const answers = ranked.map(e => {
        const { tierIdx, points } = scoreForRank(e.rank, uniqueTop, ranked.length);
        return [e.name, e.iso3, e.emoji, e.value, e.rank, points, tierIdx, e.aliases];
      });
      day.prompts[i] = {
        ...p,
        metric: { ...p.metric, stat: ds.stat, unit: ds.unit, year: ds.year, source: ds.src, sourceUrl: ds.url, caveat: ds.caveat || "", decimals: ds.dec },
        eligible: answers.length,
        answers,
      };
    }
  }
}

// Refresh only the wording of archived prompts. Keep their answers, ranks and scores.
const ARCHIVED_LOWEST_PHRASES = {
  "city-price-to-income": "with the most affordable homes",
  "eiu-democracy-2024": "with the weakest democracy",
};
function refreshArchivedWording(days) {
  for (const day of days) {
    if (day.date > FROZEN_THROUGH) continue;
    for (const p of day.prompts) {
      const m = (metricsCfg[p.domain] || []).find(x => x.id === p.metric.id);
      if (!m?.phrase) continue;
      const defs = p.domain === "country" ? countryFrameDefs : cityFrameDefs;
      const f = defs.get(p.frame.id);
      if (f) {
        p.frame = { ...p.frame, label: f.label, articleNoun: f.articleNoun, tooltip: f.tooltip || "", term: f.term || "" };
      }
      const lowest = p.variant === "lowest";
      const phrase = lowest ? ARCHIVED_LOWEST_PHRASES[m.id] : m.phrase;
      if (!phrase) continue;
      const deep = lowest ? "The closer your answer is to #1, the farther you travel" : m.deep;
      p.title = promptTitle(p.frame.articleNoun, { phrase });
      p.topic = m.title + " in " + p.frame.label + (lowest ? " (lowest)" : "");
      p.question = sentenceCase(deep) + ".";
      p.metric = { ...p.metric, title: m.title, deep };
    }
  }
}

function buildAll() {
  const countryResult = buildCandidatesForDomain("country");
  const cityResult = buildCandidatesForDomain("city");

  console.log("Country metric candidates:", countryResult.candidates.length);
  for (const d of countryResult.diagnostics) console.log(` country ${d.metricId}: ${d.count} (${d.frames.slice(0, 6).join(", ")}${d.frames.length > 6 ? ", …" : ""})`);
  console.log("City metric candidates:", cityResult.candidates.length);
  for (const d of cityResult.diagnostics) console.log(` city ${d.metricId}: ${d.count} (${d.frames.slice(0, 8).join(", ")}${d.frames.length > 8 ? ", …" : ""})`);

  const scoped = [...countryResult.diagnostics, ...cityResult.diagnostics].filter(d => d.scopeFrameId);
  console.log("Partial-scope metrics (FIX 2):");
  for (const d of scoped) console.log(`  ${d.metricId} -> mandatory frame ${d.scopeFrameId}`);
  console.log("City collision summary (FIX 1): " + cityCollisions.length + " within-metric collisions");
  for (const c of cityCollisions.slice(0, 20)) console.log(`  ${c.metric} ${c.key}: spellings [${c.spellings.length}] ${c.spellings.join(" | ")} values ${c.values.join(" vs ")} -> kept ${c.kept}`);
  console.log("Canonical cities in registry:", cityRegistry.size);

  // Published days are pinned verbatim and seed the scheduler so future days
  // cannot collide with their pairs, cooldowns or top-3 sets.
  const frozenDays = [];
  for (let i = 0; i < DAY_COUNT; i++) {
    const date = addDays(START_DATE, i);
    if (date > FROZEN_THROUGH) break;
    const file = path.join(root, "src", "data", "days", `${date}.json`);
    if (!fs.existsSync(file)) break;
    frozenDays.push(JSON.parse(fs.readFileSync(file, "utf8")));
  }
  // Published days carry frozen ranks/values: trim cities below 1M population,
  // re-score against current tier cutoffs, then repair any prompt that no
  // longer meets the current minimums before seeding the scheduler.
  for (const day of frozenDays) {
    day.prompts = day.prompts.map(filterCityPrompt).map(refreshCountryAliases).map(rescorePrompt);
  }
  repairLegacyPrompts(frozenDays, countryResult, cityResult);
  const pinnedFor = domain => frozenDays.map(d => d.prompts
    .filter(p => p.domain === domain)
    .map(p => ({
      metricId: p.metric.id,
      frameId: p.frame.id,
      pairKey: p.metric.id + "|" + p.frame.id,
      metric: { sensitive: !!p.metric.sensitive },
      topSignature: p.answers.slice(0, 3).map(a => a[1] + "|" + normalizeText(a[0])).join("|"),
    })));

  const scheduleCandidates = {
    country: countryResult.candidates.filter(c => !c.swapOnly),
    city: cityResult.candidates.filter(c => !c.swapOnly),
  };
  const countryPlan = scheduleDomain(scheduleCandidates.country, COUNTRY_PER_DAY, SCHEDULE_SEED, "country", { minSensitive: SENSITIVE_PER_DAY, maxSensitive: SENSITIVE_PER_DAY + 1, pinned: pinnedFor("country") });
  const cityPlan = scheduleDomain(scheduleCandidates.city, CITY_PER_DAY, SCHEDULE_SEED + 99991, "city", { scarcity: true, pinned: pinnedFor("city") });

  const days = [];
  for (let i = 0; i < DAY_COUNT; i++) {
    const date = addDays(START_DATE, i);
    const dayNo = i + 1;
    if (i < frozenDays.length) {
      days.push(frozenDays[i]);
      continue;
    }
    const picked = [...countryPlan[i], ...cityPlan[i]];
    const rng = mulberry32(SCHEDULE_SEED + 7777 + dayNo * 31);
    for (let j = picked.length - 1; j > 0; j--) {
      const k = Math.floor(rng() * (j + 1));
      [picked[j], picked[k]] = [picked[k], picked[j]];
    }
    const prompts = picked.map((c, idx) => makePrompt(date, idx, c));
    days.push({
      day: dayNo,
      date,
      rankdCommit: catalog.source.commit,
      tiers: TIERS,
      prompts,
    });
  }
  applySwaps(days, countryResult, cityResult);
  refreshUpdatedCountryData(days);
  refreshArchivedWording(days);
  validateSwappedSchedule(days);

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
    countries: countries.map(c => [c.name, c.iso3, c.emoji || "", countryAnswerAliases(c.iso3)]),
    cities: [...cityRegistry.values()]
      .map(e => [e.name, e.iso3, e.emoji, cityAliasesFor(e)])
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])),
  };

  // Per-metric base tables (FIX 4 rejection messages): every canonical place a
  // metric's table covers, so the client can tell "in the metric but outside the
  // frame" from "missing from this metric's table entirely". Cities are keyed
  // "ISO3|name" (name = canonical display name, matching places.json); countries
  // are keyed by ISO3 alone. Stored once per metric, not per prompt, to keep day
  // JSONs light.
  const baseTables = { city: {}, country: {} };
  for (const mcfg of [...(metricsCfg.country || []), ...(metricsCfg.city || [])]) {
    const ds = datasets[mcfg.id];
    if (!ds) continue;
    if (ds.domain === "city") {
      const set = new Set();
      for (const [name, iso3] of ds.rows) {
        if (!cityMeetsPopulation(iso3, name)) continue;
        const idn = cityIdentity(iso3, name);
        const display = cityRegistry.get(idn.key)?.name || idn.ident;
        set.add(iso3 + "|" + display);
      }
      baseTables.city[mcfg.id] = [...set].sort();
    } else {
      const set = new Set();
      for (const [iso3] of ds.rows) if (countryByIso.has(iso3)) set.add(iso3);
      baseTables.country[mcfg.id] = [...set].sort();
    }
  }

  return { days, schedule, sources, places, baseTables, countryResult, cityResult };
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
files.push({ rel: "src/data/base-tables.json", content: JSON.stringify(built.baseTables) + "\n" });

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

// FIX 3 stats: framed prompts that keep vs change the base (frameless/scope) #1.
const baseTopByMetric = new Map([...built.countryResult.baseTopByMetric, ...built.cityResult.baseTopByMetric]);
function frameStats(days) {
  let framed = 0, differ = 0;
  for (const d of days) {
    for (const p of d.prompts) {
      if (p.frameless || (p.frame && p.frame.frameless)) continue;
      framed++;
      const baseTop = new Set(baseTopByMetric.get(p.domain + "|" + p.metric.id) || []);
      const topId = p.answers.filter(a => a[4] === 1).map(a => a[1] + "|" + normalizeText(a[0]));
      if (topId.some(id => !baseTop.has(id))) differ++;
    }
  }
  return { framed, differ };
}
let before = null;
try {
  const oldDays = [];
  for (const d of built.days) {
    const raw = execFileSync("git", ["show", "HEAD:src/data/days/" + d.date + ".json"], { encoding: "utf8" });
    oldDays.push(JSON.parse(raw));
  }
  before = frameStats(oldDays);
} catch {
  before = null;
}
const after = frameStats(built.days);
console.log(`\nFIX 3 framed-prompt stats (framed total / #1 differs from base #1): before ${before ? before.framed + " / " + before.differ : "n/a"} · after ${after.framed} / ${after.differ}`);
