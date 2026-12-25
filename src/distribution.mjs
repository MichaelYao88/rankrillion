import { MAX_DISTANCE_KM } from "./game-core.mjs";

export const DIST_BIN_COUNT = 28;
export const DIST_BIN_KM = 2_500;
export const DIST_STEPS = 56;
export const DIST_STEP_KM = MAX_DISTANCE_KM / DIST_STEPS;

const MEAN_MIN = 18_000;
const MEAN_SPAN = 5_001;
const SD_MIN = 11_000;
const SD_SPAN = 2_001;

const VIEW_W = 340;
const VIEW_H = 188;
const PAD_L = 14;
const PAD_R = 326;
const PLOT_W = PAD_R - PAD_L;
const BASELINE = 148;
const PLOT_TOP = 38;
const PLOT_H = BASELINE - PLOT_TOP;
const STEP_W = PLOT_W / DIST_STEPS;
const YOU_FONT = 8;
const YOU_H = 20;
const YOU_PAD = 5;

function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function num(value) {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function clampScore(scoreKm) {
  const raw = Number(scoreKm);
  const value = Number.isFinite(raw) ? raw : 0;
  return clamp(value, 0, MAX_DISTANCE_KM);
}

function clampPct(pct) {
  const raw = Number(pct);
  const value = Number.isFinite(raw) ? Math.round(raw) : 1;
  return clamp(value, 1, 99);
}

function formatKm(km) {
  return Math.round(km).toLocaleString("en-US");
}

export function erf(x) {
  if (!Number.isFinite(x)) return x > 0 ? 1 : x < 0 ? -1 : 0;
  if (x === 0) return 0;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t
    - 0.284496736) * t + 0.254829592) * t);
  return sign * (1 - poly * Math.exp(-ax * ax));
}

export function normalCdf(z) {
  if (z === Infinity) return 1;
  if (z === -Infinity) return 0;
  if (!Number.isFinite(z)) return 0;
  return clamp(0.5 * (1 + erf(z / Math.SQRT2)), 0, 1);
}

export function distributionParams(dayNumber) {
  const key = dayNumber == null ? "" : String(dayNumber);
  const h = hash32(`rankrillion|dist|${key}`);
  const meanKm = MEAN_MIN + (h % MEAN_SPAN);
  const sdKm = SD_MIN + ((h >>> 16) % SD_SPAN);
  return { dayNumber: key, meanKm, sdKm };
}

function truncatedShare(scoreKm, params) {
  const { meanKm, sdKm } = params;
  const lo = normalCdf((0 - meanKm) / sdKm);
  const hi = normalCdf((MAX_DISTANCE_KM - meanKm) / sdKm);
  const span = hi - lo;
  if (!(span > 0)) return 0;
  const at = normalCdf((clampScore(scoreKm) - meanKm) / sdKm);
  return clamp((at - lo) / span, 0, 1);
}

export function percentile(scoreKm, dayNumber) {
  const share = truncatedShare(scoreKm, distributionParams(dayNumber));
  return clamp(Math.round(share * 100), 1, 99);
}

export function histogramBins(dayNumber) {
  const params = distributionParams(dayNumber);
  const lo = normalCdf((0 - params.meanKm) / params.sdKm);
  const hi = normalCdf((MAX_DISTANCE_KM - params.meanKm) / params.sdKm);
  const span = hi - lo;
  const bins = [];
  for (let i = 0; i < DIST_BIN_COUNT; i++) {
    const start = i * DIST_BIN_KM;
    const end = (i + 1) * DIST_BIN_KM;
    const a = normalCdf((start - params.meanKm) / params.sdKm);
    const b = normalCdf((end - params.meanKm) / params.sdKm);
    bins.push(span > 0 ? clamp((b - a) / span, 0, 1) : 0);
  }
  const sum = bins.reduce((total, value) => total + value, 0);
  return sum > 0 ? bins.map(value => value / sum) : bins;
}

export function playerBin(scoreKm) {
  const score = clampScore(scoreKm);
  return clamp(Math.floor(score / DIST_BIN_KM), 0, DIST_BIN_COUNT - 1);
}

