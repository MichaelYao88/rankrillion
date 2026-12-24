// Pure game rules shared by the browser app and tests.

export const TIERS = [
  { id: "rankrillion", name: "One in a Rankrillion", glyph: "💎", points: 100, blurb: "The unique #1 answer.", icon: "./assets/art/tier-rankrillion.png", destImg: "./assets/art/dest-rankrillion.png", destName: "Bioluminescent Paradise Lagoon" },
  { id: "deepcut", name: "Deep Cut", glyph: "⛏️", points: 85, blurb: "Top ~1.5% (ranks 2–3 in a 196-country field).", icon: "./assets/art/tier-deepcut.png", destImg: "./assets/art/dest-deepcut.png", destName: "Hidden Canyon Temple" },
  { id: "ishowspeed", name: "IshowSpeed", subtitle: "Cultural Ambassador", glyph: "🎥", points: 60, blurb: "Top ~5% (ranks 4–9 in a 196-country field).", icon: "./assets/art/tier-ishowspeed.png", destImg: "./assets/art/dest-ishowspeed.png", destName: "Neon World-Tour Festival" },
  { id: "immigrant", name: "Immigrant", glyph: "🛂", points: 30, blurb: "Top ~10% (ranks 10–19 in a 196-country field).", icon: "./assets/art/tier-immigrant.png", destImg: "./assets/art/dest-immigrant.png", destName: "Harbor Metropolis" },
  { id: "tourist", name: "Tourist", glyph: "🧳", points: 15, blurb: "Top 50%, after Immigrant (ranks 20–98 in a 196-country field).", icon: "./assets/art/tier-tourist.png", destImg: "./assets/art/dest-tourist.png", destName: "Crowded Resort Beach" },
  { id: "npc", name: "NPC", glyph: "🧍", points: 10, blurb: "Not in the top 50% of the eligible field.", icon: "./assets/art/tier-npc.png", destImg: "./assets/art/dest-npc.png", destName: "Airport Parking Lot" },
];

export const TIER_BY_ID = new Map(TIERS.map(t => [t.id, t]));
export const MISS_GLYPH = "⬛";
export const PROMPT_LIMIT_MS = 45_000;
export const MAX_SCORE = 700;
export const BASELINE_FIELD = 196;

// The score is framed as distance traveled: 1 point = 100 km.
export const KM_PER_POINT = 100;
export const MAX_DISTANCE_KM = MAX_SCORE * KM_PER_POINT;

// Cumulative 7-round world zones spanning 0 -> 70,000 km across the 11-panel panorama.
// Zone borders align with the 5 transition panels between the 6 major scenes so
// players cross biomes as their cumulative score climbs across the 7 rounds.
export const CUMULATIVE_ZONES = [
  { stage: 1, tierId: "npc", transport: "walk", mode: "Walking", minKm: 0, maxKm: 10_000, destName: "Airport Parking Lot" },
  { stage: 2, tierId: "tourist", transport: "bike", mode: "Cycling", minKm: 10_000, maxKm: 22_000, destName: "Crowded Resort Beach" },
  { stage: 3, tierId: "immigrant", transport: "train", mode: "Train", minKm: 22_000, maxKm: 35_000, destName: "Harbor Metropolis" },
  { stage: 4, tierId: "ishowspeed", transport: "plane", mode: "Plane", minKm: 35_000, maxKm: 48_000, destName: "Neon World-Tour Festival" },
  { stage: 5, tierId: "deepcut", transport: "heli", mode: "Helicopter", minKm: 48_000, maxKm: 60_000, destName: "Hidden Canyon Temple" },
  { stage: 6, tierId: "rankrillion", transport: "rocket", mode: "Rocket", minKm: 60_000, maxKm: MAX_DISTANCE_KM, destName: "Bioluminescent Paradise Lagoon" },
];

export function zoneForCumulativeKm(km) {
  const clamped = Math.max(0, Math.min(MAX_DISTANCE_KM, Number(km) || 0));
  for (let i = CUMULATIVE_ZONES.length - 1; i >= 0; i--) {
    if (clamped >= CUMULATIVE_ZONES[i].minKm) return CUMULATIVE_ZONES[i];
  }
  return CUMULATIVE_ZONES[0];
}

export function panoramaFractionForKm(km) {
  const clamped = Math.max(0, Math.min(MAX_DISTANCE_KM, Number(km) || 0));
  return clamped / MAX_DISTANCE_KM;
}

