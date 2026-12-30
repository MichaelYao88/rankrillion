import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));

test("country snapshot has 196 unique countries with attributes and sources", () => {
  const c = readJson("content/countries.json");
  assert.equal(c.count, 196);
  assert.equal(c.countries.length, 196);
  assert.equal(new Set(c.countries.map(x => x.iso3)).size, 196);
  for (const country of c.countries) {
    assert.match(country.iso3, /^[A-Z]{3}$/);
    assert.ok(country.name);
    assert.ok(country.continent);
    assert.ok(country.emoji);
  }
  const byIso = new Map(c.countries.map(x => [x.iso3, x]));
  assert.equal(byIso.get("USA").landlocked, "no");
  assert.equal(byIso.get("CHE").landlocked, "yes");
  assert.equal(byIso.get("GBR").isMonarchy, "yes");
  assert.equal(byIso.get("FRA").isMonarchy, "no");
  assert.ok(byIso.get("USA").population > 300_000_000);
  assert.ok(byIso.get("USA").gdpPerCapita2024 > 50_000);
  assert.ok(Number.isFinite(byIso.get("JPN").capitalLat));
  assert.equal(byIso.has("HKG"), false, "territories stay out of the country table");
});

test("metric config and catalog agree, including the unlocked sensitive datasets", () => {
  const cfg = readJson("content/metrics.json");
  const catalog = readJson("content/catalog.json");
  const all = [...cfg.country, ...cfg.city];
  const ids = all.map(m => m.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, Object.keys(catalog.datasets).length);
  assert.match(catalog.source.commit, /^[0-9a-f]{40}$/);
  for (const domain of ["country", "city"]) {
    for (const m of cfg[domain]) {
      const ds = catalog.datasets[m.id];
      assert.ok(ds, `missing catalog dataset ${m.id}`);
      assert.equal(ds.domain, domain);
      assert.ok(ds.rows.length >= 5, `${m.id} has too few rows`);
      assert.ok(ds.src && ds.url && ds.stat && ds.unit !== undefined, `${m.id} metadata`);
      assert.match(ds.url, /^https?:\/\//);
      assert.equal(ds.sensitive, !!m.sensitive, `${m.id} sensitive flag matches config`);
      assert.ok(m.title.length > 1);
      assert.ok(["high", "low"].includes(m.direction));
      assert.ok(m.deep.length > 5);
    }
  }
  assert.equal(cfg.city.length, 21);
  assert.ok(cfg.country.length >= 90);
  const derived = catalog.datasets["mcdonalds-restaurants-2024"];
  assert.ok(derived, "derived McDonald's count dataset should exist");
  assert.equal(derived.rows.length, 71);
  assert.equal(derived.unit, "restaurants");
  assert.equal(derived.rows.find(r => r[0] === "USA")[1], 13124);
  assert.equal(derived.rows.find(r => r[0] === "VNM")[1], 40);
  assert.match(derived.caveat, /Estimated as the 2024 per-million rate/);
  assert.ok(derived.rows.every(r => Number.isInteger(r[1]) && r[1] >= 1));
  const derivedCfg = cfg.country.find(m => m.id === "mcdonalds-restaurants-2024");
  assert.equal(derivedCfg.direction, "low");
  assert.match(derivedCfg.ask, /while still having at least one/);
  assert.deepEqual(derivedCfg.derived, { from: "mcdonalds-per-million-2024", mode: "perMillionTimesPopulation" });
  const sens = all.filter(m => m.sensitive);
  assert.ok(sens.length >= 20, `expected lots of sensitive topics, got ${sens.length}`);
  for (const id of ["who-suicide", "maternal-mortality", "equaldex-legal", "holocaust-jewish-losses", "unodc-homicide", "stretched-length", "wb-infant-mortality", "city-homicide-world"]) {
    assert.ok(sens.some(m => m.id === id), `sensitive topic ${id} should be in the pool`);
  }
  // Explicit child-abuse datasets are not in the game pool.
  for (const id of ["nl-child-abuse-sentences", "us-federal-child-porn-offenders-race-fy23", "match-child-rape-penalties"]) {
    assert.equal(ids.includes(id), false, `${id} should stay out`);
  }
});

test("city tables drop administrative areas and trim WHO PM2.5 to real cities", () => {
  const catalog = readJson("content/catalog.json");
  const ds = catalog.datasets;
  const allCityRows = [];
  for (const d of Object.values(ds)) if (d.domain === "city") for (const r of d.rows) allCityRows.push([d.id, r[0]]);
  const admin = /\b(region|province|prefecture|district|county|governorate|emirate|oblast|okrug|autonomous|arrondissement|municipality|township|local government district|cantonment)\b/i;
  const parenQualifier = /\([^)]*(?:province|prefecture|region|county|district|state)[^)]*\)/i;
  for (const [id, name] of allCityRows) {
    if (parenQualifier.test(name)) continue;
    assert.equal(admin.test(name), false, `${id} still has an administrative-area name: ${name}`);
  }
  const names = id => new Set(ds[id].rows.map(r => r[0]));
  assert.equal(names("city-traffic-congestion").has("Hsinchu County"), false);
  assert.equal(names("city-metro-length").has("Saitama Prefecture"), false);
  assert.equal(names("city-metro-length").has("Chiba Prefecture"), false);
  assert.equal(names("city-annual-rainfall").has("Taoyuan County"), false);
  assert.equal(names("us-city-life-expectancy").has("Canton Charter Township, MI"), false);
  assert.equal(names("us-city-obesity").has("Canton Charter Township, MI"), false);
  assert.equal(names("city-elevation").has("Paris 11e Arrondissement"), false);
  assert.equal(names("city-elevation").has("Bandundu Province"), false);
  assert.ok(names("city-metro-population").has("Kaliningrad"), "Kaliningrad should be renamed to the city");
  assert.equal(names("city-metro-population").has("Kaliningrad, Kaliningrad Oblast"), false);
  assert.ok(names("us-metro-median-home-price").has("Canton, OH"), "Canton, OH is a real city");
  assert.ok(names("city-elevation").has("Kuala Krai"), "Kuala Krai is a real town");
  assert.ok(names("us-metro-median-home-price").has("State College, PA"), "State College is a real city");

  const pm = new Map(ds["city-pm25"].rows.map(r => [r[1] + "|" + r[0], r[3]]));
  assert.equal(pm.has("SAU|Riyadh Region"), false);
  assert.equal(pm.has("SAU|Riyadh Province"), false);
  assert.equal(pm.has("TUR|Mamak"), false);
  assert.equal(pm.has("GRC|Nea Lefki"), false);
  assert.equal(pm.has("CHN|Xingtai County"), false);
  assert.equal(pm.has("CHN|Xinfu District Xinzhou"), false);
  for (const [iso, city] of [["IND", "Delhi"], ["CHN", "Beijing"], ["USA", "New York"], ["USA", "Los Angeles"], ["USA", "Chicago"], ["PAK", "Lahore"], ["KAZ", "Karaganda"]]) {
    assert.ok(pm.has(iso + "|" + city), `PM2.5 should keep ${city}`);
  }
  // Every remaining PM2.5 city must resolve to a city in the core city tables.
  const core = new Set();
  const norm = s => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/\bst\.?(?=\s|$)/g, "saint").replace(/[^a-z0-9]+/g, " ").trim();
  const base = s => String(s).replace(/,\s*(?:[A-Za-z]{2}|D\.?\s*C\.?)\s*$/i, "").trim();
  for (const [id, d] of Object.entries(ds)) {
    if (d.domain !== "city" || id === "city-pm25") continue;
    for (const r of d.rows) core.add(r[1] + "|" + norm(base(r[0])));
  }
  for (const r of ds["city-pm25"].rows) {
    assert.ok(core.has(r[1] + "|" + norm(base(r[0]))), `PM2.5 city not in core tables: ${r[0]} (${r[1]})`);
  }
  assert.ok(ds["city-pm25"].rows.length < 2000, "PM2.5 should be trimmed heavily");
  assert.match(ds["city-pm25"].caveat, /Trimmed to entries that resolve to a real city/);
});