export function averageMarker(dayNumber) {
  const { meanKm } = distributionParams(dayNumber);
  return { meanKm, fraction: meanKm / MAX_DISTANCE_KM, label: "Avg" };
}

export function topPercent(pct) {
  return clamp(100 - clampPct(pct), 1, 99);
}

export function betterThanLabel(pct) {
  return `Better than ${clampPct(pct)}% of players`;
}

export function topLabel(pct) {
  return `Top ${topPercent(pct)}%`;
}

export function buildDistributionModel(scoreKm, dayNumber) {
  const score = clampScore(scoreKm);
  const params = distributionParams(dayNumber);
  const pct = percentile(score, dayNumber);
  const top = topPercent(pct);
  return {
    dayNumber: params.dayNumber,
    scoreKm: score,
    percentile: pct,
    topPercent: top,
    params,
    bins: histogramBins(dayNumber),
    playerBin: playerBin(score),
    average: averageMarker(dayNumber),
    scoreFraction: score / MAX_DISTANCE_KM,
    kicker: "Distance vs other players",
    headline: betterThanLabel(pct),
    topLabel: topLabel(pct),
    ariaLabel: `Distance ${formatKm(score)} of ${formatKm(MAX_DISTANCE_KM)} km, better than ${pct} percent of players.`,
  };
}

export function normalCurveWeights(params, steps = DIST_STEPS) {
  const count = Math.max(1, Math.round(Number(steps) || DIST_STEPS));
  const stepKm = MAX_DISTANCE_KM / count;
  const weights = [];
  for (let i = 0; i < count; i++) {
    const midKm = (i + 0.5) * stepKm;
    const z = (midKm - params.meanKm) / params.sdKm;
    weights.push(Math.exp(-0.5 * z * z));
  }
  return weights;
}

function curveHeights(params) {
  return normalCurveWeights(params).map(weight => BASELINE - weight * PLOT_H);
}

function steppedLinePath(ys) {
  let d = `M ${num(PAD_L)} ${num(ys[0])}`;
  for (let i = 0; i < ys.length; i++) {
    const x1 = PAD_L + (i + 1) * STEP_W;
    d += ` H ${num(x1)}`;
    if (i + 1 < ys.length) d += ` V ${num(ys[i + 1])}`;
  }
  return d;
}

function steppedAreaPath(ys) {
  let d = `M ${num(PAD_L)} ${num(BASELINE)} L ${num(PAD_L)} ${num(ys[0])}`;
  for (let i = 0; i < ys.length; i++) {
    const x1 = PAD_L + (i + 1) * STEP_W;
    d += ` H ${num(x1)}`;
    if (i + 1 < ys.length) d += ` V ${num(ys[i + 1])}`;
  }
  return `${d} V ${num(BASELINE)} Z`;
}

function steppedShadePath(ys, scoreKm) {
  if (scoreKm <= 0) return "";
  const exact = scoreKm / DIST_STEP_KM;
  const full = Math.min(ys.length, Math.floor(exact));
  const partialKm = scoreKm - full * DIST_STEP_KM;
  let d = `M ${num(PAD_L)} ${num(BASELINE)} L ${num(PAD_L)} ${num(ys[0])}`;
  for (let i = 0; i < full; i++) {
    const x1 = PAD_L + (i + 1) * STEP_W;
    d += ` H ${num(x1)}`;
    if (i + 1 < full) d += ` V ${num(ys[i + 1])}`;
  }
  if (partialKm > 1e-9 && full < ys.length) {
    if (full > 0) d += ` V ${num(ys[full])}`;
    const scoreX = PAD_L + (full + partialKm / DIST_STEP_KM) * STEP_W;
    d += ` H ${num(scoreX)}`;
  }
  return `${d} V ${num(BASELINE)} Z`;
}

function curveYAt(ys, scoreKm) {
  if (scoreKm >= MAX_DISTANCE_KM) return ys[ys.length - 1];
  const index = clamp(Math.floor(scoreKm / DIST_STEP_KM), 0, ys.length - 1);
  return ys[index];
}

function avgLabelBox(meanX) {
  const width = 30;
  const height = 16;
  const x = clamp(meanX - width / 2, 4, VIEW_W - 4 - width);
  const y = BASELINE - 24;
  return { x, y, width, height };
}

