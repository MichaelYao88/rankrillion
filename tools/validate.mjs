#!/usr/bin/env node
// Fast structural checks for content files before the slower day/test checks.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const fail = msg => { console.error("validate:", msg); process.exit(1); };

const metrics = readJson("content/metrics.json");
const frames = readJson("content/frames.json");
const catalog = readJson("content/catalog.json");
const countries = readJson("content/countries.json");

if (countries.countries.length !== 196) fail(`expected 196 countries, got ${countries.countries.length}`);
if (!/^[0-9a-f]{40}$/.test(catalog.source.commit)) fail("catalog source commit missing");
const metricIds = [...metrics.country, ...metrics.city].map(m => m.id);
if (new Set(metricIds).size !== metricIds.length) fail("duplicate metric id");
for (const id of metricIds) {
  if (!catalog.datasets[id]) fail(`metric ${id} missing from catalog`);
  if (catalog.datasets[id].sens) fail(`sensitive metric ${id} in catalog`);
  const ds = catalog.datasets[id];
  if (!ds.rows.length) fail(`metric ${id} has no rows`);
  if (!ds.src || !ds.url) fail(`metric ${id} missing source metadata`);
}
const frameIds = [...frames.country, ...frames.city].map(f => f.id);
if (new Set(frameIds).size !== frameIds.length) fail("duplicate frame id");

for (const rel of ["src/data/schedule.json", "src/data/sources.json", "src/data/places.json", "src/index.html", "src/app.mjs", "src/game-core.mjs", "src/styles.css"]) {
  if (!fs.existsSync(path.join(root, rel))) fail(`missing ${rel}`);
}
const schedule = readJson("src/data/schedule.json");
if (!Array.isArray(schedule.days) || schedule.days.length !== 30) fail("schedule should have 30 days");
for (const d of schedule.days) {
  if (!fs.existsSync(path.join(root, "src", "data", "days", d.date + ".json"))) fail(`missing day file ${d.date}`);
}
console.log(`validate ok: ${countries.countries.length} countries, ${metricIds.length} metrics, ${frameIds.length} frames, ${schedule.days.length} days`);
