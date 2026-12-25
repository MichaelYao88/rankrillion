import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DIST_BIN_COUNT, DIST_BIN_KM, DIST_STEPS, DIST_STEP_KM,
  erf, normalCdf, distributionParams, percentile, histogramBins,
  playerBin, averageMarker, topPercent, betterThanLabel, topLabel,
  buildDistributionModel, normalCurveWeights, distributionChartSvg, distributionCardHtml,
} from "../src/distribution.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8");
const DAYS = Array.from({ length: 500 }, (_, i) => i + 1);
const SAMPLE_SCORES = [0, 10_000, 15_000, 20_000, 35_000, 45_000, 55_000, 70_000];

test("erf and normalCdf are accurate", () => {
  assert.equal(erf(0), 0);
  assert.ok(Math.abs(erf(1) + erf(-1)) < 1e-12);
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normalCdf(1) - 0.841344746) < 1e-4);
  assert.ok(Math.abs(normalCdf(-1.96) - 0.024997895) < 1e-4);
  assert.ok(Math.abs(normalCdf(1.96) - 0.975002105) < 1e-4);
  assert.equal(normalCdf(Infinity), 1);
  assert.equal(normalCdf(-Infinity), 0);
  assert.ok(Number.isFinite(normalCdf(NaN)));
});

test("normalCurveWeights exposes the shared 56-step seeded bell curve", () => {
  for (const day of [1, 3, 42, 365]) {
    const params = distributionParams(day);
    const weights = normalCurveWeights(params);
    assert.equal(weights.length, DIST_STEPS);
    assert.deepEqual(normalCurveWeights(params), weights);
    for (const weight of weights) {
      assert.ok(Number.isFinite(weight) && weight > 0 && weight <= 1);
    }
    const maxWeight = Math.max(...weights);
    assert.ok(maxWeight > 0.99);
    const peakIndex = weights.indexOf(maxWeight);
    const expectedIndex = Math.floor(params.meanKm / DIST_STEP_KM);
    assert.ok(Math.abs(peakIndex - expectedIndex) <= 1);
  }
});

test("seeded params stay in generous ranges and are deterministic", () => {
  const means = new Set();
  const sds = new Set();
  for (const day of DAYS) {
    const params = distributionParams(day);
    assert.ok(params.meanKm >= 18_000 && params.meanKm <= 23_000, `day ${day} mean ${params.meanKm}`);
    assert.ok(params.sdKm >= 11_000 && params.sdKm <= 13_000, `day ${day} sd ${params.sdKm}`);
    assert.deepEqual(distributionParams(day), params);
    means.add(params.meanKm);
    sds.add(params.sdKm);
  }
  assert.ok(means.size > 100);
  assert.ok(sds.size > 100);
  assert.notDeepEqual(distributionParams(1), distributionParams(2));
});

test("percentile is monotonic non-decreasing across 0..70000 for many days", () => {
  for (let day = 1; day <= 120; day++) {
    let prev = -1;
    for (let km = 0; km <= 70_000; km += 500) {
      const pct = percentile(km, day);
      assert.ok(Number.isInteger(pct) && pct >= 1 && pct <= 99, `day ${day} km ${km} pct ${pct}`);
      assert.ok(pct >= prev, `day ${day} km ${km}: ${pct} < ${prev}`);
      prev = pct;
    }
    assert.equal(percentile(0, day), 1);
    assert.equal(percentile(70_000, day), 99);
  }
});

test("sample scores produce sensible percentiles across days", () => {
  for (const day of DAYS) {
    const p = Object.fromEntries(SAMPLE_SCORES.map(km => [km, percentile(km, day)]));
    assert.equal(p[0], 1);
    assert.ok(p[10_000] > p[0] && p[10_000] < 50);
    assert.ok(p[20_000] > p[10_000]);
    assert.ok(p[35_000] > 50, `day ${day} 35k -> ${p[35_000]}`);
    assert.ok(p[45_000] >= p[35_000]);
    assert.ok(p[55_000] >= p[45_000]);
    assert.ok(p[55_000] > 50);
    assert.equal(p[70_000], 99);
  }
});

