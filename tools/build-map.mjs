#!/usr/bin/env node
// Build the static world-outline asset used by the eligible-country frame map.
//
//   node tools/build-map.mjs <ne_50m_admin_0_countries.geojson> [ne_110m_admin_0_countries.geojson] [--write|--check]
//
// Source: Natural Earth 1:50m Admin 0 countries (public domain), plus Natural
// Earth 1:110m for Kosovo (not in the 50m file). Output: src/data/world-map.json
//   { projection, viewBox, countries: { ISO3: "M..Z" }, dots: { ISO3: [x, y] } }
// Equirectangular projection, 10 units per degree: x = (lon + 180) * 10,
// y = (LAT_TOP - lat) * 10. Antarctica is omitted. Countries whose drawn
// shapes are tiny also get a marker dot so they stay visible.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).filter(a => !a.startsWith("--"));
const WRITE = process.argv.includes("--write");
const CHECK = process.argv.includes("--check");
if (!args[0]) { console.error("usage: node tools/build-map.mjs <ne_50m.geojson> [ne_110m.geojson] [--write|--check]"); process.exit(2); }

const SCALE = 10;
const LAT_TOP = 84;
const LAT_BOTTOM = -57;
const WIDTH = 360 * SCALE;
const HEIGHT = (LAT_TOP - LAT_BOTTOM) * SCALE;
const TOLERANCE = 1.5;        // Douglas-Peucker tolerance in projected units (~0.09 deg)
const MIN_RING_AREA = 0.35;   // drop tiny island rings below this projected area
const DOT_MAX_EXTENT = 9;     // countries whose largest shape is smaller than this get a dot
const DOT_MAX_AREA = 22;

const countries = JSON.parse(fs.readFileSync(path.join(root, "content/countries.json"), "utf8")).countries;
// Territories that appear as the country of city answers (Hong Kong, Macau, Taiwan,
// New Caledonia, Puerto Rico) are drawn too so city prompts highlight them.
const TERRITORIES = ["HKG", "MAC", "TWN", "NCL", "PRI"];
const canonical = new Set([...countries.map(c => c.iso3), ...TERRITORIES]);
const byIso = new Map(countries.map(c => [c.iso3, c]));

const OVERRIDE = { KOS: "XKX", SOL: "SOM", CYN: "CYP", SAH: null, SDS: "SSD", PSX: "PSE" };

function featureIso(props) {
  for (const k of ["ISO_A3_EH", "ISO_A3", "ADM0_A3"]) {
    const v = props[k];
    if (v && canonical.has(v)) return v;
  }
  for (const k of ["ADM0_A3", "BRK_A3", "GU_A3", "SOV_A3"]) {
    const v = props[k];
    if (v in OVERRIDE) return OVERRIDE[v];
    if (v && canonical.has(v)) return v;
  }
  return null;
}