test("frames are well formed and uniquely identified", () => {
  const frames = readJson("content/frames.json");
  const clubs = readJson("content/clubs.json");
  const regions = readJson("content/regions.json");
  const groups = { ...clubs, ...regions };
  const countrySet = new Set(readJson("content/countries.json").countries.map(c => c.iso3));
  const all = [...frames.country, ...frames.city];
  assert.equal(new Set(all.map(f => f.id)).size, all.length);
  const countryIds = new Set(frames.country.map(f => f.id));
  const cityIds = new Set(frames.city.map(f => f.id));
  const countryById = new Map(frames.country.map(f => [f.id, f]));
  assert.equal(frames.country.find(f => f.id === "all-countries").frameless, true);
  assert.equal(frames.city.find(f => f.id === "cities").frameless, true);
  // Microstates are retired as a category.
  assert.equal(countryIds.has("microstates"), false, "microstates frame should be removed");
  assert.equal(cityIds.has("in-microstates"), false, "in-microstates city frame should be removed");
  // Western / Eastern Hemisphere frames split countries by capital longitude.
  const west = countryById.get("western-hemisphere");
  const east = countryById.get("eastern-hemisphere");
  assert.equal(west.field, "capitalLon");
  assert.equal(west.op, "<");
  assert.equal(west.value, 0);
  assert.equal(east.field, "capitalLon");
  assert.equal(east.op, ">");
  assert.equal(east.value, 0);
  for (const id of ["in-western-hemisphere", "in-eastern-hemisphere"]) {
    const f = frames.city.find(x => x.id === id);
    assert.ok(f, `missing city hemisphere frame ${id}`);
    assert.equal(f.type, "cityCountry");
  }
  const sizeFrames = {
    "small-countries": /under 10 million/,
    "medium-countries": /between 10 and 20 million/,
    "mid-size-countries": /20 million or more/,
    "mid-size-or-smaller": /50 million or less/,
    "medium-large": /over 30 million/,
    "big-countries": /over 50 million/,
    "giant-countries": /over 100 million/,
  };
  for (const [id, expected] of Object.entries(sizeFrames)) {
    const f = frames.country.find(x => x.id === id);
    assert.ok(f, `missing size frame ${id}`);
    assert.match(f.tooltip, expected, `${id} tooltip`);
    assert.match(f.tooltip, /World Bank, 2024/, `${id} tooltip source`);
    assert.ok(f.term, `${id} term`);
    assert.ok(f.articleNoun.includes(f.term), `${id} term appears in article noun`);
  }
  const small = frames.country.find(x => x.id === "small-countries");
  assert.equal(small.value, 10000000);
  const medium = frames.country.find(x => x.id === "medium-countries");
  assert.equal(medium.op, "range");
  assert.equal(medium.min, 10000000);
  assert.equal(medium.max, 20000000);
  assert.equal(medium.value, undefined);
  assert.equal(medium.articleNoun, "a medium country");
  const mid = frames.country.find(x => x.id === "mid-size-countries");
  assert.equal(mid.op, ">=");
  assert.equal(mid.value, 20000000);
  assert.equal(mid.articleNoun, "a mid-sized country");
  assert.equal(mid.term, "mid-sized");
  const mediumLarge = frames.country.find(x => x.id === "medium-large");
  assert.equal(mediumLarge.op, ">");
  assert.equal(mediumLarge.value, 30000000);
  assert.equal(mediumLarge.articleNoun, "a medium-large country");
  assert.equal(mediumLarge.term, "medium-large");
  const big = frames.country.find(x => x.id === "big-countries");
  assert.equal(big.op, ">");
  assert.equal(big.value, 50000000);
  assert.equal(big.articleNoun, "a large country");
  assert.equal(big.term, "large");
  assert.equal(frames.country.find(x => x.id === "large-countries"), undefined, "the temporary >40M large frame should be gone");
  const legacyMid = frames.country.find(x => x.id === "mid-size-or-larger");
  assert.equal(legacyMid.op, ">=");
  assert.equal(legacyMid.value, 10000000);
  assert.equal(legacyMid.contextOnly, true, "the old mid-size-or-larger frame is kept only for the frozen archive");
  assert.equal(frames.country.find(x => x.id === "mid-size-or-smaller").op, "<=");
  assert.equal(frames.country.find(x => x.id === "mid-size-or-smaller").value, 50000000);
  const featured = readJson("content/featured.json");
  assert.ok(featured.minDay >= 2);
  assert.ok(featured.pairs.some(p => p.metric === "mcdonalds-restaurants-2024" && p.frame === "medium-large"));
  assert.ok(featured.pairs.some(p => p.metric === "mcdonalds-restaurants-2024" && p.frame === "big-countries"));
  assert.ok(featured.pairs.some(p => p.metric === "mcdonalds-restaurants-2024" && p.frame === "mid-size-or-smaller"));
  assert.equal(featured.pairs.some(p => p.frame === "mid-size-or-larger" || p.frame === "large-countries"), false);

  // Group / climate filters: FIFA World Cup qualified vs not, tropical vs not,
  // G20 and G7 countries, plus their city joins.
  const g20 = clubs.g20.members;
  assert.equal(g20.length, 19);
  assert.ok(g20.includes("USA") && g20.includes("IND") && g20.includes("ZAF") && g20.includes("BRA"));
  assert.equal(g20.includes("CHE"), false);
  const g7 = clubs.g7.members;
  assert.deepEqual([...g7].sort(), ["CAN", "DEU", "FRA", "GBR", "ITA", "JPN", "USA"]);
  const fifa = clubs["fifa-qualified"].members;
  assert.equal(fifa.length, 46);
  for (const iso of ["CAN", "MEX", "USA", "GBR", "JPN", "ARG", "BRA", "MAR", "NZL", "IRQ"]) {
    assert.ok(fifa.includes(iso), `FIFA qualified should include ${iso}`);
  }
  for (const iso of ["ITA", "CHN", "NGA", "CHL", "POL", "DNK"]) {
    assert.equal(fifa.includes(iso), false, `FIFA qualified should exclude ${iso}`);
  }
  assert.equal(new Set(fifa).size, fifa.length);
  const tropical = frames.country.find(x => x.id === "tropical");
  assert.equal(tropical.type, "countryAttr");
  assert.equal(tropical.field, "capitalLat");
  assert.equal(tropical.op, "range");
  assert.equal(tropical.min, -23.44);
  assert.equal(tropical.max, 23.44);
  assert.equal(frames.country.find(x => x.id === "not-tropical").notFrame, "tropical");
  assert.equal(frames.country.find(x => x.id === "not-fifa-qualified").notFrame, "fifa-qualified");
  const deathPenalty = clubs["death-penalty"].members;
  assert.equal(deathPenalty.length, 76);
  for (const iso of ["USA", "CHN", "SAU", "IRN", "JPN", "SGP", "NGA", "EGY", "BLR"]) {
    assert.ok(deathPenalty.includes(iso), `death penalty countries should include ${iso}`);
  }
  for (const iso of ["GBR", "FRA", "CAN", "AUS", "DEU", "ITA", "ESP"]) {
    assert.equal(deathPenalty.includes(iso), false, `death penalty countries should exclude ${iso}`);
  }
  assert.equal(new Set(deathPenalty).size, deathPenalty.length);
  assert.equal(frames.country.find(x => x.id === "not-death-penalty").notFrame, "death-penalty");
  for (const [id, countryFrame] of [
    ["in-g20", "g20"],
    ["in-g7", "g7"],
    ["in-fifa-qualified", "fifa-qualified"],
    ["in-not-fifa-qualified", "not-fifa-qualified"],
    ["in-tropical", "tropical"],
    ["in-not-tropical", "not-tropical"],
    ["in-death-penalty", "death-penalty"],
    ["in-not-death-penalty", "not-death-penalty"],
  ]) {
    const f = frames.city.find(x => x.id === id);
    assert.ok(f, `missing city join ${id}`);
    assert.equal(f.type, "cityCountry");
    assert.equal(f.countryFrame, countryFrame);
  }
  for (const base of ["europe", "asia", "africa", "north-america", "south-america", "oceania"]) {
    const f = frames.country.find(x => x.id === "outside-" + base);
    assert.ok(f, `missing outside frame ${base}`);
    assert.equal(f.type, "countryNot");
    assert.equal(f.notFrame, base);
    assert.ok(frames.city.some(x => x.id === "in-outside-" + base && x.countryFrame === f.id), `missing city outside frame ${base}`);
  }
  for (const [groupId, group] of Object.entries(groups)) {
    assert.ok(group.label && group.rule && group.source, groupId);
    assert.match(group.sourceUrl, /^https?:\/\//);
    assert.ok(group.members.length >= 5, `${groupId} has fewer than 5 members`);
    assert.equal(new Set(group.members).size, group.members.length, `${groupId} duplicate members`);
    for (const m of group.members) assert.ok(countrySet.has(m), `${groupId} bad member ${m}`);
  }
  assert.deepEqual(regions["east-asia"].members.sort(), ["CHN", "JPN", "KOR", "MNG", "PRK"]);
  assert.equal(regions["southeast-asia"].members.length, 11);
  assert.equal(regions["south-asia"].members.length, 9);
  assert.equal(regions["west-south-asia"].members.length, new Set([...regions["western-asia"].members, ...regions["south-asia"].members]).size);
  assert.equal(regions["south-southeast-asia"].members.length, new Set([...regions["south-asia"].members, ...regions["southeast-asia"].members]).size);
  assert.equal(regions["east-southeast-asia"].members.length, new Set([...regions["east-asia"].members, ...regions["southeast-asia"].members]).size);
  for (const iso of ["FIN", "FRA", "RUS", "TUR", "KAZ", "AFG", "CHN"]) assert.ok(regions.eurasia.members.includes(iso), `Eurasia should include ${iso}`);
  assert.equal(regions.eurasia.members.includes("USA"), false);
  const resolve = f => {
    if (f.type === "club") {
      assert.ok(groups[f.club], `${f.id} missing group ${f.club}`);
      const group = groups[f.club];
      return { ...f, rule: f.rule || group.rule, ruleShort: f.ruleShort || group.label, source: f.source || group.source, sourceUrl: f.sourceUrl || group.sourceUrl };
    }
    if (f.type === "cityCountry") {
      assert.ok(countryIds.has(f.countryFrame), f.id);
      const cf = resolve(countryById.get(f.countryFrame));
      return { ...f, rule: f.rule || cf.rule, ruleShort: f.ruleShort || cf.ruleShort, source: f.source || cf.source, sourceUrl: f.sourceUrl || cf.sourceUrl };
    }
    return f;
  };
  for (const f of all) {
    assert.ok(f.id && f.label && f.articleNoun);
    const effective = resolve(f);
    assert.ok(effective.rule, `${f.id} rule`);
    assert.ok(effective.ruleShort, `${f.id} ruleShort`);
    assert.ok(effective.source, `${f.id} source`);
    assert.match(effective.sourceUrl, /^https?:\/\//, `${f.id} sourceUrl`);
    if (f.type === "cityAllOf") for (const id of f.allOf) assert.ok(cityIds.has(id), `${f.id} -> ${id}`);
    for (const m of f.avoidMetrics || []) assert.ok(m.length > 0);
  }
  const countryFrames = ["rich", "very-rich", "middle-income", "lower-income", "africa", "asia", "europe", "eurasia", "north-america", "south-america", "oceania", "latin-america", "landlocked", "mediterranean", "small-countries", "big-countries", "giant-countries", "monarchies", "female-leader", "mcdonalds", "no-mcdonalds", "southern-hemisphere", "northern-hemisphere", "western-hemisphere", "eastern-hemisphere", "eu", "oecd", "nato", "arab-league", "former-communist", "island-nations", "english-speaking", "french-speaking", "spanish-speaking", "drives-left", "east-asia", "southeast-asia", "south-asia", "central-asia", "western-asia", "west-south-asia", "south-southeast-asia", "east-southeast-asia", "north-africa", "west-africa", "central-africa", "east-africa", "southern-africa", "northern-europe", "western-europe", "southern-europe", "eastern-europe", "central-america", "caribbean"];
  for (const id of countryFrames) assert.ok(countryIds.has(id), `missing country frame ${id}`);
  // Interpreting-a-dataset thresholds were removed: frames must be recognisable groups.
  for (const id of ["high-renewables", "high-obesity", "high-forest", "high-internet", "fast-growers", "full-democracies", "nuclear-power", "young-countries", "aging-countries", "multi-timezone"]) {
    assert.equal(countryIds.has(id), false, `unexpected data-threshold frame ${id}`);
  }
  for (const id of ["cities", "capitals", "megacities", "big-metros", "million-plus", "in-rich", "in-very-rich", "in-asia", "in-europe", "in-eurasia", "in-africa", "in-usa", "in-eu", "in-oecd", "in-nato", "in-arab-league", "in-former-communist", "in-island-nations", "in-drives-left", "in-east-asia", "in-southeast-asia", "in-south-asia", "in-west-south-asia", "in-south-southeast-asia", "in-east-southeast-asia", "in-southern-europe", "in-western-hemisphere", "in-eastern-hemisphere", "capital-rich", "megacity-asia", "megacity-rich", "capital-landlocked"]) {
    assert.ok(cityIds.has(id), `missing city frame ${id}`);
  }
  for (const id of ["rainy", "dry", "sunny", "snowy", "hot", "freezing", "warm-winters", "polluted", "skyscraper-cities", "metros", "high-elevation", "very-high-elevation"]) {
    assert.equal(cityIds.has(id), false, `unexpected derived city frame ${id}`);
  }
});

test("places registry and alias files are sane", () => {
  const places = readJson("src/data/places.json");
  assert.equal(places.countries.length, 196);
  assert.ok(places.cities.length > 1000);
  for (const c of places.countries) {
    assert.equal(c.length, 4);
    assert.match(c[1], /^[A-Z]{3}$/);
    assert.ok(c[0]);
    assert.ok(Array.isArray(c[3]));
  }
  for (const c of places.cities) {
    assert.equal(c.length, 4);
    assert.match(c[1], /^[A-Z]{3}$/);
    assert.ok(c[0]);
    assert.ok(Array.isArray(c[3]));
  }
  const countryAliases = readJson("content/country-aliases.json");
  for (const [iso3, aliases] of Object.entries(countryAliases)) {
    assert.match(iso3, /^[A-Z]{3}$/, `bad alias key ${JSON.stringify(iso3)}`);
    assert.ok(Array.isArray(aliases) && aliases.length > 0);
  }
  const cityAliases = readJson("content/city-aliases.json");
  for (const [key, aliases] of Object.entries(cityAliases)) {
    assert.match(key, /^[A-Z]{3}\|/, `bad city alias key ${key}`);
    for (const a of aliases) assert.ok(typeof a === "string" && a.length > 0);
  }
  assert.ok(countryAliases.USA.includes("USA"));
  assert.ok(countryAliases.TUR.includes("Türkiye"));
  assert.ok(countryAliases.GBR.includes("England"), "England should alias to the UK");
  assert.ok(countryAliases.GBR.includes("Scotland"));
});

test("places.json lists each canonical city once (FIX 1 dedup)", () => {
  const places = readJson("src/data/places.json");
  const norm = s => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/\bst\.?(?=\s|$)/g, "saint").replace(/[^a-z0-9]+/g, " ").trim();
  const keys = places.cities.map(c => c[1] + "|" + norm(c[0]));
  assert.equal(new Set(keys).size, keys.length, "duplicate canonical city in places.json");

  // Same-city variants must fold to one canonical display name.
  const byName = new Map(places.cities.map(c => [c[1] + "|" + norm(c[0]), c[0]]));
  assert.ok(places.cities.some(c => c[0] === "New York City"));
  assert.ok(!places.cities.some(c => c[0] === "New York, NY"), "New York, NY must be an alias, not a separate place");
  assert.ok(!places.cities.some(c => c[0] === "New York"), "New York must be an alias, not a separate place");

  // Different-state US cities must stay distinct.
  const have = name => places.cities.some(c => c[0] === name);
  assert.ok(have("Portland, OR"), "Portland, OR should remain its own entry");
  assert.ok(have("Portland, ME"), "Portland, ME should remain its own entry");
});

test("no prompt lists the same canonical city twice (FIX 1 dedup)", () => {
  const daysDir = path.join(root, "src", "data", "days");
  const norm = s => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/\bst\.?(?=\s|$)/g, "saint").replace(/[^a-z0-9]+/g, " ").trim();
  for (const f of fs.readdirSync(daysDir).filter(f => f.endsWith(".json")).sort()) {
    const day = readJson(path.join("src", "data", "days", f));
    for (const p of day.prompts) {
      const keys = p.answers.map(a => a[1] + "|" + norm(a[0]));
      assert.equal(new Set(keys).size, keys.length, `${p.id} duplicate canonical answer`);
    }
  }
});