test("histogram bins are normalized and playerBin/averageMarker align", () => {
  assert.equal(DIST_BIN_COUNT, 28);
  assert.equal(DIST_BIN_KM, 2_500);
  assert.equal(DIST_STEPS, 56);
  assert.equal(DIST_STEP_KM, 1_250);

  for (const day of [1, 2, 3, 30, 250, 500]) {
    const bins = histogramBins(day);
    assert.equal(bins.length, 28);
    for (const value of bins) {
      assert.ok(Number.isFinite(value) && value >= 0);
    }
    const sum = bins.reduce((total, value) => total + value, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `day ${day} sum ${sum}`);
    const avg = averageMarker(day);
    const params = distributionParams(day);
    assert.equal(avg.meanKm, params.meanKm);
    assert.equal(avg.fraction, params.meanKm / 70_000);
    assert.equal(avg.label, "Avg");
  }

  assert.equal(playerBin(0), 0);
  assert.equal(playerBin(2_499), 0);
  assert.equal(playerBin(2_500), 1);
  assert.equal(playerBin(35_000), 14);
  assert.equal(playerBin(70_000), 27);
  assert.equal(playerBin(-500), 0);
  assert.equal(playerBin(99_999), 27);
});

test("headline copy helpers clamp and read sensibly below average", () => {
  assert.equal(betterThanLabel(78), "Better than 78% of players");
  assert.equal(topPercent(78), 22);
  assert.equal(topLabel(78), "Top 22%");
  assert.equal(betterThanLabel(1), "Better than 1% of players");
  assert.equal(topPercent(99), 1);
  assert.equal(topLabel(99), "Top 1%");
  assert.equal(topPercent(1), 99);

  for (const day of [1, 3, 42, 365]) {
    const model = buildDistributionModel(5_000, day);
    assert.match(model.headline, /^Better than \d+% of players$/);
    assert.ok(model.percentile >= 1 && model.percentile <= 99);
    assert.equal(model.topPercent, 100 - model.percentile);
  }
});

test("stepped SVG chart has crisp edges, 56 steps, callout and axis labels", () => {
  for (const day of [1, 2, 3, 365]) {
    for (const km of [0, 10_000, 35_000, 45_000, 55_000, 70_000]) {
      const model = buildDistributionModel(km, day);
      const svg = distributionChartSvg(model);
      assert.match(svg, /<svg[^>]*role="img"[^>]*aria-label="[^"]+"/);
      assert.match(svg, /shape-rendering="crispEdges"/);
      assert.match(svg, /class="dist-curve"/);
      assert.match(svg, /class="dist-area"/);
      assert.ok(svg.includes(`You · ${Math.round(km).toLocaleString("en-US")} km`));
      assert.match(svg, />Avg<\/text>/);
      assert.ok(svg.includes(">0 km</text>"));
      assert.ok(svg.includes(">35,000 km</text>"));
      assert.ok(svg.includes(">70,000 km</text>"));
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
      const curve = svg.match(/<path class="dist-curve" d="([^"]+)"/)[1];
      assert.equal((curve.match(/\bH\b/g) || []).length, DIST_STEPS);
      assert.match(curve, /^[MLHVZ0-9 .-]+$/);
      if (km === 0) {
        assert.doesNotMatch(svg, /class="dist-shade"/);
      } else {
        assert.match(svg, /class="dist-shade" d="M [^"]+ V 148 Z"/);
      }
    }
  }
});

