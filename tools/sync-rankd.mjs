#!/usr/bin/env node
// Snapshot the selected rankd datasets and country metadata into content/.
// Usage: node tools/sync-rankd.mjs --rankd ../rankd
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readCsvObjects } from "./lib/csv.mjs";
import { normalizeText, baseCityName } from "../src/game-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function getArg(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  const prefix = name + "=";
  const hit = process.argv.find(a => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const rankdDir = path.resolve(getArg("--rankd", process.env.RANKD_DIR || path.join(root, "..", "rankd")));
const datasetsDir = path.join(rankdDir, "content", "datasets");

if (!fs.existsSync(datasetsDir) || !fs.existsSync(path.join(rankdDir, "country_attributes.csv"))) {
  console.error(`rankd checkout not found at ${rankdDir}`);
  process.exit(1);
}

function gitCommit(dir) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function loadDataset(id) {
  const file = path.join(datasetsDir, id + ".json");
  if (!fs.existsSync(file)) throw new Error(`rankd dataset missing: ${id}`);
  return loadJson(file);
}

function flagToIso2(flag) {
  const cps = [...String(flag || "")].map(c => c.codePointAt(0));
  if (cps.length !== 2) return null;
  if (!cps.every(cp => cp >= 0x1f1e6 && cp <= 0x1f1ff)) return null;
  return cps.map(cp => String.fromCharCode(65 + cp - 0x1f1e6)).join("");
}

const attrs = readCsvObjects(fs.readFileSync(path.join(rankdDir, "country_attributes.csv"), "utf8"));
const info = readCsvObjects(fs.readFileSync(path.join(rankdDir, "country_info.csv"), "utf8"));
const countryLists = readCsvObjects(fs.readFileSync(path.join(rankdDir, "country_lists.csv"), "utf8"));

const canonical = attrs.map(r => r.iso3).filter(Boolean);
const canonicalSet = new Set(canonical);

// ---------------------------------------------------------------------------
// Flag -> ISO3 lookup for the city tables.
// ---------------------------------------------------------------------------
const emojiToIso3 = new Map();
for (const r of countryLists) {
  if (r.emoji && r.iso3) emojiToIso3.set(r.emoji, r.iso3);
}
for (const r of attrs) {
  if (r.emoji && r.iso3) emojiToIso3.set(r.emoji, r.iso3);
}
const iso2ToIso3 = new Map([
  ["UK", "GBR"], ["EH", "ESH"], ["RE", "REU"], ["CW", "CUW"], ["XK", "XKX"],
  ["TW", "TWN"], ["HK", "HKG"], ["MO", "MAC"], ["PR", "PRI"], ["MC", "MCO"],
]);
for (const [emoji, iso3] of emojiToIso3) {
  const iso2 = flagToIso2(emoji);
  if (iso2) iso2ToIso3.set(iso2, iso3);
}
// A couple of rankd's display names differ from ISO2 letters.
iso2ToIso3.set("UK", "GBR");

function flagToIso3(flag) {
  if (!flag) return null;
  return emojiToIso3.get(flag) || iso2ToIso3.get(flagToIso2(flag)) || null;
}

// ---------------------------------------------------------------------------
// City-name cleaning: drop administrative areas, not city names.
// "Riyadh Region", "Paris 11e Arrondissement", "Taoyuan County", "X Township"
// and "Saitama Prefecture" are not cities. Parenthetical disambiguators like
// "Taizhou(Jiangsu Province)" are part of a real city label and are kept.
// A few admin-suffixed labels that are genuinely a city get renamed to the city.
// ---------------------------------------------------------------------------
const CITY_ADMIN_RE = /\b(region|province|prefecture|district|county|governorate|emirate|oblast|okrug|autonomous|arrondissement|municipality|township|local government district|cantonment)\b/i;
const CITY_PAREN_QUALIFIER_RE = /\([^)]*(?:province|prefecture|region|county|district|state)[^)]*\)\s*$/i;
const CITY_RENAMES = {
  "city-metro-population": {
    "Kaliningrad, Kaliningrad Oblast": "Kaliningrad",
    "Augusta-Richmond County": "Augusta",
  },
};
const US_STATE_SUFFIX_RE = /(?:\s+[A-Z]{2}){1,}\s*$/;