test("unsuffixed US names resolve to the principal city (no bare + state duplication)", () => {
  const places = readJson("src/data/places.json");
  const norm = s => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/\bst\.?(?=\s|$)/g, "saint").replace(/[^a-z0-9]+/g, " ").trim();
  // Only these genuinely-ambiguous names are allowed to stay bare (all are tiny
  // and obscure; the principal city is unclear): Aberdeen (SD/WA), Enterprise
  // (AL/NV), Fairmont (WV/MN), Jasper (IN/AL).
  const unclear = new Set(["aberdeen", "enterprise", "fairmont", "jasper"]);
  const groups = new Map();
  for (const c of places.cities) {
    if (c[1] !== "USA") continue;
    const m = c[0].match(/^(.*),\s*([A-Z]{2})\s*$/);
    const base = m ? norm(m[1]) : norm(c[0]);
    if (!groups.has(base)) groups.set(base, { bare: null, states: new Set() });
    const g = groups.get(base);
    if (m) g.states.add(m[2]); else g.bare = c[0];
  }
  for (const [base, g] of groups) {
    if (g.bare && g.states.size > 0) {
      assert.ok(unclear.has(base), `US base "${g.bare}" appears both bare and state-suffixed (${[...g.states].join(", ")})`);
    }
  }
  // Principal merges are concrete: no standalone "Miami", "Springfield", "Portland".
  const names = new Set(places.cities.filter(c => c[1] === "USA").map(c => c[0]));
  assert.ok(!names.has("Miami"), "bare Miami should fold into Miami, FL");
  assert.ok(!names.has("Springfield"), "bare Springfield should fold into Springfield, MA");
  assert.ok(!names.has("Portland") && !names.has("Columbia") && !names.has("Kansas City"));
});