// Compact relative SVG path: "M x y l dx dy dx dy ... Z", with spaces dropped
// where the next number starts with "-" or ".". SVG renders this natively.
const fmt = v => { const s = String(Math.round(v * 10) / 10); return s.startsWith("0.") ? s.slice(1) : s.startsWith("-0.") ? "-" + s.slice(2) : s; };
function encodeRing(input) {
  let pts = input;
  if (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts = pts.slice(0, -1);
  let out = "M" + fmt(pts[0][0]) + " " + fmt(pts[0][1]);
  let [px0, py0] = pts[0];
  const deltas = [];
  for (let i = 1; i < pts.length; i++) {
    const dx = Math.round((pts[i][0] - px0) * 10) / 10, dy = Math.round((pts[i][1] - py0) * 10) / 10;
    px0 = pts[i][0]; py0 = pts[i][1];
    if (dx !== 0 || dy !== 0) deltas.push([dx, dy]);
  }
  if (deltas.length) {
    out += "l";
    deltas.forEach(([dx, dy], i) => {
      const a = fmt(dx), b = fmt(dy);
      out += (i > 0 ? " " : "") + a + " " + b;
    });
  }
  return out + "Z";
}

const px = lon => (lon + 180) * SCALE;
const py = lat => (LAT_TOP - Math.max(LAT_BOTTOM, Math.min(LAT_TOP, lat))) * SCALE;

function polygonsOf(geom) {
  if (!geom) return [];
  if (geom.type === "Polygon") return [geom.coordinates];
  if (geom.type === "MultiPolygon") return geom.coordinates;
  return [];
}

// Split a ring where it jumps across the antimeridian, clipping at +/-180.
function splitAntimeridian(ring) {
  const crosses = ring.some((p, i) => i > 0 && Math.abs(p[0] - ring[i - 1][0]) > 180);
  if (!crosses) return [ring];
  // Unwrap longitudes into a continuous range, then clip into 360-degree bands.
  const un = [ring[0].slice()];
  for (let i = 1; i < ring.length; i++) {
    let lon = ring[i][0];
    const prev = un[i - 1][0];
    while (lon - prev > 180) lon -= 360;
    while (prev - lon > 180) lon += 360;
    un.push([lon, ring[i][1]]);
  }
  const lons = un.map(p => p[0]);
  const minBand = Math.floor((Math.min(...lons) + 180) / 360);
  const maxBand = Math.floor((Math.max(...lons) + 180) / 360);
  const out = [];
  for (let band = minBand; band <= maxBand; band++) {
    const shift = -band * 360;
    const lo = -180, hi = 180;
    const pts = un.map(([lon, lat]) => [lon + shift, lat]);
    // Sutherland-Hodgman against the two vertical lines.
    const clip = (poly, inside, intersect) => {
      const res = [];
      for (let i = 0; i < poly.length; i++) {
        const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
        const cin = inside(cur), pin = inside(prev);
        if (cin) { if (!pin) res.push(intersect(prev, cur)); res.push(cur); }
        else if (pin) res.push(intersect(prev, cur));
      }
      return res;
    };
    const at = x => (a, b) => [x, a[1] + (b[1] - a[1]) * ((x - a[0]) / (b[0] - a[0]))];
    let clipped = clip(pts, p => p[0] >= lo, at(lo));
    if (clipped.length) clipped = clip(clipped, p => p[0] <= hi, at(hi));
    if (clipped.length >= 3) out.push(clipped);
  }
  return out;
}

function dp(points, tol) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [x1, y1] = points[a], [x2, y2] = points[b];
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i];
      const d = len === 0 ? Math.hypot(x - x1, y - y1) : Math.abs(dy * x - dx * y + x2 * y1 - y2 * x1) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

const r1 = v => Math.round(v * 10) / 10;
function ringArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] * pts[i][1]) - (pts[i][0] * pts[j][1]);
  return Math.abs(a / 2);
}

const shapes = new Map(); // iso3 -> [{pts, area}]
function addFeature(feature) {
  const iso = featureIso(feature.properties);
  if (!iso || iso === "ATA") return;
  for (const poly of polygonsOf(feature.geometry)) {
    const outer = poly[0];
    if (!outer) continue;
    for (const piece of splitAntimeridian(outer)) {
      let pts = piece.map(([lon, lat]) => [px(lon), py(lat)]);
      // drop consecutive duplicates
      pts = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
      if (pts.length < 4) continue;
      const rawArea = ringArea(pts);
      let simp = dp(pts, TOLERANCE).map(([x, y]) => [r1(x), r1(y)]);
      simp = simp.filter((p, i) => i === 0 || p[0] !== simp[i - 1][0] || p[1] !== simp[i - 1][1]);
      if (simp.length < 4) {
        // keep tiny shapes as their bounding box so small islands survive
        if (rawArea <= 0) continue;
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        const x0 = r1(Math.min(...xs)), x1 = r1(Math.max(...xs)), y0 = r1(Math.min(...ys)), y1 = r1(Math.max(...ys));
        simp = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
      }
      const area = Math.max(ringArea(simp), rawArea * 0.5);
      if (!shapes.has(iso)) shapes.set(iso, []);
      shapes.get(iso).push({ pts: simp, area: rawArea });
    }
  }
}