function cleanCityName(datasetId, rawName) {
  const raw = String(rawName || "").trim();
  const rename = CITY_RENAMES[datasetId]?.[raw];
  if (rename) return rename;
  if (!CITY_PAREN_QUALIFIER_RE.test(raw) && CITY_ADMIN_RE.test(raw)) return null;
  return raw;
}

// The city universe is built from the ordinary city tables. The WHO PM2.5
// table is much noisier (monitoring districts, counties, regional averages and
// US metro service-area names), so it gets resolved onto that universe below.
const metricConfig = loadJson(path.join(root, "content", "metrics.json"));
const coreCityMap = new Map(); // iso3|normalized base name -> display name
const coreByCountry = new Map();
for (const cfg of metricConfig.city || []) {
  if (cfg.id === "city-pm25") continue;
  const j = loadDataset(cfg.id);
  for (const r of j.rows || []) {
    if (!Array.isArray(r)) continue;
    const raw = String(r[0] || "").trim();
    const iso3 = flagToIso3(r[1]);
    if (!raw || !iso3) continue;
    const cleaned = cleanCityName(cfg.id, raw);
    if (!cleaned) continue;
    const display = baseCityName(cleaned).trim();
    const norm = normalizeText(display);
    if (!norm) continue;
    const key = iso3 + "|" + norm;
    const prev = coreCityMap.get(key);
    if (!prev || display.length < prev.length || (display.length === prev.length && display.localeCompare(prev) < 0)) {
      coreCityMap.set(key, display);
      if (!coreByCountry.has(iso3)) coreByCountry.set(iso3, new Map());
      coreByCountry.get(iso3).set(norm, display);
    }
  }
}
for (const [, entries] of coreByCountry) {
  const sorted = [...entries.entries()].sort((a, b) => b[0].length - a[0].length);
  entries.clear();
  for (const [norm, display] of sorted) entries.set(norm, display);
}