// Smooth per-round travel duration in ms: ~2.2s for +1,000 km up to ~5.2s for +10,000 km.
export function journeyDurationMs(deltaKm) {
  const d = Math.max(0, Number(deltaKm) || 0);
  const t = Math.max(0, Math.min(1, (d - 1000) / 9000));
  return Math.round(2200 + t * 3000);
}

const VEHICLE_STAGE_BY_ID = new Map(CUMULATIVE_ZONES.map(z => [z.transport, z]));

const ROUND_VEHICLE_SPECS = {
  5: [
    { startFrac: 0, endFrac: 1, transport: "walk" },
  ],
  4: [
    { startFrac: 0, endFrac: 0.22, transport: "walk" },
    { startFrac: 0.22, endFrac: 1, transport: "bike" },
  ],
  3: [
    { startFrac: 0, endFrac: 0.14, transport: "walk" },
    { startFrac: 0.14, endFrac: 0.32, transport: "bike" },
    { startFrac: 0.32, endFrac: 1, transport: "train" },
  ],
  2: [
    { startFrac: 0, endFrac: 0.11, transport: "walk" },
    { startFrac: 0.11, endFrac: 0.28, transport: "train" },
    { startFrac: 0.28, endFrac: 1, transport: "plane" },
  ],
  1: [
    { startFrac: 0, endFrac: 0.09, transport: "walk" },
    { startFrac: 0.09, endFrac: 0.30, transport: "plane" },
    { startFrac: 0.30, endFrac: 1, transport: "heli" },
  ],
  0: [
    { startFrac: 0, endFrac: 0.08, transport: "walk" },
    { startFrac: 0.08, endFrac: 0.28, transport: "plane" },
    { startFrac: 0.28, endFrac: 1, transport: "rocket" },
  ],
};

// Per-round vehicle escalation timeline driven by the earned tier (tierIdx 0..5).
// Better rounds launch with a split-second walk before upgrading into faster vehicles.
export function roundVehicleTimeline(tierIdx, totalDurationMs) {
  const idx = Number.isInteger(tierIdx) ? Math.max(0, Math.min(5, tierIdx)) : 5;
  const fallbackMs = journeyDurationMs(distanceKm(TIERS[idx].points));
  const duration = Number.isFinite(Number(totalDurationMs)) && Number(totalDurationMs) > 0
    ? Number(totalDurationMs)
    : fallbackMs;
  const spec = ROUND_VEHICLE_SPECS[idx] || ROUND_VEHICLE_SPECS[5];
  return spec.map(seg => {
    const z = VEHICLE_STAGE_BY_ID.get(seg.transport) || CUMULATIVE_ZONES[0];
    return {
      stage: z.stage,
      transport: z.transport,
      mode: z.mode,
      sfx: "leg-" + z.stage,
      startFrac: seg.startFrac,
      endFrac: seg.endFrac,
      startMs: Math.round(seg.startFrac * duration),
      endMs: Math.round(seg.endFrac * duration),
    };
  });
}

export function vehicleAtTime(timeline, tMs) {
  if (!Array.isArray(timeline) || timeline.length === 0) {
    const z = CUMULATIVE_ZONES[0];
    return { stage: z.stage, transport: z.transport, mode: z.mode, sfx: "leg-1", startFrac: 0, endFrac: 1, startMs: 0, endMs: 0 };
  }
  const t = Math.max(0, Number(tMs) || 0);
  for (let i = timeline.length - 1; i >= 0; i--) {
    if (t >= timeline[i].startMs) return timeline[i];
  }
  return timeline[0];
}

// Sum cumulative distance (in km) for scored results strictly before upToExclusive.
export function cumulativeKm(results, upToExclusive = results?.length ?? 0) {
  if (!Array.isArray(results)) return 0;
  const end = Math.max(0, Math.min(results.length, upToExclusive));
  let pts = 0;
  for (let i = 0; i < end; i++) {
    const r = results[i];
    if (r && r.status === "scored") pts += Number(r.points) || 0;
  }
  return distanceKm(pts);
}


// Distance in km for a point total. Points are integers, so km is an integer.
export function distanceKm(points) {
  const p = Number(points);
  return Math.round((Number.isFinite(p) ? p : 0) * KM_PER_POINT);
}

