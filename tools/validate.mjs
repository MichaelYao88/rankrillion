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
const sensitiveCount = [...metrics.country, ...metrics.city].filter(m => m.sensitive).length;
if (sensitiveCount < 20) fail(`expected at least 20 sensitive topics in the pool, got ${sensitiveCount}`);
for (const m of [...metrics.country, ...metrics.city]) {
  const ds = catalog.datasets[m.id];
  if (!ds) fail(`metric ${m.id} missing from catalog`);
  if (!ds.rows.length) fail(`metric ${m.id} has no rows`);
  if (!ds.src || !ds.url) fail(`metric ${m.id} missing source metadata`);
  if (!!ds.sensitive !== !!m.sensitive) fail(`metric ${m.id} sensitive flag mismatch`);
}
const frameIds = [...frames.country, ...frames.city].map(f => f.id);
if (new Set(frameIds).size !== frameIds.length) fail("duplicate frame id");
const groups = { ...readJson("content/clubs.json"), ...readJson("content/regions.json") };
for (const f of frames.country) {
  if (f.type === "club" && !groups[f.club]) fail(`frame ${f.id} has unknown group ${f.club}`);
}

for (const rel of ["src/data/schedule.json", "src/data/sources.json", "src/data/places.json", "src/data/base-tables.json", "src/data/world-map.json", "src/frame-map.mjs", "src/index.html", "src/app.mjs", "src/game-core.mjs", "src/styles.css"]) {
  if (!fs.existsSync(path.join(root, rel))) fail(`missing ${rel}`);
}
const schedule = readJson("src/data/schedule.json");
if (!Array.isArray(schedule.days) || schedule.days.length !== 30) fail("schedule should have 30 days");
for (const d of schedule.days) {
  if (!fs.existsSync(path.join(root, "src", "data", "days", d.date + ".json"))) fail(`missing day file ${d.date}`);
}
console.log(`validate ok: ${countries.countries.length} countries, ${metricIds.length} metrics (${sensitiveCount} sensitive), ${frameIds.length} frames, ${schedule.days.length} days`);