test("source typo 'Springfield, Massachusett' is folded away", () => {
  const places = readJson("src/data/places.json");
  assert.ok(!places.cities.some(c => /massachusett/i.test(c[0])), "no city NAME should contain the source typo");
  const sfma = places.cities.find(c => c[1] === "USA" && c[0] === "Springfield, MA");
  assert.ok(sfma, "Springfield, MA should exist");
  assert.ok(sfma[3].some(a => /massachusett/i.test(a)), "the garbled source spelling should be kept as an alias");
});

test("autocomplete registry carries aliases so 'Miami' resolves to the Miami, FL entry", () => {
  const places = readJson("src/data/places.json");
  const miamiFL = places.cities.find(c => c[1] === "USA" && c[0] === "Miami, FL");
  assert.ok(miamiFL, "Miami, FL should exist");
  const aliases = (miamiFL[3] || []);
  assert.ok(aliases.some(a => String(a).toLowerCase().replace(/\s*,\s*(US|USA|United States)$/i, "").trim().toLowerCase() === "miami"), `Miami, FL aliases: ${aliases.join(", ")}`);
});

test("generated day files are current (dry-run check matches)", () => {
  // This verifies that src/data/days matches a fresh deterministic build.
  execFileSync(process.execPath, ["tools/build-days.mjs", "--check"], { cwd: root, stdio: "pipe" });
});

