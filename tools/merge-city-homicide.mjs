#!/usr/bin/env node
// Merge the UNODC 2023 city-level intentional homicide rates (content/city-homicide-unodc-2023.json)
// into the worldwide Wikipedia city homicide dataset in content/catalog.json.
//
//   node tools/merge-city-homicide.mjs
//
// Existing Wikipedia rows win when a city appears in both sources; UNODC rows
// only fill gaps (mostly European cities not in the Wikipedia list).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const catalog = readJson("content/catalog.json");
const countries = new Map(readJson("content/countries.json").countries.map(c => [c.iso3, c]));
const extra = readJson("content/city-homicide-unodc-2023.json");
const ds = catalog.datasets["city-homicide-world"];
if (!ds) throw new Error("missing city-homicide-world dataset");

const seen = new Set(ds.rows.map(r => r[1] + "|" + norm(r[0])));
const added = [];
for (const [name, iso3, value] of extra.rows) {
  const key = iso3 + "|" + norm(name);
  if (seen.has(key)) continue;
  const country = countries.get(iso3);
  if (!country) throw new Error(`unknown ISO3 ${iso3} for ${name}`);
  seen.add(key);
  added.push([name, iso3, country.emoji || "", value]);
}
// Keep the combined table sorted high-to-low by rate so the source file reads cleanly;
// build-days re-ranks deterministically anyway.
ds.rows = [...ds.rows, ...added].sort((a, b) => b[3] - a[3] || a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
ds.rankdTitle = "City Homicide (Wikipedia worldwide + UNODC 2023)";
ds.stat = "Intentional homicides per 100,000 residents";
ds.unit = "per 100k";
ds.year = "2017–2024 (UNODC rows: 2023)";
ds.src = "Wikipedia: List of cities by homicide rate; UNODC city-level intentional homicide data (2023)";
ds.url = "https://en.wikipedia.org/wiki/List_of_cities_by_homicide_rate";
ds.caveat = "Merged from two public sources: Wikipedia's worldwide list (the 2023–2024 ranking of the 50 highest-rate cities plus its broader \"Other statistics\" table, latest year 2017–2024 per city) and UNODC's official city-level intentional homicide rates for cities reporting 2023 (mostly Europe). Where a city appears in both, the Wikipedia row is kept. City boundaries, reporting years and police-recording practices differ by country; UNODC figures come from national authorities and may use a different city definition than the Wikipedia table.";
ds.origin = {
  source: "wikipedia + unodc",
  page: "List of cities by homicide rate; Victims of Intentional homicide – city level data",
  retrieved: extra.retrieved || "2026-12-24",
  note: "Wikipedia worldwide table merged with UNODC 2023 city-level rates (content/city-homicide-unodc-2023.json). Replaces the retired 5-city mixed-source table."
};

fs.writeFileSync(path.join(root, "content/catalog.json"), JSON.stringify(catalog) + "\n");
console.log(`city-homicide-world: ${ds.rows.length} rows (${added.length} added from UNODC 2023)`);