function youCallout(model, scoreX) {
  const text = `You · ${formatKm(model.scoreKm)} km`;
  const width = Math.ceil(text.length * YOU_FONT + YOU_PAD * 2);
  const x = clamp(scoreX - width / 2, 4, VIEW_W - 4 - width);
  const y = 4;
  return { text, x, y, width, height: YOU_H };
}

export function distributionChartSvg(model) {
  const ys = curveHeights(model.params);
  const curve = steppedLinePath(ys);
  const area = steppedAreaPath(ys);
  const shade = steppedShadePath(ys, model.scoreKm);
  const scoreX = PAD_L + model.scoreFraction * PLOT_W;
  const scoreY = curveYAt(ys, model.scoreKm);
  const meanX = PAD_L + model.average.fraction * PLOT_W;
  const callout = youCallout(model, scoreX);
  const avgBox = avgLabelBox(meanX);
  const midX = PAD_L + PLOT_W / 2;
  const shadePath = shade ? `<path class="dist-shade" d="${shade}" shape-rendering="crispEdges"/>` : "";
  const calloutTextX = callout.x + callout.width / 2;
  const calloutTextY = callout.y + 14;
  return `<svg class="dist-chart" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="img" aria-label="${esc(model.ariaLabel)}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges">
    <path class="dist-area" d="${area}" shape-rendering="crispEdges"/>
    ${shadePath}
    <path class="dist-curve" d="${curve}" fill="none" shape-rendering="crispEdges"/>
    <line class="dist-baseline" x1="${PAD_L}" y1="${BASELINE}" x2="${PAD_R}" y2="${BASELINE}"/>
    <line class="dist-tick" x1="${PAD_L}" y1="${BASELINE}" x2="${PAD_L}" y2="${BASELINE + 4}"/>
    <line class="dist-tick" x1="${num(midX)}" y1="${BASELINE}" x2="${num(midX)}" y2="${BASELINE + 4}"/>
    <line class="dist-tick" x1="${PAD_R}" y1="${BASELINE}" x2="${PAD_R}" y2="${BASELINE + 4}"/>
    <line class="dist-avg-line" x1="${num(meanX)}" y1="${PLOT_TOP - 2}" x2="${num(meanX)}" y2="${BASELINE}"/>
    <rect class="dist-avg-box" x="${num(avgBox.x)}" y="${num(avgBox.y)}" width="${avgBox.width}" height="${avgBox.height}"/>
    <text class="dist-avg-label" x="${num(avgBox.x + avgBox.width / 2)}" y="${num(avgBox.y + 11)}" text-anchor="middle">${esc(model.average.label)}</text>
    <line class="dist-you-line" x1="${num(scoreX)}" y1="${callout.y + callout.height}" x2="${num(scoreX)}" y2="${BASELINE}"/>
    <rect class="dist-you-dot" x="${num(scoreX - 3)}" y="${num(scoreY - 3)}" width="6" height="6"/>
    <rect class="dist-you-box" x="${num(callout.x)}" y="${callout.y}" width="${callout.width}" height="${callout.height}"/>
    <text class="dist-you-label" x="${num(calloutTextX)}" y="${calloutTextY}" text-anchor="middle">${esc(callout.text)}</text>
    <text class="dist-axis-label" x="${PAD_L}" y="170" text-anchor="start">0 km</text>
    <text class="dist-axis-label" x="${num(midX)}" y="170" text-anchor="middle">35,000 km</text>
    <text class="dist-axis-label" x="${PAD_R}" y="170" text-anchor="end">70,000 km</text>
  </svg>`;
}

export function distributionCardHtml(scoreKm, dayNumber) {
  const model = buildDistributionModel(scoreKm, dayNumber);
  return `<section class="dist-card" aria-labelledby="distHeadline">
      <div class="dist-head">
        <div>
          <p class="dist-kicker">${esc(model.kicker)}</p>
          <p class="dist-headline" id="distHeadline">${esc(model.headline)}</p>
        </div>
        <span class="dist-top">${esc(model.topLabel)}</span>
      </div>
      ${distributionChartSvg(model)}
    </section>`;
}