// "10,000 km" (en-US thousands separators) or compact "10k km" / "8.5k km".
export function formatDistance(points, { compact = false } = {}) {
  const km = distanceKm(points);
  if (compact) {
    if (km < 1000) return `${km.toLocaleString("en-US")} km`;
    const thousands = km / 1000;
    const rounded = Math.round(thousands * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toLocaleString("en-US") : rounded.toFixed(1)}k km`;
  }
  return `${km.toLocaleString("en-US")} km`;
}

// Percentage cuts are anchored to the original 196-country ladder:
// unique #1 + ranks 2-3 Deep Cut (top 1.53%), ranks 4-9 IshowSpeed (top 4.59%),
// ranks 10-19 Immigrant (top 9.69%). Tourist covers the rest of the top 50%
// (ranks 20-98 in a 196-country field); anything worse than ceil(n/2) is NPC.
// Small fields keep at least one answer per tier where possible; large city fields scale up.
export function tierCutoffs(total) {
  const n = Math.max(0, Number(total) || 0);
  const pct = k => Math.ceil((n * k) / BASELINE_FIELD);
  const deep = Math.max(2, pct(3));
  const ishow = Math.max(deep + 1, pct(9));
  const immigrant = Math.max(ishow + 1, pct(19));
  const tourist = Math.max(immigrant + 1, Math.ceil(n / 2));
  return { deep, ishow, immigrant, tourist };
}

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

export function tierForRank(rank, uniqueTop, total = BASELINE_FIELD) {
  if (rank === 1 && uniqueTop) return { tierIdx: 0, points: 100, id: "rankrillion" };
  const cuts = tierCutoffs(total);
  if (rank <= cuts.deep) return { tierIdx: 1, points: 85, id: "deepcut" };
  if (rank <= cuts.ishow) return { tierIdx: 2, points: 60, id: "ishowspeed" };
  if (rank <= cuts.immigrant) return { tierIdx: 3, points: 30, id: "immigrant" };
  if (rank <= cuts.tourist) return { tierIdx: 4, points: 15, id: "tourist" };
  return { tierIdx: 5, points: 10, id: "npc" };
}

function keysForAnswer(name, aliases) {
  const keys = new Set();
  const add = value => {
    const k = normalizeText(value);
    if (!k) return;
    keys.add(k);
    if (k.startsWith("the ")) keys.add(k.slice(4));
  };
  add(name);
  add(baseCityName(name));
  for (const alias of aliases || []) {
    add(alias);
    add(baseCityName(alias));
  }
  return keys;
}

// Normalized Levenshtein distance between two normalized strings.
export function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = new Array(n + 1);
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

// Normalized similarity in [0,1]: 1 - levenshtein / max length.
export function similarity(a, b) {
  const x = normalizeText(a);
  const y = normalizeText(b);
  if (!x.length || !y.length) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

function knownPlaceKeys(places, domain) {
  if (!places) return null;
  const list = domain === "city" ? (places.cities || []) : (places.countries || []);
  const keys = new Set();
  for (const entry of list) {
    if (!Array.isArray(entry) || !entry[0]) continue;
    const add = value => {
      const k = normalizeText(value);
      if (k) keys.add(k);
      const b = normalizeText(baseCityName(value));
      if (b) keys.add(b);
    };
    add(entry[0]);
    for (const a of (entry[3] || [])) add(a);
  }
  return keys;
}

const FUZZY_MIN_LEN = 4;
const FUZZY_THRESHOLD = 0.8;
const FUZZY_EPSILON = 1e-6;

// Match a typed country/city against the prompt's eligible answers.
// Order: exact canonical name, exact alias, then (only when neither hits) a
// normalized-similarity fuzzy correction at >= 0.80. `places` is the optional
// autocomplete registry ({ countries, cities } with alias arrays) used so that
// a known-but-ineligible place is rejected rather than fuzzy-corrected.
// Returns { status: "ok", answerIndex, answer, corrected?, input? }
//       | { status: "ambiguous", matches } | { status: "none" } | { status: "empty" }.
export function matchAnswer(prompt, rawInput, places) {
  const raw = String(rawInput ?? "");
  const q = normalizeText(raw).replace(/^the\s+/, "");
  if (!q || !prompt || !Array.isArray(prompt.answers)) return { status: "empty" };

  const hits = [];
  for (let idx = 0; idx < prompt.answers.length; idx++) {
    const [name, iso3, , , , , , aliases] = prompt.answers[idx];
    if (keysForAnswer(name, aliases).has(q)) hits.push({ answerIndex: idx, iso3, name });
  }
  if (hits.length) {
    if (hits.length === 1) return { status: "ok", answerIndex: hits[0].answerIndex, answer: prompt.answers[hits[0].answerIndex], corrected: false, input: raw };
    // If every hit is the same display name, treat it as one match (some datasets repeat a row).
    const names = new Set(hits.map(h => normalizeText(h.name) + "|" + h.iso3));
    if (names.size === 1) return { status: "ok", answerIndex: hits[0].answerIndex, answer: prompt.answers[hits[0].answerIndex], corrected: false, input: raw };
    return { status: "ambiguous", matches: hits };
  }

  // Fuzzy stage: only for longer inputs.
  if (q.length < FUZZY_MIN_LEN) return { status: "none" };

  // If the typed text is exactly a known place in this domain (canonical name or
  // alias) it is NOT a typo of another eligible answer: reject, don't correct.
  const known = knownPlaceKeys(places, prompt.domain);
  if (known && known.has(q)) return { status: "none" };

  let best = [];
  let bestSim = -Infinity;
  for (let idx = 0; idx < prompt.answers.length; idx++) {
    const [name, iso3, , , , , , aliases] = prompt.answers[idx];
    const targets = [name, baseCityName(name)];
    for (const a of aliases || []) targets.push(a, baseCityName(a));
    let sim = 0;
    for (const t of targets) {
      const n = normalizeText(t);
      if (!n) continue;
      const s = 1 - levenshtein(n, q) / Math.max(n.length, q.length);
      if (s > sim) sim = s;
    }
    if (sim > bestSim + FUZZY_EPSILON) { bestSim = sim; best = [{ answerIndex: idx, iso3, name }]; }
    else if (sim >= bestSim - FUZZY_EPSILON) best.push({ answerIndex: idx, iso3, name });
  }
  if (bestSim < FUZZY_THRESHOLD) return { status: "none" };
  const uniq = [...new Map(best.map(h => [normalizeText(h.name) + "|" + h.iso3, h])).values()];
  if (uniq.length === 1) {
    return { status: "ok", answerIndex: uniq[0].answerIndex, answer: prompt.answers[uniq[0].answerIndex], corrected: true, input: raw, similarity: bestSim };
  }
  return { status: "ambiguous", matches: uniq };
}

// Determine an honest rejection message for a typed place that did not match the
// prompt's eligible answers. Returns a specific message string, or null when the
// input is not a known place (the caller then keeps the generic message).
//
//   * Known place that IS in the metric's base table but outside the frame:
//     "<Name> isn't <frame article noun>."  (e.g. "Tokyo isn't a European city.")
//   * Known place missing from the metric's base table entirely:
//     "<Name> isn't in this prompt's dataset — try another."
//
// `places` is the autocomplete registry ({ countries, cities } with alias
// arrays). `baseTables` is the optional per-metric base-table registry
// ({ city: { metricId: ["ISO3|name", ...] }, country: { metricId: ["ISO3", ...] } });
// when it is absent we never blame the frame and always use the dataset wording.
export function rejectionMessage(prompt, rawInput, places, baseTables) {
  const q = normalizeText(rawInput).replace(/^the\s+/, "");
  if (!q || !places || !prompt) return null;
  const domain = prompt.domain;
  const list = domain === "city" ? (places.cities || []) : (places.countries || []);
  // Collect every known entry that matches (name or alias). A display name can
  // exist in more than one country (e.g. "Hong Kong" under CHN and HKG), so we
  // must check base-table membership across all of them, not just the first.
  const matches = [];
  for (const entry of list) {
    if (!Array.isArray(entry) || !entry[0]) continue;
    const keys = new Set();
    const add = value => {
      const k = normalizeText(value);
      if (k) keys.add(k);
      const b = normalizeText(baseCityName(value));
      if (b) keys.add(b);
    };
    add(entry[0]);
    for (const a of entry[3] || []) add(a);
    if (keys.has(q)) matches.push({ name: entry[0], iso3: entry[1] });
  }
  if (!matches.length) return null;

  const name = matches[0].name;
  // Places removed by a "top N excluded" rule are in the metric's table (and
  // usually inside the frame), so say that instead of blaming the frame.
  const excluded = Array.isArray(prompt.excludedPlaces) ? prompt.excludedPlaces : [];
  const isExcluded = excluded.some(([exName, exIso]) => matches.some(m =>
    (m.iso3 === exIso && normalizeText(m.name) === normalizeText(exName))
    || (domain === "country" && normalizeText(m.name) === normalizeText(exName))));
  if (isExcluded) {
    const n = Number(prompt.excludedTop) || excluded.length;
    return `${name} is one of the top ${n} excluded from this prompt — try another.`;
  }
  const base = baseTables && baseTables[domain] && baseTables[domain][prompt.metric && prompt.metric.id];
  const inBase = base && matches.some(m => base.includes(domain === "city" ? `${m.iso3}|${m.name}` : m.iso3));
  if (inBase) {
    const frameless = prompt.frameless || (prompt.frame && prompt.frame.frameless);
    const articleNoun = prompt.frame && prompt.frame.articleNoun;
    // Only blame the frame when the prompt actually has a restrictive frame.
    if (!frameless && articleNoun) return `${name} isn't ${articleNoun}.`;
    return `${name} isn't eligible for this prompt — try another.`;
  }
  return `${name} isn't in this prompt's dataset — try another.`;
}