const g50 = JSON.parse(fs.readFileSync(args[0], "utf8"));
for (const f of g50.features) addFeature(f);
if (args[1]) {
  const g110 = JSON.parse(fs.readFileSync(args[1], "utf8"));
  for (const f of g110.features) {
    const iso = featureIso(f.properties);
    if (iso && !shapes.has(iso)) addFeature(f);
  }
}

const out = { source: "Natural Earth 1:50m Admin 0 – Countries (public domain), plus 1:110m for Kosovo", projection: "equirectangular", scale: SCALE, latTop: LAT_TOP, latBottom: LAT_BOTTOM, viewBox: [0, 0, WIDTH, HEIGHT], countries: {}, dots: {} };
let dropped = 0;
for (const iso of [...shapes.keys()].sort()) {
  let rings = shapes.get(iso);
  const biggest = Math.max(...rings.map(r => r.area));
  const kept = rings.filter(r => r.area >= MIN_RING_AREA || r.area === biggest);
  dropped += rings.length - kept.length;
  out.countries[iso] = kept.map(({ pts }) => encodeRing(pts)).join("");
}
// Dots: tiny polygon countries + every canonical country with no polygon, placed at its capital.
for (const c of countries) {
  const rings = shapes.get(c.iso3);
  let tiny = !rings;
  if (rings) {
    const xs = [], ys = [];
    let area = 0;
    for (const r of rings) { for (const p of r.pts) { xs.push(p[0]); ys.push(p[1]); } area += r.area; }
    const ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    tiny = ext < DOT_MAX_EXTENT || area < DOT_MAX_AREA;
  }
  if (!tiny) continue;
  if (Number.isFinite(c.capitalLon) && Number.isFinite(c.capitalLat)) {
    out.dots[c.iso3] = [r1(px(c.capitalLon)), r1(py(c.capitalLat))];
  } else if (rings) {
    // No capital coordinates (e.g. Vatican City): use the centre of its largest shape.
    const big = rings.reduce((a, b) => (b.area > a.area ? b : a));
    const xs = big.pts.map(p => p[0]), ys = big.pts.map(p => p[1]);
    out.dots[c.iso3] = [r1((Math.min(...xs) + Math.max(...xs)) / 2), r1((Math.min(...ys) + Math.max(...ys)) / 2)];
  }
}
for (const iso of TERRITORIES) {
  const rings = shapes.get(iso);
  if (!rings || out.dots[iso]) continue;
  const xs = [], ys = [];
  let area = 0;
  for (const r of rings) { for (const p of r.pts) { xs.push(p[0]); ys.push(p[1]); } area += r.area; }
  const ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (ext < DOT_MAX_EXTENT || area < DOT_MAX_AREA) out.dots[iso] = [r1((Math.min(...xs) + Math.max(...xs)) / 2), r1((Math.min(...ys) + Math.max(...ys)) / 2)];
}
const missing = [...countries.map(c => c.iso3), ...TERRITORIES].filter(iso => !out.countries[iso] && !out.dots[iso]);
const text = JSON.stringify(out) + "\n";
const dest = path.join(root, "src/data/world-map.json");
console.log(`polygons: ${Object.keys(out.countries).length}, dots: ${Object.keys(out.dots).length}, dropped tiny rings: ${dropped}, bytes: ${text.length}`);
console.log("dots:", Object.keys(out.dots).join(" "));
console.log("no polygon:", countries.map(c => c.iso3).filter(iso => !out.countries[iso]).join(" "));
if (missing.length) { console.error("missing coverage:", missing.join(" ")); process.exit(1); }
if (CHECK) {
  const old = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : null;
  if (old !== text) { console.error("world-map.json is stale"); process.exit(1); }
  console.log("world-map.json up to date");
} else if (WRITE) {
  fs.writeFileSync(dest, text);
  console.log("wrote", dest);
}
