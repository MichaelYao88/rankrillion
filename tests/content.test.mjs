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

test("metric config and catalog agree, with no sensitive datasets", () => {
  const cfg = readJson("content/metrics.json");
  const catalog = readJson("content/catalog.json");
  const ids = [...cfg.country, ...cfg.city].map(m => m.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, Object.keys(catalog.datasets).length);
  assert.match(catalog.source.commit, /^[0-9a-f]{40}$/);
  for (const domain of ["country", "city"]) {
    for (const m of cfg[domain]) {
      const ds = catalog.datasets[m.id];
      assert.ok(ds, `missing catalog dataset ${m.id}`);
      assert.equal(ds.domain, domain);
      assert.ok(ds.rows.length >= 20, `${m.id} has too few rows`);
      assert.ok(ds.src && ds.url && ds.stat && ds.unit !== undefined, `${m.id} metadata`);
      assert.match(ds.url, /^https?:\/\//);
      assert.equal(ds.sens, undefined, "sensitive flag should never be present");
      assert.notEqual(ds.sensitive, true);
      assert.ok(m.title.length > 1);
      assert.ok(["high", "low"].includes(m.direction));
      assert.ok(m.deep.length > 5);
    }
  }
  assert.equal(cfg.city.length, 19);
  assert.ok(cfg.country.length >= 50);
});

test("frames are well formed and uniquely identified", () => {
  const frames = readJson("content/frames.json");
  const clubs = readJson("content/clubs.json");
  const countrySet = new Set(readJson("content/countries.json").countries.map(c => c.iso3));
  const all = [...frames.country, ...frames.city];
  assert.equal(new Set(all.map(f => f.id)).size, all.length);
  const countryIds = new Set(frames.country.map(f => f.id));
  const cityIds = new Set(frames.city.map(f => f.id));
  const countryById = new Map(frames.country.map(f => [f.id, f]));
  for (const [clubId, club] of Object.entries(clubs)) {
    assert.ok(club.label && club.rule && club.source, clubId);
    assert.match(club.sourceUrl, /^https?:\/\//);
    assert.ok(club.members.length >= 20, `${clubId} has fewer than 20 members`);
    assert.equal(new Set(club.members).size, club.members.length, `${clubId} duplicate members`);
    for (const m of club.members) assert.ok(countrySet.has(m), `${clubId} bad member ${m}`);
  }
  const resolve = f => {
    if (f.type === "club") {
      assert.ok(clubs[f.club], `${f.id} missing club ${f.club}`);
      const club = clubs[f.club];
      return { ...f, rule: f.rule || club.rule, ruleShort: f.ruleShort || club.label, source: f.source || club.source, sourceUrl: f.sourceUrl || club.sourceUrl };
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
  const countryFrames = ["rich", "very-rich", "middle-income", "lower-income", "africa", "asia", "europe", "north-america", "south-america", "oceania", "latin-america", "landlocked", "mediterranean", "microstates", "small-countries", "big-countries", "giant-countries", "monarchies", "female-leader", "mcdonalds", "no-mcdonalds", "southern-hemisphere", "eu", "oecd", "nato", "arab-league", "former-communist", "island-nations", "english-speaking", "french-speaking", "spanish-speaking", "drives-left"];
  for (const id of countryFrames) assert.ok(countryIds.has(id), `missing country frame ${id}`);
  // Interpreting-a-dataset thresholds were removed: frames must be recognisable groups.
  for (const id of ["high-renewables", "high-obesity", "high-forest", "high-internet", "fast-growers", "full-democracies", "nuclear-power", "young-countries", "aging-countries", "multi-timezone"]) {
    assert.equal(countryIds.has(id), false, `unexpected data-threshold frame ${id}`);
  }
  for (const id of ["cities", "capitals", "megacities", "big-metros", "million-plus", "in-rich", "in-very-rich", "in-asia", "in-europe", "in-africa", "in-usa", "in-eu", "in-oecd", "in-nato", "in-arab-league", "in-former-communist", "in-island-nations", "in-drives-left", "capital-rich", "megacity-asia", "megacity-rich", "capital-landlocked"]) {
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
    assert.equal(c.length, 3);
    assert.match(c[1], /^[A-Z]{3}$/);
    assert.ok(c[0]);
  }
  for (const c of places.cities) {
    assert.equal(c.length, 3);
    assert.match(c[1], /^[A-Z]{3}$/);
    assert.ok(c[0]);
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
});

test("generated day files are current (dry-run check matches)", () => {
  // This verifies that src/data/days matches a fresh deterministic build.
  execFileSync(process.execPath, ["tools/build-days.mjs", "--check"], { cwd: root, stdio: "pipe" });
});

test("static pages reference existing local assets and scripts parse", () => {
  const pages = ["index.html", "how-to-play.html", "archive.html", "sources.html", "about.html"];
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, "src", page), "utf8");
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.match(html, /href="\.\/styles\.css"/);
    assert.match(html, /aria-current="page"/, page);
    assert.ok(html.includes("./how-to-play.html"));
    assert.ok(html.includes("./archive.html"));
    assert.ok(html.includes("./sources.html"));
    const refs = [...html.matchAll(/(?:href|src)="\.\/([^"#?]+)"/g)].map(m => m[1]);
    for (const ref of refs) {
      assert.ok(fs.existsSync(path.join(root, "src", ref)), `${page} -> missing ${ref}`);
    }
  }
  for (const js of ["app.mjs", "game-core.mjs", "archive.mjs", "sources.mjs"]) {
    execFileSync(process.execPath, ["--check", path.join(root, "src", js)], { stdio: "pipe" });
  }
  for (const js of ["sync-rankd.mjs", "build-days.mjs", "lib/csv.mjs"]) {
    execFileSync(process.execPath, ["--check", path.join(root, "tools", js)], { stdio: "pipe" });
  }
});