// Autocomplete suggestions for a prompt: only places that are actually eligible
// answers for THIS prompt (never the full registry). Matches the canonical
// display name and every alias by prefix (and by substring for 4+ chars),
// deduplicates, and returns the hits sorted alphabetically by display name so
// the metric ranking is never spoiled. `raw` is the typed text.
export function eligibleSuggestions(prompt, raw, limit = 6) {
  const q = normalizeText(raw);
  if (q.length < 2 || !prompt || !Array.isArray(prompt.answers)) return [];
  const seen = new Set();
  const hits = [];
  for (const a of prompt.answers) {
    if (!Array.isArray(a) || !a[0]) continue;
    const [name, iso3, emoji, , , , , aliases] = a;
    const keys = [name, baseCityName(name)];
    for (const alias of aliases || []) { keys.push(alias, baseCityName(alias)); }
    let matched = false;
    for (const key of keys) {
      const n = normalizeText(key);
      if (!n) continue;
      if (n.startsWith(q)) { matched = true; break; }
      if (q.length >= 4 && n.includes(q)) { matched = true; break; }
    }
    if (!matched) continue;
    const key = normalizeText(name) + "|" + iso3;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ name, iso3, emoji });
  }
  hits.sort((a, b) => a.name.localeCompare(b.name) || a.iso3.localeCompare(b.iso3));
  return hits.slice(0, limit);
}