function resolvePm25City(rawName, iso3) {
  const cleaned = cleanCityName("city-pm25", rawName);
  if (!cleaned) return null;
  const noParen = cleaned.replace(/\([^)]*\)/g, " ").trim();
  const normFull = normalizeText(baseCityName(cleaned));
  const normNoParen = normalizeText(baseCityName(noParen));
  const direct = coreCityMap.get(iso3 + "|" + normFull) || (normNoParen !== normFull ? coreCityMap.get(iso3 + "|" + normNoParen) : null);
  if (direct) return direct;
  // WHO sometimes writes a Chinese city as "Beijing Shi" or "Dujiangyan City".
  const stripped = normFull.replace(/\s+(?:shi|city)$/, "");
  const suffixHit = stripped !== normFull ? coreCityMap.get(iso3 + "|" + stripped) : null;
  if (suffixHit) return suffixHit;
  // WHO reports some US/Canadian metro service areas as "New York Newark
  // Jersey City NY NJ PA" or "Los Angeles Long Beach Anaheim CA". Only do a
  // prefix match when the label ends in uppercase state/province codes, so a
  // distinct longer city name is not collapsed onto a shorter one.
  if (US_STATE_SUFFIX_RE.test(cleaned)) {
    const entries = coreByCountry.get(iso3);
    if (entries) {
      for (const [cityNorm, display] of entries) {
        if (cityNorm.split(" ").length >= normFull.split(" ").length) continue;
        if (normFull.startsWith(cityNorm + " ")) return display;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Metrics catalog
// ---------------------------------------------------------------------------
const catalog = {
  source: {
    repo: "MichaelYao88/rankd",
    commit: gitCommit(rankdDir),
    syncedAt: new Date().toISOString(),
  },
  datasets: {},
};
const unmappedFlags = new Map();
const summary = [];

for (const domain of ["country", "city"]) {
  for (const cfg of metricConfig[domain] || []) {
    const derived = !!cfg.derived;
    if (derived && domain !== "country") throw new Error(`${cfg.id}: derived metrics are country-only`);
    const source = derived ? loadDataset(cfg.derived.from) : loadDataset(cfg.id);
    if (source.sens && !cfg.sensitive) throw new Error(`${cfg.id} is flagged sensitive in rankd; mark it "sensitive": true in content/metrics.json`);
    const j = derived
      ? {
          ...source,
          title: cfg.rankdTitle || source.title,
          stat: cfg.stat || source.stat,
          unit: cfg.unit || source.unit,
          year: cfg.year || source.year,
          src: cfg.src || source.src,
          url: cfg.url || source.url,
          dec: cfg.dec ?? source.dec,
          emoji: cfg.emoji || source.emoji,
          caveat: cfg.caveat || source.caveat,
          hi: "bottom",
        }
      : source;
    let rows;
    if (domain === "country") {
      rows = [];
      if (derived) {
        if (cfg.derived.mode !== "perMillionTimesPopulation") throw new Error(`${cfg.id}: unknown derived mode ${cfg.derived.mode}`);
        const popByIso = new Map(attrs.map(r => [r.iso3, Number(r.population)]));
        for (const r of source.rows || []) {
          if (!Array.isArray(r)) continue;
          const iso3 = String(r[0] || "");
          if (!/^[A-Z]{3}$/.test(iso3) || !canonicalSet.has(iso3)) continue;
          const perMillion = Number(r[1]);
          const pop = popByIso.get(iso3);
          if (!Number.isFinite(perMillion) || !Number.isFinite(pop) || pop <= 0) continue;
          const count = Math.round((perMillion * pop) / 1e6);
          if (count >= 1) rows.push([iso3, count]);
        }
      } else {
        for (const r of j.rows || []) {
          if (!Array.isArray(r)) continue;
          const iso3 = String(r[0] || "");
          if (!/^[A-Z]{3}$/.test(iso3)) continue;
          const value = Number(r[1]);
          if (!Number.isFinite(value)) continue;
          if (!canonicalSet.has(iso3)) continue;
          rows.push([iso3, value]);
        }
      }
      if (j.hi === "bottom") rows.sort((a, b) => a[1] - b[1]);
    } else {
      rows = [];
      const pm25ByKey = new Map();
      for (const r of j.rows || []) {
        if (!Array.isArray(r)) continue;
        const rawName = String(r[0] || "").trim();
        const flag = r[1];
        const value = Number(r[2]);
        if (!rawName || !Number.isFinite(value)) continue;
        const iso3 = flagToIso3(flag);
        if (!iso3) {
          const key = String(flag || "(none)");
          if (!unmappedFlags.has(key)) unmappedFlags.set(key, { cp: [...key].map(c => c.codePointAt(0).toString(16)).join(" "), example: `${cfg.id}:${rawName}` });
          continue;
        }
        if (cfg.id === "city-pm25") {
          const city = resolvePm25City(rawName, iso3);
          if (!city) continue;
          const key = iso3 + "|" + normalizeText(city);
          const prev = pm25ByKey.get(key);
          // Multiple WHO service-area rows can collapse onto one city; keep the
          // highest annual mean (the dirtiest reading).
          if (!prev || value > prev[3]) pm25ByKey.set(key, [city, iso3, flag, value]);
          continue;
        }
        const name = cleanCityName(cfg.id, rawName);
        if (!name) continue;
        rows.push([name, iso3, flag, value]);
      }
      if (cfg.id === "city-pm25") rows = [...pm25ByKey.values()];
    }
    const scope = domain === "city"
      ? [...new Set((j.rows || []).map(r => (Array.isArray(r) ? r[5] : "")).filter(Boolean))].join(" / ")
      : undefined;
    catalog.datasets[cfg.id] = {
      id: cfg.id,
      domain,
      rankdTitle: j.title || cfg.id,
      stat: j.stat || "",
      unit: j.unit || "",
      year: j.year || "",
      src: j.src || "",
      url: j.url || "",
      dec: Number.isInteger(j.dec) ? j.dec : 2,
      emoji: j.emoji || "",
      caveat: [j.caveat || "", cfg.extraCaveat || ""].filter(Boolean).join(" "),
      hi: j.hi || "top",
      scope: scope || "",
      sensitive: !!(j.sens || cfg.sensitive),
      rows,
    };
    summary.push(`${cfg.id}: ${rows.length}${j.sens ? " (sensitive)" : ""}${derived ? " (derived)" : ""}`);
  }
}

if (unmappedFlags.size) {
  console.error("Unmapped city flags:");
  for (const [flag, meta] of unmappedFlags) console.error(` ${JSON.stringify(flag)} ${meta.cp} e.g. ${meta.example}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Countries (196 canonical countries from rankd's attribute table)
// ---------------------------------------------------------------------------
const infoByIso = new Map(info.map(r => [r.iso3, r]));
const wbRows = catalog.datasets["wb-gdp-pcap-2024"]?.rows || [];
const wbGdp = new Map(wbRows.map(([iso3, value]) => [iso3, value]));

let capitalMap = new Map();
try {
  const caps = loadDataset("national-capitals");
  for (const r of caps.rows || []) {
    if (Array.isArray(r) && /^[A-Z]{3}$/.test(String(r[0]))) {
      capitalMap.set(r[0], { lat: Number(r[1]), lon: Number(r[2]), name: String(r[3] || "") });
    }
  }
} catch {
  capitalMap = new Map();
}

const num = s => (s === "" || s == null || !Number.isFinite(Number(s))) ? null : Number(s);
const countries = attrs.filter(r => r.iso3).map(r => {
  const inf = infoByIso.get(r.iso3) || {};
  const cap = capitalMap.get(r.iso3) || {};
  return {
    iso3: r.iso3,
    name: r.country,
    emoji: r.emoji || "",
    continent: r.continent || inf.continent || "",
    region: inf.region || "",
    capital: cap.name || inf.capital || "",
    capitalLat: Number.isFinite(cap.lat) ? cap.lat : null,
    capitalLon: Number.isFinite(cap.lon) ? cap.lon : null,
    population: num(r.population),
    populationYear: num(r.population_year),
    landAreaKm2: num(r.land_area_km2),
    landAreaYear: num(r.land_area_year),
    landlocked: r.landlocked || "",
    mediterraneanCoast: r.mediterranean_coast || "",
    isMonarchy: r.is_monarchy || "",
    hasMcdonalds: r.has_mcdonalds || "",
    everFemaleLeader: r.ever_female_leader || "",
    divorceLegal: r.divorce_legal || "",
    hasPublicCommercialAirport: r.has_public_commercial_airport || "",
    gdpPerCapita2024: wbGdp.has(r.iso3) ? wbGdp.get(r.iso3) : null,
  };
});

const countriesOut = {
  source: catalog.source,
  count: countries.length,
  countries,
};
// Preserve Rankrillion's locally updated datasets across rankd syncs.
const existingCatalogPath = path.join(root, "content", "catalog.json");
if (fs.existsSync(existingCatalogPath)) {
  const previous = loadJson(existingCatalogPath);
  for (const [id, ds] of Object.entries(previous.datasets || {})) {
    if (ds.scheduleRows) catalog.datasets[id] = ds;
  }
}
fs.writeFileSync(path.join(root, "content", "catalog.json"), JSON.stringify(catalog));
fs.writeFileSync(path.join(root, "content", "countries.json"), JSON.stringify(countriesOut, null, 2) + "\n");

console.log(`rankd commit ${catalog.source.commit}`);
console.log(`wrote content/catalog.json (${summary.length} metric datasets) and content/countries.json (${countries.length} countries)`);
console.log("flag map entries", emojiToIso3.size, "iso2 map", iso2ToIso3.size);
console.log(summary.join("\n"));
