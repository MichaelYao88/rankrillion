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
  const all = [...frames.country, ...frames.city];
  assert.equal(new Set(all.map(f => f.id)).size, all.length);
  const countryIds = new Set(frames.country.map(f => f.id));
  const cityIds = new Set(frames.city.map(f => f.id));
  for (const f of all) {
    assert.ok(f.id && f.label && f.articleNoun && f.rule && f.ruleShort && f.source);
    assert.match(f.sourceUrl, /^https?:\/\//);
    if (f.type === "cityCountry") assert.ok(countryIds.has(f.countryFrame), f.id);
    if (f.type === "cityAllOf") for (const id of f.allOf) assert.ok(cityIds.has(id), `${f.id} -> ${id}`);
    for (const m of f.avoidMetrics || []) assert.ok(m.length > 0);
  }
  const countryFrames = ["rich", "very-rich", "middle-income", "lower-income", "africa", "asia", "europe", "landlocked", "monarchies", "microstates", "big-countries", "female-leader", "mcdonalds", "no-mcdonalds", "young-countries", "aging-countries", "full-democracies", "nuclear-power", "fast-growers", "high-obesity", "high-renewables", "high-forest", "southern-hemisphere", "multi-timezone", "high-internet"];
  for (const id of countryFrames) assert.ok(countryIds.has(id), `missing country frame ${id}`);
  for (const id of ["capitals", "megacities", "big-metros", "million-plus", "high-elevation", "rainy", "dry", "sunny", "snowy", "freezing", "warm-winters", "metros", "skyscraper-cities", "polluted", "in-rich", "in-asia", "in-usa", "capital-rich", "megacity-asia"]) {
    assert.ok(cityIds.has(id), `missing city frame ${id}`);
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