export function scoreResults(results) {
  return (results || []).reduce((sum, r) => sum + (Number(r && r.points) || 0), 0);
}

export function tierOfResult(result, prompt) {
  if (!result || result.status !== "scored") return null;
  const tierIdx = Number.isInteger(result.tierIdx) ? result.tierIdx : 5;
  const id = result.tier || (prompt && prompt.tiers && prompt.tiers[tierIdx]);
  return TIER_BY_ID.get(id) || TIERS[tierIdx] || TIERS[TIERS.length - 1];
}

const PROTECTED_TOPIC_WORDS = new Set(["English", "Jewish", "Gini"]);
const PROTECTED_TOPIC_PHRASES = ["Human Development Index"];

function firstWordIsProtected(token, whole) {
  if (!token) return true;
  if (PROTECTED_TOPIC_WORDS.has(token)) return true;
  for (const word of PROTECTED_TOPIC_WORDS) {
    if (token.startsWith(word + "-")) return true;
  }
  if (PROTECTED_TOPIC_PHRASES.some(phrase => whole === phrase || whole.startsWith(phrase + " "))) return true;
  // All-uppercase acronyms (LGBT, GDP, KFC, CO₂) and tokens with digits (PM2.5).
  if (/[A-Z]/.test(token) && !/[a-z]/.test(token)) return true;
  if (/\d/.test(token)) return true;
  // lowercase-starting brands (iPhone) or lowercase→uppercase boundaries (McDonald's).
  if (/^[a-z]/.test(token)) return true;
  if (/[a-z][A-Z]/.test(token)) return true;
  return false;
}

function formatTopicSource(value) {
  if (value == null) return "";
  let text = String(value);
  text = text.trim().replace(/\s+/g, " ");
  if (!text) return "";
  text = text.replace(/^estimated\s+/i, "").trim().replace(/\s+/g, " ");
  text = text.replace(/[.!?]+$/, "").trim();
  if (!text) return "";
  text = text.replace(/\brate$/i, "rates");
  const match = text.match(/^(\S+)([\s\S]*)$/);
  if (!match) return "";
  const [token, rest] = [match[1], match[2] || ""];
  const first = firstWordIsProtected(token, text)
    ? token
    : token.charAt(0).toLowerCase() + token.slice(1);
  return (first + rest).trim();
}

// Human-readable topic for a metric: title if present, else category, else "data".
// Preserves acronyms, proper nouns, brands, and disambiguating words while
// lowercasing only the first character of an ordinary first word.
export function topicName(metric) {
  const sources = [metric && metric.title, metric && metric.category, "data"];
  for (const source of sources) {
    if (source == null) continue;
    const raw = String(source).trim();
    if (!raw) continue;
    const formatted = formatTopicSource(raw);
    if (formatted) return formatted;
  }
  return "data";
}

