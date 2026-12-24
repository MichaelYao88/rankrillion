import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FRAMELESS_MAP_MAX_COUNTRIES, eligibleCountrySet, shouldShowFrameMap,
  frameMapViewBox, frameMapHtml, parsePath,
} from "../src/frame-map.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const map = readJson("src/data/world-map.json");
const countries = readJson("content/countries.json").countries;
const daysDir = path.join(root, "src", "data", "days");
const days = fs.readdirSync(daysDir).filter(f => f.endsWith(".json")).sort().map(f => readJson(path.join("src", "data", "days", f)));
const prompts = days.flatMap(d => d.prompts.map(p => ({ date: d.date, p })));

test("world-map.json covers all 196 countries with a polygon and stays small", () => {
  assert.equal(countries.length, 196);
  for (const c of countries) {
    assert.ok(map.countries[c.iso3], "missing polygon for " + c.iso3);
    const rings = parsePath(map.countries[c.iso3]);
    assert.ok(rings.length > 0 && rings.every(r => r.length >= 3), "unparseable path for " + c.iso3);
  }
  for (const iso of ["HKG", "TWN", "NCL", "PRI"]) assert.ok(map.countries[iso], "missing territory polygon " + iso);
  assert.ok(map.countries.MAC, "missing territory polygon MAC");
  assert.equal(Object.keys(map.countries).length, 201);
  for (const iso of ["SGP", "MLT", "MCO", "LUX", "BHR", "MDV", "VAT", "BRB", "ATG", "SYC", "TON", "PLW"]) {
    assert.ok(Array.isArray(map.dots[iso]), "missing marker dot for " + iso);
  }
  for (const [iso, [x, y]] of Object.entries(map.dots)) {
    assert.ok(map.countries[iso], "dot for unknown country " + iso);
    assert.ok(x >= 0 && x <= map.viewBox[2] && y >= 0 && y <= map.viewBox[3], "dot out of bounds " + iso);
  }
  assert.ok(!map.countries.ATA, "Antarctica should be omitted");
  const bytes = fs.statSync(path.join(root, "src/data/world-map.json")).size;
  assert.ok(bytes < 140 * 1024, "world-map.json too large: " + bytes);
});

test("relative path encoding round-trips to plausible coordinates", () => {
  // India should sit in South Asia: lon ~68-97E => x ~2480-2770, lat ~8-36N => y ~480-760.
  const pts = parsePath(map.countries.IND).flat();
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  assert.ok(Math.min(...xs) > 2250 && Math.max(...xs) < 2800, "IND x range " + Math.min(...xs) + "-" + Math.max(...xs));
  assert.ok(Math.min(...ys) > 450 && Math.max(...ys) < 800, "IND y range " + Math.min(...ys) + "-" + Math.max(...ys));
  for (const [iso, d] of Object.entries(map.countries)) {
    for (const [x, y] of parsePath(d).flat()) {
      assert.ok(x >= -1 && x <= 3601 && y >= -60 && y <= 1411, iso + " point out of range " + x + "," + y);
    }
  }
});

test("every eligible answer country in every day can be drawn on the map", () => {
  for (const { date, p } of prompts) {
    for (const iso of eligibleCountrySet(p)) {
      assert.ok(map.countries[iso] || map.dots[iso], date + " " + p.id + " eligible " + iso + " missing from map");
    }
  }
});

test("map shows on every framed prompt and on frameless prompts with a partial subset", () => {
  let framed = 0, framelessShown = 0, framelessHidden = 0;
  for (const { date, p } of prompts) {
    const frameless = !!p.frameless || !!p.frame.frameless;
    const n = eligibleCountrySet(p).size;
    const show = shouldShowFrameMap(p);
    if (!frameless) { assert.equal(show, true, date + " framed " + p.frame.id); framed++; }
    else if (n < FRAMELESS_MAP_MAX_COUNTRIES) { assert.equal(show, true); framelessShown++; }
    else { assert.equal(show, false, date + " frameless with " + n); framelessHidden++; }
  }
  assert.ok(framed > 150 && framelessShown > 0 && framelessHidden > 0);
});

test("rendered map highlights exactly the eligible countries and has no names", () => {
  const sample = prompts.map(x => x.p).find(p => p.domain === "country" && !p.frameless && p.answers.length >= 18);
  assert.ok(sample, "a framed country prompt exists");
  const html = frameMapHtml(map, sample);
  const elig = eligibleCountrySet(sample);
  assert.ok(elig.size >= 18, "framed country prompt should have a real set of countries");
  const copies = (html.match(/<g class="fm-land">/g) || []).length;
  const hi = (html.match(/<g class="fm-hi">(.*?)<\/g>/s) || ["", ""])[1];
  assert.equal((hi.match(/<path/g) || []).length, elig.size * copies);
  assert.match(html, new RegExp("Highlighted: eligible countries \\(" + elig.size + "\\)"));
  const svg = html.match(/<svg[\s\S]*<\/svg>/)[0];
  assert.doesNotMatch(svg, /<title|<text/);
  for (const c of countries) assert.ok(!svg.includes(">" + c.name + "<"), "country name leaked: " + c.name);
  assert.doesNotMatch(svg, /<path[^>]*(title|aria-label|data-tooltip)/);
  const nearWorld = prompts.map(x => x.p).find(p => (!!p.frameless || !!p.frame.frameless) && eligibleCountrySet(p).size >= FRAMELESS_MAP_MAX_COUNTRIES);
  assert.ok(nearWorld, "a frameless near-world prompt exists");
  assert.equal(frameMapHtml(map, nearWorld), "", "frameless near-world prompt should not show map");
  assert.equal(frameMapHtml(null, sample), "");
});

test("regional prompts zoom in, global sets show the world, dateline sets wrap", () => {
  const regions = readJson("content/regions.json");
  const clubs = readJson("content/clubs.json");
  const fixture = (id, members) => ({ frame: { id }, answers: members.map(iso => ["x", iso]) });
  const saMembers = regions["south-asia"].members;
  for (const iso of ["AFG", "IRN", "IND"]) assert.ok(saMembers.includes(iso), "south asia should include " + iso);
  const sa = frameMapViewBox(map, eligibleCountrySet(fixture("south-asia", saMembers)));
  assert.equal(sa.world, false);
  assert.ok(sa.w < map.viewBox[2] * 0.5, "south asia should zoom in, got width " + sa.w);
  const fr = frameMapViewBox(map, eligibleCountrySet(fixture("french-speaking", clubs["french-speaking"].members)));
  assert.equal(fr.world, true);
  const oceania = countries.filter(c => c.continent === "Oceania").map(c => c.iso3);
  const oc = frameMapViewBox(map, eligibleCountrySet(fixture("oceania", oceania)));
  assert.equal(oc.world, false);
  assert.equal(oc.wrap, true, "Oceania spans the antimeridian");
  const ocHtml = frameMapHtml(map, fixture("oceania", oceania));
  assert.equal((ocHtml.match(/<g class="fm-land">/g) || []).length, 3);
  for (const { p } of prompts) {
    if (!shouldShowFrameMap(p)) continue;
    const vb = frameMapViewBox(map, eligibleCountrySet(p));
    assert.ok(vb.w > 0 && vb.h > 0 && vb.y >= 0 && vb.y + vb.h <= map.viewBox[3] + 0.5, "bad viewBox " + JSON.stringify(vb));
  }
});