test("You callout box fits text and clamps inside the viewBox while marker stays at score", () => {
  for (const day of [1, 3, 300]) {
    const leftModel = buildDistributionModel(0, day);
    const rightModel = buildDistributionModel(70_000, day);
    const leftSvg = distributionChartSvg(leftModel);
    const rightSvg = distributionChartSvg(rightModel);
    const boxRe = /<rect class="dist-you-box" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"\/>/;
    const lineRe = /<line class="dist-you-line" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"\/>/;
    const leftBox = leftSvg.match(boxRe).slice(1).map(Number);
    const rightBox = rightSvg.match(boxRe).slice(1).map(Number);
    const rightLine = rightSvg.match(lineRe).slice(1).map(Number);
    assert.ok(leftBox[0] >= 4 && leftBox[0] + leftBox[2] <= 336);
    assert.ok(rightBox[0] >= 4 && rightBox[0] + rightBox[2] <= 336);
    assert.equal(rightLine[0], 326);
    assert.equal(rightLine[2], 326);
    assert.ok(leftBox[2] >= ("You · 0 km".length * 8));
    assert.ok(rightBox[2] >= ("You · 70,000 km".length * 8));

    const avgBoxRe = /<rect class="dist-avg-box" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"\/>/;
    const avgBox = leftSvg.match(avgBoxRe).slice(1).map(Number);
    assert.ok(avgBox[1] >= leftBox[1] + leftBox[3], "Avg label sits below You callout");
  }
});

test("card markup includes kicker, headline and accessible chart", () => {
  const html = distributionCardHtml(45_000, 3);
  assert.match(html, /class="dist-card"/);
  assert.match(html, /Distance vs other players/);
  assert.match(html, /Better than \d+% of players/);
  assert.match(html, /Top \d+%/);
  assert.match(html, /role="img"/);
  assert.match(html, /aria-label="Distance 45,000 of 70,000 km, better than \d+ percent of players\."/);
  assert.doesNotMatch(html, /NaN|undefined|Infinity/);
});

test("renderResults shows the live share card inside the Share CTA without ribbon or dist-card", () => {
  const app = read("src/app.mjs");
  assert.equal(app.includes("distributionCardHtml"), false);
  assert.match(app, /Share to IG\/FB/);
  assert.equal(app.includes("Native Share"), false);
  assert.match(app, /navigator\.share/);
  const start = app.indexOf("function renderResults()");
  const end = app.indexOf("function scoreLine(");
  assert.ok(start > 0 && end > start);
  const results = app.slice(start, end);
  assert.equal(results.includes("topic-ribbon"), false);
  assert.equal(results.includes("dist-card"), false);
  assert.equal(results.includes("distributionCardHtml"), false);
  assert.equal(results.includes("You know your"), false);
  const shareAt = results.indexOf('<div class="share-cta">');
  const inlineAt = results.indexOf("share-inline-card", shareAt);
  const btnAt = results.indexOf('id="shareResultBtn"', shareAt);
  assert.ok(shareAt > 0 && inlineAt > shareAt && btnAt > inlineAt);
  assert.ok(results.includes("Crafting your card…"));
  assert.ok(results.includes('aria-label="${esc(inlineAria)}"'));
  assert.match(results, /role="img"/);
  assert.match(results, /renderShareCard\(day, state\.results, shareUrl, \{ model: inlineModel \}\)/);
  assert.match(results, /resultsRenderToken/);
  assert.match(results, /isConnected/);
  assert.match(results, /\.catch\(/);
});

test("inline share card styles replace the removed ribbon and distribution styles", () => {
  const css = read("src/styles.css");
  assert.ok(css.includes(".share-inline-card"));
  assert.ok(css.includes(".share-inline-loading"));
  assert.match(css, /\.share-inline-card\s*\{[^}]*aspect-ratio:\s*1080\s*\/\s*1350/s);
  assert.match(css, /\.share-inline-card\s*\{[^}]*max-width:\s*440px/s);
  assert.match(css, /\.share-inline-card canvas,\s*\.share-inline-card img\s*\{[^}]*image-rendering:\s*pixelated/s);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*?\.share-inline-card \{ max-width: 100%; \}/);
  assert.equal(css.includes(".topic-ribbon"), false);
  assert.equal(css.includes(".dist-card"), false);
});