// Shared ranking helper: highest average points per category (misses count as
// 0), tie-broken by best single score and then first appearance.
function rankCategories(prompts, results, categoryForPrompt) {
  if (!Array.isArray(prompts) || !prompts.length || !Array.isArray(results)) return null;
  const stats = new Map();
  prompts.forEach((p, i) => {
    const category = categoryForPrompt(p, i);
    if (!category) return;
    const r = results[i];
    const scored = !!(r && r.status === "scored");
    const points = scored ? Number(r.points) || 0 : 0;
    let entry = stats.get(category);
    if (!entry) {
      entry = { category, total: 0, count: 0, scored: 0, best: 0, first: i, items: [] };
      stats.set(category, entry);
    }
    entry.total += points;
    entry.count += 1;
    if (scored) {
      entry.scored += 1;
      entry.best = Math.max(entry.best, points);
      entry.items.push({ index: i, points, topic: topicName(p && p.metric) });
    }
  });
  let winner = null;
  for (const entry of stats.values()) {
    if (!entry.scored) continue;
    const avg = entry.total / entry.count;
    if (!winner || avg > winner.avg ||
      (avg === winner.avg && (entry.best > winner.best ||
        (entry.best === winner.best && entry.first < winner.first)))) {
      winner = { ...entry, avg };
    }
  }
  return winner;
}

// Pick the category the player performed best in for the day. Returns the raw
// category name, or null if nothing scored.
export function bestCategory(prompts, results) {
  const winner = rankCategories(prompts, results, p => {
    const metric = p && p.metric;
    return metric && metric.category ? String(metric.category) : "";
  });
  return winner ? winner.category : null;
}

// Best topic = best-scoring specific subject inside the winning category.
// Category key falls back to the formatted topic so title-only data still works.
export function bestTopic(prompts, results) {
  const winner = rankCategories(prompts, results, p => {
    const metric = p && p.metric;
    const raw = metric && metric.category ? String(metric.category) : "";
    return raw || topicName(metric);
  });
  if (!winner || !winner.items.length) return null;
  let best = winner.items[0];
  for (const item of winner.items) {
    if (item.points > best.points) best = item;
  }
  return { topic: best.topic, category: winner.category, index: best.index, points: best.points };
}

export function formatShare(day, results, url = "") {
  const score = scoreResults(results);
  const glyphs = (results || []).map(r => {
    if (!r || r.status !== "scored") return MISS_GLYPH;
    const tier = TIER_BY_ID.get(r.tier) || TIERS[r.tierIdx] || TIERS[TIERS.length - 1];
    return tier.glyph;
  });
  // In case a state from an earlier build has fewer entries, pad to 7.
  while (glyphs.length < 7) glyphs.push(MISS_GLYPH);
  const km = distanceKm(score).toLocaleString("en-US");
  const maxKm = MAX_DISTANCE_KM.toLocaleString("en-US");
  const dayNumber = day && day.day !== undefined && day.day !== null ? day.day : "";
  const lines = [`Rankrillion #${dayNumber} — ${km} / ${maxKm} km`, glyphs.slice(0, 7).join("")];
  const best = bestTopic(day && day.prompts, results);
  if (best) lines.push(`You know your ${best.topic}!`);
  if (url) lines.push(url);
  return lines.join("\n");
}

// What to offer after a finished day: yesterday's puzzle if it has not been
// played yet, otherwise unlock unlimited. Past-day results always lead to
// unlock unlimited. Returns null when there is no next step (e.g. day 1).
export function nextDivePrompt(today, entryDate, scheduleDates = [], playedDates = []) {
  if (!today || !entryDate) return null;
  const d = new Date(today + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() - 1);
  const yesterday = d.toISOString().slice(0, 10);
  if (entryDate === today) {
    if (!Array.isArray(scheduleDates) || !scheduleDates.includes(yesterday)) return null;
    const played = new Set(Array.isArray(playedDates) ? playedDates : []);
    return played.has(yesterday) ? { kind: "unlock", date: null } : { kind: "yesterday", date: yesterday };
  }
  if (entryDate < today) return { kind: "unlock", date: null };
  return null;
}

export function utcDateString(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function msUntilNextUtcMidnight(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next - nowMs);
}

export function timeLeftMs(deadlineMs, nowMs = Date.now()) {
  return Math.max(0, Math.round(deadlineMs - nowMs));
}

