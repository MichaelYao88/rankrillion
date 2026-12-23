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
export const PROMPT_LIMIT_MS = 25_000;
export const MAX_SCORE = 700;
export const BASELINE_FIELD = 196;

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

// Match a typed country/city against the prompt's eligible answers.
// Returns { status: "ok", answerIndex, answer } | { status: "ambiguous", matches } | { status: "none" } | { status: "empty" }.
export function matchAnswer(prompt, rawInput) {
  const q = normalizeText(rawInput).replace(/^the\s+/, "");
  if (!q || !prompt || !Array.isArray(prompt.answers)) return { status: "empty" };
  const hits = [];
  for (let idx = 0; idx < prompt.answers.length; idx++) {
    const [name, iso3, , , , , , aliases] = prompt.answers[idx];
    if (keysForAnswer(name, aliases).has(q)) hits.push({ answerIndex: idx, iso3, name });
  }
  if (!hits.length) return { status: "none" };
  if (hits.length === 1) return { status: "ok", answerIndex: hits[0].answerIndex, answer: prompt.answers[hits[0].answerIndex] };
  // If every hit is the same display name, treat it as one match (some datasets repeat a row).
  const names = new Set(hits.map(h => normalizeText(h.name) + "|" + h.iso3));
  if (names.size === 1) return { status: "ok", answerIndex: hits[0].answerIndex, answer: prompt.answers[hits[0].answerIndex] };
  return { status: "ambiguous", matches: hits };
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

export function formatShare(day, results, url = "") {
  const score = scoreResults(results);
  const glyphs = (results || []).map(r => {
    if (!r || r.status !== "scored") return MISS_GLYPH;
    const tier = TIER_BY_ID.get(r.tier) || TIERS[r.tierIdx] || TIERS[TIERS.length - 1];
    return tier.glyph;
  });
  // In case a state from an earlier build has fewer entries, pad to 7.
  while (glyphs.length < 7) glyphs.push(MISS_GLYPH);
  const lines = [`Rankrillion #${day.day} — ${score}/${MAX_SCORE}`, glyphs.slice(0, 7).join("")];
  if (url) lines.push(url);
  return lines.join("\n");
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