test("static pages reference existing local assets and scripts parse", () => {
  const pages = ["index.html", "how-to-play.html", "archive.html", "preview.html", "about.html"];
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, "src", page), "utf8");
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.match(html, /href="\.\/styles\.css"/);
    assert.match(html, /aria-current="page"/, page);
    assert.ok(html.includes("./how-to-play.html"));
    assert.ok(html.includes("./archive.html"));
    assert.ok(html.includes("./about.html#sources"));
    assert.doesNotMatch(html, /sources\.html/);
    const refs = [...html.matchAll(/(?:href|src)="\.\/([^"#?]+)"/g)].map(m => m[1]);
    for (const ref of refs) {
      assert.ok(fs.existsSync(path.join(root, "src", ref)), `${page} -> missing ${ref}`);
    }
  }
  for (const js of ["app.mjs", "game-core.mjs", "archive.mjs", "preview.mjs", "sources.mjs", "menu.mjs", "report-issue.mjs"]) {
    execFileSync(process.execPath, ["--check", path.join(root, "src", js)], { stdio: "pipe" });
  }
  const css = fs.readFileSync(path.join(root, "src", "styles.css"), "utf8");
  assert.match(css, /\.term-tip:hover::after/);
  // Mobile prompt view hides the footer so the keyboard can't trigger a scrollbar from the bottom links.
  assert.match(css, /body\.is-prompt-view \.site-footer\s*\{\s*display:\s*none;/);
  const app = fs.readFileSync(path.join(root, "src", "app.mjs"), "utf8");
  assert.match(app, /function titleHtml/);
  assert.match(app, /data-tooltip=/);
  assert.match(app, /id="nextDiveBtn"/);
  assert.match(app, /Unlock unlimited/);
  const preview = fs.readFileSync(path.join(root, "src", "preview.mjs"), "utf8");
  assert.match(preview, /formatUnit/);
  assert.match(preview, /p\.answers\[0\]/);
  assert.match(preview, /#1/);
  assert.match(preview, /preview-top/);
  assert.match(css, /\.preview-top\b/);
  assert.match(css, /\.menu-panel/);
  assert.match(css, /\.unlock-overlay/);
  assert.match(fs.readFileSync(path.join(root, "src", "how-to-play.html"), "utf8"), /hover|tooltip/i);
  for (const js of ["sync-rankd.mjs", "build-days.mjs", "lib/csv.mjs"]) {
    execFileSync(process.execPath, ["--check", path.join(root, "tools", js)], { stdio: "pipe" });
  }
});

test("shortlist metrics are synced with their source values", () => {
  const catalog = readJson("content/catalog.json").datasets;
  const metrics = readJson("content/metrics.json");
  const ids = [...metrics.country, ...metrics.city].map(m => m.id);
  for (const id of ["homeless-rate", "bar-density", "europe-box-office-2024", "sex-workers"]) {
    assert.ok(ids.includes(id), id + " configured");
    assert.ok(catalog[id], id + " synced");
  }
  const val = (id, key) => {
    const ds = catalog[id];
    const row = ds.domain === "city" ? ds.rows.find(r => r[0] === key) : ds.rows.find(r => r[0] === key);
    assert.ok(row, id + " " + key);
    return ds.domain === "city" ? row[3] : row[1];
  };
  assert.equal(catalog["homeless-rate"].rows.length, 25);
  assert.equal(val("homeless-rate", "GBR"), 583.7);
  assert.equal(val("homeless-rate", "DEU"), 582.9);
  assert.equal(val("homeless-rate", "JPN"), 2.1);
  assert.equal(catalog["bar-density"].rows.length, 33);
  assert.equal(val("bar-density", "Buenos Aires"), 366);
  assert.equal(val("bar-density", "Vienna"), 347.6);
  assert.equal(val("bar-density", "São Paulo"), 295.2);
  assert.equal(val("bar-density", "Taipei"), 2);
  assert.equal(catalog["europe-box-office-2024"].rows.length, 39);
  assert.equal(val("europe-box-office-2024", "FRA"), 1458.8);
  assert.equal(val("europe-box-office-2024", "POL"), 283.4);
  assert.equal(val("europe-box-office-2024", "RUS"), 442.8);
  assert.equal(catalog["sex-workers"].rows.length, 132);
  assert.equal(val("sex-workers", "SLE"), 3244.9);
  assert.equal(val("sex-workers", "KEN"), 346.5);
  assert.equal(val("sex-workers", "DEU"), 370);
  assert.equal(catalog["sex-workers"].sensitive, true);
  assert.equal(catalog["homeless-rate"].sensitive, false);
});