export function formatValue(value, decimals = 2) {
  if (!Number.isFinite(Number(value))) return "—";
  const abs = Math.abs(Number(value));
  const digits = Math.max(0, Math.min(6, Number.isInteger(decimals) ? decimals : 2));
  if (abs >= 1_000_000 && digits === 0) return Number(value).toLocaleString("en-US", { maximumFractionDigits: 0 });
  return Number(value).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

export function formatUnit(value, prompt) {
  const unit = prompt?.metric?.unit || "";
  const v = Number(value);
  const num = formatValue(value, prompt?.metric?.decimals);
  if (/^\$|US\$/.test(unit)) return `$${formatValue(v, 0)}`;
  if (unit === "%") return `${num}%`;
  if (unit === "% of GDP") return `${num}% of GDP`;
  if (unit === "% of electricity") return `${num}% of electricity`;
  if (unit === "% of households") return `${num}% of households`;
  if (unit === "% of the labor force ages 15–24") return `${num}% of young workers`;
  if (unit === "/10") return `${num}/10`;
  if (unit === "°C") return `${num}°C`;
  if (unit === "mm") return `${num} mm`;
  if (unit === "m") return `${num} m`;
  if (unit === "km") return `${num} km`;
  if (unit === "years") return `${num} years`;
  if (unit === "people") return `${num} people`;
  if (unit === "people/km²") return `${num}/km²`;
  if (unit === "µg/m³") return `${num} µg/m³`;
  if (unit === "million passengers") return `${num}M passengers`;
  return unit ? `${num} ${unit}` : num;
}

const POPULAR_ISO3 = new Set([
  "USA", "CHN", "IND", "BRA", "GBR", "FRA", "DEU", "JPN", "CAN", "AUS",
  "ITA", "ESP", "MEX", "RUS", "KOR", "ARG", "COL", "CHL", "PER", "ZAF",
  "NGA", "EGY", "TUR", "SAU", "IDN", "THA", "VNM", "PHL", "PAK", "SWE",
  "NOR", "CHE", "NLD", "POL", "SGP", "NZL", "ISR", "IRN", "UKR", "KEN",
  "MAR", "ETH", "MYS", "IRL", "PRT", "GRC", "AUT", "BEL", "DNK", "FIN",
]);

const POPULAR_CITIES = new Set([
  "new york", "new york city", "london", "tokyo", "paris", "los angeles",
  "chicago", "singapore", "hong kong", "sydney", "toronto", "vancouver",
  "seoul", "bangkok", "dubai", "mumbai", "delhi", "shanghai", "beijing",
  "mexico city", "sao paulo", "buenos aires", "rio de janeiro", "berlin",
  "madrid", "rome", "amsterdam", "zurich", "geneva", "istanbul", "cairo",
  "lagos", "johannesburg", "manila", "jakarta", "kuala lumpur", "miami",
  "san francisco", "boston", "seattle", "montreal", "melbourne", "auckland",
  "osaka", "taipei", "barcelona", "milan", "munich", "vienna", "prague",
  "lisbon", "dublin", "stockholm", "houston", "dallas", "atlanta", "denver",
]);

function fnv1a32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function unitHash(seedStr) {
  return (fnv1a32(seedStr) % 10000) / 10000;
}

function computePopularityTable(prompt) {
  const answers = Array.isArray(prompt?.answers) ? prompt.answers : [];
  const n = answers.length;
  if (n === 0) return [];
  const baseSeed = `${prompt.id || ""}|${prompt.metric?.id || ""}|${prompt.title || ""}`;
  const isCity = prompt.domain === "city";

  const scored = answers.map((a, idx) => {
    const name = String(a?.[0] || "");
    const iso3 = String(a?.[1] || "").toUpperCase();
    const normCity = normalizeText(baseCityName(name));
    const famous = isCity
      ? (POPULAR_CITIES.has(normCity) ? 1 : (POPULAR_ISO3.has(iso3) ? 0.35 : 0))
      : (POPULAR_ISO3.has(iso3) ? 1 : 0);
    const h1 = unitHash(`${baseSeed}|a|${iso3}|${name}`);
    const h2 = unitHash(`${baseSeed}|b|${name}|${idx}`);
    // Blend real-world recognizability with rank relevance and per-prompt jitter
    const rankFactor = Math.exp(-idx / Math.max(2.5, n * 0.24));
    const fameWeight = famous * (2.2 + 1.8 * h1);
    const rankWeight = rankFactor * (1.1 + 1.2 * h2);
    const baseWeight = 0.25 + 0.55 * unitHash(`${baseSeed}|c|${idx}`);
    const weight = fameWeight + rankWeight + baseWeight;
    return { answer: a, answerIndex: idx, weight };
  });

  scored.sort((x, y) => y.weight - x.weight || x.answerIndex - y.answerIndex);

  if (n === 1) {
    return [{ answer: scored[0].answer, answerIndex: scored[0].answerIndex, pct: 100, pctLabel: "100%" }];
  }

  // Shape top shares into realistic human guess distributions (strictly descending)
  const totalWeight = scored.reduce((s, r) => s + r.weight, 0) || 1;
  const seedJit = unitHash(`${baseSeed}|dist`);

  if (n === 2) {
    const p1 = Math.max(54, Math.min(72, Math.round(56 + seedJit * 14)));
    const p2 = 100 - p1;
    return [
      { answer: scored[0].answer, answerIndex: scored[0].answerIndex, pct: p1, pctLabel: `${p1}%` },
      { answer: scored[1].answer, answerIndex: scored[1].answerIndex, pct: p2, pctLabel: `${p2}%` },
    ];
  }

  // For N >= 3, target top-3 sum around 48%-72% (higher for small pools, lower for huge pools)
  const poolScale = n <= 6 ? 0.74 : n <= 15 ? 0.66 : n <= 40 ? 0.60 : 0.54;
  const targetTop3 = Math.round((poolScale + (seedJit - 0.5) * 0.12) * 100);
  const clampedTop3 = Math.max(44, Math.min(76, targetTop3));

  const w0 = scored[0].weight;
  const w1 = scored[1].weight;
  const w2 = scored[2].weight;
  // Slightly sharpen ratios so top 3 are clearly distinct and strictly descending
  const r0 = Math.pow(w0, 1.35);
  const r1 = Math.pow(w1, 1.25);
  const r2 = Math.pow(w2, 1.15);
  const rSum = r0 + r1 + r2 || 1;

  let p1 = Math.max(18, Math.round((r0 / rSum) * clampedTop3));
  let p2 = Math.max(11, Math.round((r1 / rSum) * clampedTop3));
  let p3 = Math.max(6, clampedTop3 - p1 - p2);

  // Enforce strict descending order p1 > p2 > p3 >= 5 and sum <= 80
  if (p2 >= p1) p2 = p1 - 2;
  if (p3 >= p2) p3 = Math.max(5, p2 - 2);
  if (p1 + p2 + p3 > 80) {
    const excess = p1 + p2 + p3 - 80;
    p1 = Math.max(p2 + 2, p1 - excess);
  }

  const remainingPct = Math.max(1, 100 - (p1 + p2 + p3));
  const restWeight = scored.slice(3).reduce((s, r) => s + r.weight, 0) || 1;

  return scored.map((entry, rank) => {
    if (rank === 0) return { answer: entry.answer, answerIndex: entry.answerIndex, pct: p1, pctLabel: `${p1}%` };
    if (rank === 1) return { answer: entry.answer, answerIndex: entry.answerIndex, pct: p2, pctLabel: `${p2}%` };
    if (rank === 2) return { answer: entry.answer, answerIndex: entry.answerIndex, pct: p3, pctLabel: `${p3}%` };
    const raw = (entry.weight / restWeight) * remainingPct;
    const capped = Math.min(p3 - 1, raw);
    const rounded = Math.round(capped);
    if (rounded < 1) {
      return { answer: entry.answer, answerIndex: entry.answerIndex, pct: 0, pctLabel: "<1%" };
    }
    return { answer: entry.answer, answerIndex: entry.answerIndex, pct: rounded, pctLabel: `${rounded}%` };
  });
}

export function popularAnswers(prompt, limit = 3) {
  const table = computePopularityTable(prompt);
  const k = Math.max(0, Math.min(limit, table.length));
  return table.slice(0, k);
}

// Reveal-page top guesses: 3 rows total. If the player picked one of the top 3
// commonly guessed answers, all 3 popular answers show (the player's is tagged
// "you"). If they picked something else, show only 2 popular examples so the
// player's own row stays the third and final row.
export function popularAnswerView(prompt, result) {
  const top = popularAnswers(prompt, 3);
  const scoredIdx = result && result.status === "scored" && Number.isInteger(result.answerIndex)
    ? result.answerIndex : -1;
  const userInPopular = scoredIdx >= 0 && top.some(item => item.answerIndex === scoredIdx);
  const userOutside = scoredIdx >= 0 && !userInPopular;
  return { popular: userOutside ? top.slice(0, 2) : top, userInPopular, userOutside };
}

export function seededAnswerPct(prompt, answerIndex) {
  const table = computePopularityTable(prompt);
  const hit = table.find(entry => entry.answerIndex === answerIndex);
  if (!hit) return { pct: 0, pctLabel: "<1%" };
  return { pct: hit.pct, pctLabel: hit.pctLabel };
}
