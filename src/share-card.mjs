// Share-card model, Canvas renderer, and capability helpers.
// This module is safe to import in Node: no DOM access happens at top level.

import {
  TIERS, TIER_BY_ID, MAX_DISTANCE_KM, MAX_SCORE,
  distanceKm, scoreResults, zoneForCumulativeKm, bestTopic, formatShare, formatDistance,
} from "./game-core.mjs";
import {
  buildDistributionModel, normalCurveWeights, DIST_STEPS, DIST_STEP_KM,
} from "./distribution.mjs";

export const SHARE_CARD_WIDTH = 1080;
export const SHARE_CARD_HEIGHT = 1350;
export const SHARE_CARD_MAX_KM = MAX_DISTANCE_KM;
export const MASCOT_ART = "./assets/art/mascot-explorer.png";
export const RANKRILLION_ART = "./assets/art/tier-rankrillion.png";

const PIXEL_FAMILY = '"Press Start 2P", "Courier New", ui-monospace, monospace';
const BODY_FAMILY = '"Space Grotesk", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const COLORS = {
  ink: "#040a14",
  bg0: "#06101f",
  bg1: "#071121",
  bg2: "#0b1d36",
  panel: "#12304f",
  line: "#2a4a77",
  text: "#eaf6ff",
  muted: "#9fc3e0",
  faint: "#6f92b4",
  gold: "#f6c453",
  goldSoft: "#ffe4a3",
  teal: "#48d7c9",
  coral: "#ff7a59",
  ice: "#64f0ff",
  green: "#77dc99",
};

const TIER_COLORS = ["#8ce7ff", "#ff9355", "#ff77bd", "#79df9d", "#7bb8ff", "#a6b2c7"];

const pixelFont = size => `400 ${Math.max(1, Math.round(size))}px ${PIXEL_FAMILY}`;
const bodyFont = (size, weight = 400) => `${weight} ${Math.max(1, Math.round(size))}px ${BODY_FAMILY}`;

/* ------------------------------------------------------------------ */
/* Pure model                                                          */
/* ------------------------------------------------------------------ */

export function buildShareCardModel(day, results, url = "") {
  const sourceDay = day && typeof day === "object" ? day : {};
  const safeResults = Array.isArray(results) ? results : [];
  const safeUrl = typeof url === "string" ? url : String(url || "");
  const rawDayNumber = sourceDay.day ?? sourceDay.dayNumber;
  const parsedDayNumber = rawDayNumber !== null && rawDayNumber !== undefined && rawDayNumber !== ""
    ? Number(rawDayNumber)
    : 0;
  const dayNumber = Number.isFinite(parsedDayNumber) ? parsedDayNumber : 0;
  const dayForShare = { ...sourceDay, day: dayNumber };

  const scoreKm = distanceKm(scoreResults(safeResults));
  const maxKm = SHARE_CARD_MAX_KM;
  const perfect = scoreKm === maxKm;
  const caption = formatShare(dayForShare, safeResults, safeUrl);

  const zone = zoneForCumulativeKm(scoreKm);
  const destTier = TIER_BY_ID.get(zone.tierId) || TIERS[TIERS.length - 1];
  const destination = {
    tierId: zone.tierId,
    destName: zone.destName || destTier.destName || "",
    destImg: destTier.destImg || "",
  };

  const prompts = Array.isArray(sourceDay.prompts) ? sourceDay.prompts : [];
  const rounds = Array.from({ length: 7 }, (_, i) => {
    const round = i + 1;
    const r = safeResults[i];
    const prompt = prompts[i];
    const scored = !!(r && r.status === "scored");
    if (!scored) {
      return {
        round,
        roundNumber: round,
        status: "missed",
        scored: false,
        tierId: null,
        tierIdx: null,
        icon: null,
        points: 0,
        km: 0,
        kmLabel: "0",
      };
    }
    let tierIdx = Number.isInteger(r.tierIdx) ? r.tierIdx : -1;
    if ((tierIdx < 0 || tierIdx >= TIERS.length) && prompt && Array.isArray(prompt.tiers)) {
      tierIdx = prompt.tiers.indexOf(r.tier);
    }
    if (tierIdx < 0 || tierIdx >= TIERS.length) tierIdx = TIERS.length - 1;
    const tier = TIER_BY_ID.get(r.tier) || TIERS[tierIdx] || TIERS[TIERS.length - 1];
    const points = Number(r.points) || 0;
    const km = distanceKm(points);
    const compact = formatDistance(points, { compact: true }).replace(/\s*km$/i, "");
    return {
      round,
      roundNumber: round,
      status: "scored",
      scored: true,
      tierId: tier.id,
      tierIdx,
      icon: tier.icon || "",
      points,
      km,
      kmLabel: `+${compact}`,
    };
  });

  const best = bestTopic(prompts, safeResults);
  const bestTopicValue = best ? best.topic : null;
  const callout = best ? `You know your ${best.topic}!` : "";
  const displayUrl = safeUrl.replace(/^https?:\/\//i, "");
  const distribution = buildDistributionModel(scoreKm, dayNumber);

  return {
    dayNumber,
    scoreKm,
    maxKm,
    perfect,
    caption,
    destination,
    rounds,
    bestTopic: bestTopicValue,
    callout,
    distribution,
    url: safeUrl,
    displayUrl,
    fileName: `rankrillion-day-${dayNumber}.png`,
  };
}

/* ------------------------------------------------------------------ */
/* Pure action helpers                                                 */
/* ------------------------------------------------------------------ */

export function shareFileName(dayOrModel) {
  if (typeof dayOrModel === "number" || typeof dayOrModel === "string") {
    return `rankrillion-day-${dayOrModel}.png`;
  }
  if (dayOrModel && typeof dayOrModel === "object") {
    if (typeof dayOrModel.fileName === "string" && dayOrModel.fileName) return dayOrModel.fileName;
    const day = dayOrModel.dayNumber ?? dayOrModel.day ?? 0;
    return `rankrillion-day-${day}.png`;
  }
  return "rankrillion-day-0.png";
}
export const fileNameForDay = shareFileName;

export function xShareUrl(caption) {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(String(caption ?? ""))}`;
}
export const twitterShareUrl = xShareUrl;
export const shareToXUrl = xShareUrl;
export const buildShareIntentUrl = xShareUrl;

export function canNativeShare(nav = typeof navigator !== "undefined" ? navigator : null) {
  return !!(nav && typeof nav.share === "function");
}
export const supportsNativeShare = canNativeShare;

export function canShareFiles(nav, file) {
  if (!nav || !file || typeof nav.canShare !== "function") return false;
  try {
    return !!nav.canShare({ files: [file] });
  } catch {
    return false;
  }
}
export const canSharePngFile = canShareFiles;
export const canNativeShareFiles = canShareFiles;

export function canCopyPngImage(
  nav = typeof navigator !== "undefined" ? navigator : null,
  ClipboardItemCtor = typeof ClipboardItem !== "undefined" ? ClipboardItem : undefined,
) {
  if (!nav || !nav.clipboard || typeof nav.clipboard.write !== "function") return false;
  if (typeof ClipboardItemCtor !== "function") return false;
  if (typeof ClipboardItemCtor.supports === "function") {
    try {
      if (!ClipboardItemCtor.supports("image/png")) return false;
    } catch { /* treat as unsupported */ }
  }
  return true;
}
export const supportsCopyPngImage = canCopyPngImage;

export function canCopyText(nav = typeof navigator !== "undefined" ? navigator : null) {
  return !!(nav && nav.clipboard && typeof nav.clipboard.writeText === "function");
}

/* ------------------------------------------------------------------ */
/* Browser font/image loading                                          */
/* ------------------------------------------------------------------ */

export async function loadShareCardFonts({ timeoutMs = 1200 } = {}) {
  if (typeof document === "undefined" || !document.fonts || typeof document.fonts.load !== "function") return false;
  const specs = [
    '16px "Press Start 2P"',
    '16px "Space Grotesk"',
    '600 16px "Space Grotesk"',
    '700 16px "Space Grotesk"',
  ];
  try {
    const loads = specs.map(spec => Promise.resolve(document.fonts.load(spec)).catch(() => null));
    let timer = null;
    const timeout = new Promise(resolve => {
      timer = setTimeout(resolve, Math.max(0, Number(timeoutMs) || 0));
      if (timer && typeof timer.unref === "function") timer.unref();
    });
    await Promise.race([Promise.all(loads), timeout]);
    if (timer) clearTimeout(timer);
    return true;
  } catch {
    return false;
  }
}

const imageCache = new Map();

export function clearShareCardImageCache() {
  imageCache.clear();
}

function loadOneImage(src, timeoutMs) {
  if (!src) return Promise.resolve(null);
  if (imageCache.has(src)) return Promise.resolve(imageCache.get(src));
  if (typeof Image === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    let settled = false;
    let timer = null;
    const finish = value => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      imageCache.set(src, value || null);
      resolve(value || null);
    };
    timer = setTimeout(() => finish(null), Math.max(100, Number(timeoutMs) || 4000));
    if (timer && typeof timer.unref === "function") timer.unref();
    const img = new Image();
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    try {
      img.src = new URL(src, import.meta.url).href;
    } catch {
      finish(null);
    }
  });
}

export async function loadShareCardImages(model, { timeoutMs = 4000 } = {}) {
  const sources = new Set([MASCOT_ART]);
  const destImg = model && model.destination && model.destination.destImg;
  if (destImg) sources.add(destImg);
  if (model && model.perfect) sources.add(RANKRILLION_ART);
  for (const round of (model && model.rounds) || []) {
    if (round && round.icon) sources.add(round.icon);
  }
  const images = new Map();
  await Promise.all([...sources].map(async src => {
    const img = await loadOneImage(src, timeoutMs);
    if (img) images.set(src, img);
  }));
  return images;
}

export function createShareCardCanvas() {
  if (typeof document === "undefined") throw new Error("Share card canvases require a browser document.");
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_CARD_WIDTH;
  canvas.height = SHARE_CARD_HEIGHT;
  return canvas;
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== "function") {
      reject(new Error("Canvas PNG export is not supported in this browser."));
      return;
    }
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("Could not generate the PNG share card."));
    }, "image/png");
  });
}

/* ------------------------------------------------------------------ */
/* Canvas drawing (browser independent)                                */
/* ------------------------------------------------------------------ */

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lookupImage(images, src) {
  if (!images || !src) return null;
  if (typeof images.get === "function") {
    const hit = images.get(src);
    if (hit) return hit;
    if (src.startsWith("./")) return images.get(src.slice(2)) || null;
    return null;
  }
  return images[src] || images[src.replace(/^\.\//, "")] || null;
}

function isUsableImage(img) {
  if (!img) return false;
  if (img.complete === false) return false;
  const w = Number(img.naturalWidth ?? img.width ?? 0);
  const h = Number(img.naturalHeight ?? img.height ?? 0);
  return w > 0 && h > 0;
}

function measureText(ctx, text, font) {
  if (font) ctx.font = font;
  const value = String(text ?? "");
  if (typeof ctx.measureText === "function") {
    try {
      const metrics = ctx.measureText(value);
      if (metrics && Number.isFinite(metrics.width)) return metrics.width;
    } catch { /* fall through */ }
  }
  const sizeMatch = String(font || ctx.font || "").match(/(\d+)px/);
  const size = sizeMatch ? Number(sizeMatch[1]) : 16;
  return value.length * size * 0.6;
}

function drawText(ctx, text, x, y, { font, fill = COLORS.text, align = "left", baseline = "alphabetic" }) {
  if (font) ctx.font = font;
  ctx.fillStyle = fill;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(String(text ?? ""), Math.round(x), Math.round(y));
}

function fitFontSize(ctx, text, maxWidth, makeFont, startSize, minSize, step = 2) {
  let size = Math.round(startSize);
  const min = Math.round(minSize);
  while (size > min && measureText(ctx, text, makeFont(size)) > maxWidth) {
    size = Math.max(min, size - step);
  }
  return size;
}

function drawPixelPanel(ctx, x, y, w, h, { outer = COLORS.ink, border = COLORS.line, fill = COLORS.panel, step = 4, borders = 4 } = {}) {
  const xi = Math.round(x), yi = Math.round(y), wi = Math.round(w), hi = Math.round(h), s = Math.round(step);
  const fillStepped = (bx, by, bw, bh, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(bx + s, by, bw - 2 * s, bh);
    ctx.fillRect(bx, by + s, bw, bh - 2 * s);
  };
  fillStepped(xi - borders, yi - borders, wi + borders * 2, hi + borders * 2, outer);
  fillStepped(xi, yi, wi, hi, border);
  const b2 = Math.max(2, Math.round(borders / 2));
  fillStepped(xi + b2, yi + b2, wi - b2 * 2, hi - b2 * 2, fill);
}

function drawPlaceholder(ctx, x, y, w, h) {
  const xi = Math.round(x), yi = Math.round(y), wi = Math.round(w), hi = Math.round(h);
  ctx.fillStyle = COLORS.bg0;
  ctx.fillRect(xi, yi, wi, hi);
  ctx.fillStyle = COLORS.line;
  const edge = Math.max(2, Math.min(6, Math.floor(Math.min(wi, hi) / 12)));
  ctx.fillRect(xi, yi, wi, edge);
  ctx.fillRect(xi, yi + hi - edge, wi, edge);
  ctx.fillRect(xi, yi, edge, hi);
  ctx.fillRect(xi + wi - edge, yi, edge, hi);
  const cell = Math.max(4, Math.floor(Math.min(wi, hi) / 8));
  ctx.fillStyle = COLORS.panel;
  for (let yy = yi + edge * 2; yy <= yi + hi - edge * 2 - cell; yy += cell * 2) {
    for (let xx = xi + edge * 2; xx <= xi + wi - edge * 2 - cell; xx += cell * 2) {
      if (((xx + yy) / cell) % 2 === 0) ctx.fillRect(xx, yy, cell, cell);
    }
  }
  ctx.fillStyle = COLORS.gold;
  const cx = Math.round(xi + wi / 2);
  const cy = Math.round(yi + hi / 2);
  const star = Math.max(2, Math.floor(cell / 2));
  ctx.fillRect(cx - star, cy - star * 3, star * 2, star * 6);
  ctx.fillRect(cx - star * 3, cy - star, star * 6, star * 2);
  ctx.fillStyle = COLORS.ice;
  ctx.fillRect(cx - star, cy - star, star * 2, star * 2);
}

function drawSprite(ctx, images, src, x, y, w, h) {
  const xi = Math.round(x), yi = Math.round(y), wi = Math.round(w), hi = Math.round(h);
  const img = lookupImage(images, src);
  if (isUsableImage(img)) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, xi, yi, wi, hi);
    return true;
  }
  drawPlaceholder(ctx, xi, yi, wi, hi);
  return false;
}

function drawMissTile(ctx, x, y, size) {
  const xi = Math.round(x), yi = Math.round(y), s = Math.round(size);
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(xi, yi, s, s);
  ctx.fillStyle = COLORS.line;
  ctx.fillRect(xi + 4, yi + 4, s - 8, 4);
  ctx.fillRect(xi + 4, yi + s - 8, s - 8, 4);
  ctx.fillRect(xi + 4, yi + 4, 4, s - 8);
  ctx.fillRect(xi + s - 8, yi + 4, 4, s - 8);
  ctx.fillStyle = COLORS.bg2;
  ctx.fillRect(xi + 8, yi + 8, s - 16, s - 16);

  const pad = Math.round(s * 0.22);
  const span = s - pad * 2;
  const steps = 9;
  const block = Math.max(4, Math.floor(span / steps));
  const start = Math.round(xi + pad + (span - block * steps) / 2);
  const top = Math.round(yi + pad + (span - block * steps) / 2);
  ctx.fillStyle = COLORS.coral;
  for (let i = 0; i < steps; i++) {
    ctx.fillRect(start + i * block, top + i * block, block, block);
    ctx.fillRect(start + (steps - 1 - i) * block, top + i * block, block, block);
  }
  ctx.fillStyle = COLORS.goldSoft;
  ctx.fillRect(start + 4 * block, top + 4 * block, block, block);
}

function drawFrame(ctx) {
  const W = SHARE_CARD_WIDTH, H = SHARE_CARD_HEIGHT;
  const steppedBand = (inset, thickness, step, color) => {
    const x0 = inset, y0 = inset, x1 = W - inset, y1 = H - inset;
    const t = thickness, s = step;
    ctx.fillStyle = color;
    ctx.fillRect(x0 + s, y0, (x1 - x0) - 2 * s, t);
    ctx.fillRect(x0 + s, y1 - t, (x1 - x0) - 2 * s, t);
    ctx.fillRect(x0, y0 + s, t, (y1 - y0) - 2 * s);
    ctx.fillRect(x1 - t, y0 + s, t, (y1 - y0) - 2 * s);
    const half = Math.floor(s / 2);
    ctx.fillRect(x0 + half, y0 + half, half, half);
    ctx.fillRect(x1 - s + half, y0 + half, half, half);
    ctx.fillRect(x0 + half, y1 - s + half, half, half);
    ctx.fillRect(x1 - s + half, y1 - s + half, half, half);
  };
  steppedBand(0, 12, 12, COLORS.ink);
  steppedBand(12, 6, 8, COLORS.line);
  steppedBand(18, 4, 8, COLORS.teal);
}

function drawBackground(ctx, model) {
  const W = SHARE_CARD_WIDTH, H = SHARE_CARD_HEIGHT;
  const bands = [90, 150, 110, 170, 150, 130, 160, 120];
  const colors = [COLORS.bg0, COLORS.bg1, COLORS.bg2, COLORS.bg1, COLORS.bg2, COLORS.bg1, COLORS.bg0, COLORS.bg2];
  let x = 0;
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = colors[i];
    ctx.fillRect(x, 0, bands[i], H);
    x += bands[i];
  }

  const seed = hashString(`${model.dayNumber}|${model.scoreKm}`);
  const rand = mulberry32(seed);
  const starColors = ["#12304f", "#1b3e63", "#2a4a77", COLORS.teal, COLORS.gold, COLORS.muted];
  for (let i = 0; i < 92; i++) {
    const sx = Math.floor(rand() * (W - 8));
    const sy = Math.floor(rand() * 1180);
    const inTextZone = sy >= 145 && sy <= 965 && sx >= 48 && sx <= W - 48;
    const size = inTextZone ? (3 + Math.floor(rand() * 3)) : (4 + Math.floor(rand() * 5));
    const colorRoll = rand();
    const color = (inTextZone || colorRoll < 0.55)
      ? starColors[Math.floor(rand() * 3)]
      : starColors[3 + Math.floor(rand() * 3)];
    ctx.fillStyle = color;
    ctx.fillRect(sx, sy, size, size);
    if (!inTextZone && size >= 7 && rand() < 0.45) {
      ctx.fillRect(sx - 4, sy + Math.floor(size / 2) - 1, size + 8, 2);
      ctx.fillRect(sx + Math.floor(size / 2) - 1, sy - 4, 2, size + 8);
    }
  }

  // Stepped pixel trench silhouette along the bottom.
  const columnW = 45;
  const trenchRand = mulberry32(seed ^ 0x9e3779b9);
  const heights = [36, 54, 72, 48, 88, 66, 96, 60, 42, 78, 90, 58, 72, 48, 84, 60, 96, 54, 78, 42, 66, 90, 48, 72];
  for (let i = 0, bx = 0; bx < W; i++, bx += columnW) {
    const base = heights[Math.floor(trenchRand() * heights.length)];
    const height = base + (trenchRand() < 0.35 ? 12 : 0);
    const y = H - height;
    ctx.fillStyle = i % 2 === 0 ? COLORS.ink : "#07101c";
    ctx.fillRect(bx, y, columnW, height);
    ctx.fillStyle = COLORS.bg2;
    ctx.fillRect(bx + 4, y, Math.max(0, columnW - 8), 4);
  }
}

function buildTopicTokens(prefix, topic, suffix) {
  const tokens = [];
  const prefixWords = prefix.trim().split(/\s+/).filter(Boolean);
  const topicWords = topic.trim().split(/\s+/).filter(Boolean);
  prefixWords.forEach((word, i) => tokens.push({ text: word, color: COLORS.muted, spaceBefore: i > 0 }));
  topicWords.forEach((word, i) => {
    tokens.push({ text: word, color: COLORS.gold, spaceBefore: prefixWords.length > 0 || i > 0 });
  });
  if (suffix) tokens.push({ text: suffix, color: COLORS.muted, spaceBefore: false });
  return tokens;
}

function tokensWidth(tokens, spaceW, font, ctx) {
  let width = 0;
  tokens.forEach((token, i) => {
    if (i > 0 && token.spaceBefore) width += spaceW;
    width += measureText(ctx, token.text, font);
  });
  return width;
}

function splitTokenToWidth(ctx, token, font, maxWidth) {
  const fullWidth = measureText(ctx, token.text, font);
  if (fullWidth <= maxWidth) return [token];
  const pieces = [];
  let rest = token.text;
  let first = true;
  while (rest.length) {
    let take = rest.length;
    while (take > 1 && measureText(ctx, rest.slice(0, take), font) > maxWidth) take -= 1;
    pieces.push({ ...token, text: rest.slice(0, take), spaceBefore: first ? token.spaceBefore : false });
    rest = rest.slice(take);
    first = false;
  }
  return pieces;
}

function layoutTopicLines(ctx, tokens, font, maxWidth) {
  ctx.font = font;
  const spaceW = measureText(ctx, " ", font);
  const lines = [];
  let current = [];
  let currentWidth = 0;
  const expanded = [];
  for (const token of tokens) expanded.push(...splitTokenToWidth(ctx, token, font, maxWidth));
  for (const token of expanded) {
    const wordW = measureText(ctx, token.text, font);
    const gap = current.length && token.spaceBefore ? spaceW : 0;
    if (current.length && currentWidth + gap + wordW > maxWidth && token.spaceBefore) {
      lines.push({ tokens: current, width: currentWidth });
      current = [{ ...token, spaceBefore: false }];
      currentWidth = wordW;
    } else {
      current.push(token);
      currentWidth += gap + wordW;
    }
  }
  if (current.length) lines.push({ tokens: current, width: currentWidth });
  return { lines, spaceW };
}

function trimLineWithEllipsis(ctx, line, spaceW, font, maxWidth) {
  const tokens = line.tokens.map(token => ({ ...token }));
  const ellipsis = "…";
  const ellipsisW = measureText(ctx, ellipsis, font);
  while (tokens.length) {
    const width = tokensWidth(tokens, spaceW, font, ctx);
    if (width + ellipsisW <= maxWidth) break;
    const last = tokens[tokens.length - 1];
    if (last.text.length > 1) last.text = last.text.slice(0, -1);
    else tokens.pop();
  }
  const ellipsisToken = {
    text: ellipsis,
    color: tokens.length ? tokens[tokens.length - 1].color : COLORS.gold,
    spaceBefore: false,
  };
  tokens.push(ellipsisToken);
  return { tokens, width: tokensWidth(tokens, spaceW, font, ctx) };
}

function drawTopicBand(ctx, model, y, fixedHeight = 104) {
  let topic = "";
  if (typeof model.bestTopic === "string") topic = model.bestTopic.trim();
  else if (model.bestTopic && typeof model.bestTopic === "object") topic = String(model.bestTopic.topic || "").trim();
  if (!topic && typeof model.callout === "string") {
    const match = model.callout.match(/^You know your\s+(.+?)!?$/);
    if (match) topic = match[1].trim();
  }
  if (!topic) return 0;
  const x0 = 60, contentW = 960;
  const bandY = Math.round(y);
  const bandHeight = Math.round(fixedHeight);
  const prefix = "You know your ";
  const suffix = "!";
  const maxTextWidth = contentW - 48;
  let chosen = null;
  for (let size = 34; size >= 20; size -= 2) {
    const font = bodyFont(size, 600);
    const pw = measureText(ctx, prefix, font);
    const tw = measureText(ctx, topic, font);
    const sw = measureText(ctx, suffix, font);
    if (pw + tw + sw <= maxTextWidth) {
      chosen = { size, font, pw, tw, sw, total: pw + tw + sw };
      break;
    }
  }

  let lineHeight = 0;
  let linesLayout = null;
  let layoutFont = null;
  if (!chosen) {
    for (let size = 32; size >= 14; size -= 2) {
      const font = bodyFont(size, 600);
      const tokens = buildTopicTokens(prefix, topic, suffix);
      const layout = layoutTopicLines(ctx, tokens, font, maxTextWidth);
      const testLineHeight = Math.round(size * 1.24);
      if (layout.lines.length <= 2 && layout.lines.length * testLineHeight <= bandHeight - 16) {
        layoutFont = font;
        linesLayout = layout;
        lineHeight = testLineHeight;
        break;
      }
    }
    if (!layoutFont) {
      const size = 14;
      const font = bodyFont(size, 600);
      const tokens = buildTopicTokens(prefix, topic, suffix);
      const layout = layoutTopicLines(ctx, tokens, font, maxTextWidth);
      lineHeight = Math.round(size * 1.24);
      if (layout.lines.length > 2) {
        const first = layout.lines[0];
        const second = trimLineWithEllipsis(ctx, layout.lines[1], layout.spaceW, font, maxTextWidth);
        layout.lines = [first, second];
      }
      layoutFont = font;
      linesLayout = layout;
    }
  }

  // Framed band with pixel accents.
  ctx.fillStyle = "rgba(5, 14, 26, 0.80)";
  ctx.fillRect(x0, bandY, contentW, bandHeight);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(x0, bandY, contentW, 3);
  ctx.fillRect(x0, bandY + bandHeight - 3, contentW, 3);
  ctx.fillStyle = COLORS.teal;
  ctx.fillRect(x0, bandY + 3, 8, 3);
  ctx.fillRect(x0 + contentW - 8, bandY + bandHeight - 6, 8, 3);
  ctx.fillStyle = COLORS.goldSoft;
  ctx.fillRect(x0 + 16, bandY + 15, 4, 4);
  ctx.fillRect(x0 + contentW - 20, bandY + bandHeight - 19, 4, 4);

  if (chosen && chosen.font) {
    const startX = Math.round(x0 + (contentW - chosen.total) / 2);
    const baselineY = Math.round(bandY + bandHeight / 2);
    drawText(ctx, prefix, startX, baselineY, { font: chosen.font, fill: COLORS.muted, baseline: "middle" });
    drawText(ctx, topic, startX + chosen.pw, baselineY, { font: chosen.font, fill: COLORS.gold, baseline: "middle" });
    drawText(ctx, suffix, startX + chosen.pw + chosen.tw, baselineY, { font: chosen.font, fill: COLORS.muted, baseline: "middle" });
  } else if (linesLayout) {
    const totalLinesHeight = linesLayout.lines.length * lineHeight;
    const top = Math.round(bandY + (bandHeight - totalLinesHeight) / 2);
    linesLayout.lines.forEach((line, li) => {
      let cursor = Math.round(x0 + (contentW - line.width) / 2);
      const lineY = top + li * lineHeight;
      ctx.font = layoutFont;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      line.tokens.forEach((token, ti) => {
        if (ti > 0 && token.spaceBefore) cursor += linesLayout.spaceW;
        drawText(ctx, token.text, cursor, lineY, { font: layoutFont, fill: token.color, baseline: "top" });
        cursor += measureText(ctx, token.text, layoutFont);
      });
    });
  }

  return bandHeight;
}

function drawDistributionPanel(ctx, distribution, x, y, w, h) {
  const panelX = Math.round(x), panelY = Math.round(y);
  const panelW = Math.round(w), panelH = Math.round(h);
  drawPixelPanel(ctx, panelX, panelY, panelW, panelH, {
    outer: COLORS.ink, border: COLORS.line, fill: COLORS.panel, step: 4, borders: 4,
  });

  const scoreKm = Number(distribution && distribution.scoreKm) || 0;
  const distModel = distribution || buildDistributionModel(scoreKm, 0);
  const params = distModel.params || { meanKm: 28_000, sdKm: 12_000 };
  const contentX = panelX + 24;
  const contentR = panelX + panelW - 24;
  const padTop = panelH < 270 ? 12 : 16;

  const kickerTop = panelY + padTop;
  drawText(ctx, distModel.kicker || "Distance vs other players", contentX, kickerTop, {
    font: pixelFont(12), fill: COLORS.teal, baseline: "top",
  });

  const topText = String(distModel.topLabel || "Top 50%");
  const badgeFont = pixelFont(13);
  const badgeW = Math.max(88, Math.round(measureText(ctx, topText, badgeFont)) + 22);
  const badgeH = 32;
  const badgeX = contentR - badgeW;
  const badgeY = kickerTop;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(badgeX - 2, badgeY - 2, badgeW + 4, badgeH + 4);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = COLORS.goldSoft;
  ctx.fillRect(badgeX, badgeY, badgeW, 2);
  drawText(ctx, topText, badgeX + Math.round(badgeW / 2), badgeY + Math.round(badgeH / 2), {
    font: badgeFont, fill: "#1c1405", align: "center", baseline: "middle",
  });

  const headlineText = String(distModel.headline || "Better than 50% of players");
  const headlineMaxW = Math.max(120, badgeX - contentX - 16);
  const headlineTop = kickerTop + 20;
  const headlineSize = fitFontSize(ctx, headlineText, headlineMaxW, size => bodyFont(size, 700), 26, 18, 1);
  drawText(ctx, headlineText, contentX, headlineTop, {
    font: bodyFont(headlineSize, 700), fill: COLORS.text, baseline: "top",
  });

  const headlineBottom = headlineTop + Math.round(headlineSize * 1.3);
  const calloutH = 28;
  const calloutY = Math.round(headlineBottom + 10);
  const plotX0 = contentX + 24;
  const plotX1 = contentR - 24;
  const plotW = plotX1 - plotX0;
  const midX = plotX0 + plotW / 2;
  const baseline = panelY + panelH - 34;
  const plotTop = calloutY + calloutH + 8;
  const plotH = Math.max(48, baseline - plotTop);

  // Plot background and grid baseline.
  ctx.fillStyle = COLORS.bg1;
  ctx.fillRect(Math.round(plotX0), Math.round(plotTop), Math.round(plotW), Math.round(baseline - plotTop));
  ctx.fillStyle = COLORS.line;
  ctx.fillRect(Math.round(plotX0), Math.round(baseline), Math.round(plotW), 2);
  ctx.fillRect(Math.round(plotX0), Math.round(baseline), 2, 6);
  ctx.fillRect(Math.round(midX) - 1, Math.round(baseline), 2, 6);
  ctx.fillRect(Math.round(plotX1) - 2, Math.round(baseline), 2, 6);

  const scoreFraction = clamp(Number(distModel.scoreFraction) || 0, 0, 1);
  const scoreX = plotX0 + scoreFraction * plotW;
  const meanFraction = clamp(Number(distModel.average && distModel.average.fraction) || clamp(params.meanKm / MAX_DISTANCE_KM, 0, 1), 0, 1);
  const meanX = plotX0 + meanFraction * plotW;
  const stepW = plotW / DIST_STEPS;
  const weights = normalCurveWeights(params);
  const ys = weights.map(weight => {
    const heightPx = clamp(weight, 0, 1) * plotH;
    return Math.round(baseline - heightPx);
  });

  // Base area, gold shade, and stepped pixel outline.
  for (let i = 0; i < ys.length; i++) {
    const xL = Math.round(plotX0 + i * stepW);
    const xR = Math.round(plotX0 + (i + 1) * stepW);
    const stepWidth = Math.max(0, xR - xL);
    if (stepWidth <= 0) continue;
    const y = ys[i];
    const heightPx = Math.max(0, Math.round(baseline) - y);
    if (heightPx > 0) {
      ctx.fillStyle = "rgba(72, 215, 201, 0.16)";
      ctx.fillRect(xL, y, stepWidth, heightPx);
    }
  }
  if (scoreX > plotX0) {
    for (let i = 0; i < ys.length; i++) {
      const xL = Math.round(plotX0 + i * stepW);
      const xR = Math.round(plotX0 + (i + 1) * stepW);
      if (xL >= scoreX) break;
      const shadeRight = Math.min(xR, Math.round(scoreX));
      const shadeW = Math.max(0, shadeRight - xL);
      const y = ys[i];
      const heightPx = Math.max(0, Math.round(baseline) - y);
      if (shadeW > 0 && heightPx > 0) {
        ctx.fillStyle = "rgba(246, 196, 83, 0.38)";
        ctx.fillRect(xL, y, shadeW, heightPx);
      }
    }
  }
  for (let i = 0; i < ys.length; i++) {
    const xL = Math.round(plotX0 + i * stepW);
    const xR = Math.round(plotX0 + (i + 1) * stepW);
    const stepWidth = Math.max(0, xR - xL);
    if (stepWidth <= 0) continue;
    const y = ys[i];
    ctx.fillStyle = COLORS.ice;
    ctx.fillRect(xL, y - 2, stepWidth + 1, 4);
    if (i + 1 < ys.length) {
      const nextY = ys[i + 1];
      const riserTop = Math.min(y, nextY) - 2;
      const riserH = Math.abs(nextY - y) + 4;
      ctx.fillRect(xR - 2, riserTop, 4, riserH);
    }
  }

  // Dashed average line + label.
  const avgX = Math.round(meanX);
  for (let dashY = Math.round(plotTop); dashY < baseline; dashY += 18) {
    const dashH = Math.min(10, Math.max(0, Math.round(baseline) - dashY));
    if (dashH <= 0) break;
    ctx.fillStyle = COLORS.ice;
    ctx.fillRect(avgX - 1, dashY, 3, dashH);
  }
  const avgLabel = String((distModel.average && distModel.average.label) || "Avg");
  const avgFont = pixelFont(13);
  const avgW = Math.max(42, Math.round(measureText(ctx, avgLabel, avgFont)) + 16);
  const avgH = 24;
  const avgBoxX = Math.round(clamp(meanX - avgW / 2, plotX0, plotX1 - avgW));
  const avgBoxY = Math.round(baseline - 32);
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(avgBoxX - 2, avgBoxY - 2, avgW + 4, avgH + 4);
  ctx.fillStyle = COLORS.bg1;
  ctx.fillRect(avgBoxX, avgBoxY, avgW, avgH);
  ctx.fillStyle = COLORS.line;
  ctx.fillRect(avgBoxX, avgBoxY, avgW, 2);
  ctx.fillRect(avgBoxX, avgBoxY + avgH - 2, avgW, 2);
  ctx.fillRect(avgBoxX, avgBoxY, 2, avgH);
  ctx.fillRect(avgBoxX + avgW - 2, avgBoxY, 2, avgH);
  drawText(ctx, avgLabel, avgBoxX + Math.round(avgW / 2), avgBoxY + Math.round(avgH / 2), {
    font: avgFont, fill: COLORS.ice, align: "center", baseline: "middle",
  });

  // You callout, vertical marker, and curve marker.
  const calloutText = `You · ${Math.round(scoreKm).toLocaleString("en-US")} km`;
  const calloutSize = fitFontSize(ctx, calloutText, plotW - 20, size => bodyFont(size, 700), 18, 12, 1);
  const calloutFont = bodyFont(calloutSize, 700);
  const calloutW = Math.min(plotW, Math.ceil(measureText(ctx, calloutText, calloutFont)) + 20);
  const calloutX = Math.round(clamp(scoreX - calloutW / 2, plotX0, plotX1 - calloutW));
  const calloutYInt = Math.round(calloutY);
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(calloutX - 2, calloutYInt - 2, calloutW + 4, calloutH + 4);
  ctx.fillStyle = COLORS.bg0;
  ctx.fillRect(calloutX, calloutYInt, calloutW, calloutH);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(calloutX, calloutYInt, calloutW, 2);
  ctx.fillRect(calloutX, calloutYInt + calloutH - 2, calloutW, 2);
  ctx.fillRect(calloutX, calloutYInt, 2, calloutH);
  ctx.fillRect(calloutX + calloutW - 2, calloutYInt, 2, calloutH);
  drawText(ctx, calloutText, calloutX + Math.round(calloutW / 2), calloutYInt + Math.round(calloutH / 2), {
    font: calloutFont, fill: COLORS.goldSoft, align: "center", baseline: "middle",
  });

  const scoreStepIndex = scoreKm >= MAX_DISTANCE_KM
    ? ys.length - 1
    : clamp(Math.floor(scoreKm / DIST_STEP_KM), 0, ys.length - 1);
  const scoreY = ys[scoreStepIndex];
  const scoreXInt = Math.round(scoreX);
  const markerTop = calloutYInt + calloutH;
  const markerH = Math.max(0, Math.round(baseline) - markerTop);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(scoreXInt - 2, markerTop, 4, markerH);
  const dotX = Math.round(clamp(scoreX, plotX0, plotX1));
  const dotY = Math.round(clamp(scoreY, plotTop, baseline));
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(dotX - 7, dotY - 7, 14, 14);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(dotX - 5, dotY - 5, 10, 10);

  // Axis labels.
  const axisFont = pixelFont(12);
  const axisY = Math.round(baseline + 10);
  drawText(ctx, "0 km", plotX0, axisY, { font: axisFont, fill: COLORS.faint, align: "left", baseline: "top" });
  drawText(ctx, "35,000 km", midX, axisY, { font: axisFont, fill: COLORS.faint, align: "center", baseline: "top" });
  drawText(ctx, "70,000 km", plotX1, axisY, { font: axisFont, fill: COLORS.faint, align: "right", baseline: "top" });
}

export function drawShareCard(ctx, model, images = {}) {
  if (!ctx) throw new Error("A Canvas 2D context is required.");
  const safeModel = model || {};
  const dayNumber = Number.isFinite(Number(safeModel.dayNumber)) ? Number(safeModel.dayNumber) : 0;
  const scoreKm = Number.isFinite(Number(safeModel.scoreKm)) ? Number(safeModel.scoreKm) : 0;
  const maxKm = Number.isFinite(Number(safeModel.maxKm)) ? Number(safeModel.maxKm) : MAX_DISTANCE_KM;
  const destination = safeModel.destination || {};
  const perfect = safeModel.perfect === true || scoreKm === maxKm;
  const rounds = Array.isArray(safeModel.rounds) ? safeModel.rounds.slice(0, 7) : [];
  while (rounds.length < 7) {
    rounds.push({
      round: rounds.length + 1,
      status: "missed",
      scored: false,
      tierIdx: null,
      icon: null,
      points: 0,
      kmLabel: "0",
    });
  }
  let bestTopicValue = "";
  if (typeof safeModel.bestTopic === "string") bestTopicValue = safeModel.bestTopic.trim();
  else if (safeModel.bestTopic && typeof safeModel.bestTopic === "object") bestTopicValue = String(safeModel.bestTopic.topic || "").trim();
  if (!bestTopicValue && typeof safeModel.callout === "string") {
    const match = safeModel.callout.match(/^You know your\s+(.+?)!?$/);
    if (match) bestTopicValue = match[1].trim();
  }
  const url = typeof safeModel.url === "string" ? safeModel.url : "";
  const displayUrl = typeof safeModel.displayUrl === "string" && safeModel.displayUrl
    ? safeModel.displayUrl
    : url.replace(/^https?:\/\//i, "");

  if (ctx.canvas && typeof ctx.canvas === "object") {
    try {
      if (ctx.canvas.width !== SHARE_CARD_WIDTH) ctx.canvas.width = SHARE_CARD_WIDTH;
      if (ctx.canvas.height !== SHARE_CARD_HEIGHT) ctx.canvas.height = SHARE_CARD_HEIGHT;
    } catch { /* ignore read-only canvas stubs */ }
  }

  ctx.imageSmoothingEnabled = false;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  drawBackground(ctx, {
    dayNumber,
    scoreKm,
  });

  const X0 = 60;
  const X1 = 1020;
  const CONTENT_W = X1 - X0;

  // Header
  drawSprite(ctx, images, MASCOT_ART, X0, 50, 58, 58);
  drawText(ctx, "RANKRILLION", X0 + 74, 54, { font: pixelFont(32), fill: COLORS.goldSoft, baseline: "top" });
  drawText(ctx, "DAILY COUNTRY & CITY DEEP DIVE", X0 + 74, 94, {
    font: bodyFont(17, 600), fill: COLORS.teal, baseline: "top",
  });

  const badgeText = `DAY #${dayNumber}`;
  const badgeW = 176, badgeH = 60;
  const badgeX = X1 - badgeW;
  const badgeY = 50;
  drawPixelPanel(ctx, badgeX, badgeY, badgeW, badgeH, {
    outer: COLORS.ink, border: COLORS.gold, fill: COLORS.panel, step: 4, borders: 4,
  });
  const badgeSize = fitFontSize(ctx, badgeText, badgeW - 28, size => pixelFont(size), 18, 10, 1);
  drawText(ctx, badgeText, badgeX + Math.round(badgeW / 2), badgeY + Math.round(badgeH / 2), {
    font: pixelFont(badgeSize), fill: COLORS.goldSoft, align: "center", baseline: "middle",
  });

  // Destination hero
  const destX = 60, destY = 140, destW = 464, destH = 252;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(destX - 8, destY - 8, destW + 16, destH + 16);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(destX - 4, destY - 4, destW + 8, destH + 8);
  drawSprite(ctx, images, destination.destImg || "", destX, destY, destW, destH);

  const sideX = 556;
  const sideTextX = sideX + 124;
  drawSprite(ctx, images, MASCOT_ART, sideX, 154, 108, 108);
  drawText(ctx, "FINAL STOP", sideTextX, 162, { font: pixelFont(16), fill: COLORS.teal, baseline: "top" });
  const destName = String(destination.destName || "Unknown destination");
  const destNameFont = bodyFont(28, 700);
  ctx.font = destNameFont;
  const destMaxW = X1 - sideTextX;
  const destWords = destName.split(/\s+/).filter(Boolean);
  const destLines = [];
  let currentLine = "";
  for (const word of destWords) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (currentLine && measureText(ctx, candidate, destNameFont) > destMaxW) {
      destLines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = candidate;
    }
  }
  if (currentLine) destLines.push(currentLine);
  const fittedDestLines = destLines.length > 3 ? destLines.slice(0, 3) : destLines;
  fittedDestLines.forEach((line, i) => {
    drawText(ctx, line, sideTextX, 196 + i * 34, {
      font: destNameFont, fill: COLORS.text, baseline: "top",
    });
  });

  // Score block
  drawText(ctx, "DISTANCE TRAVELED", X0, 408, { font: pixelFont(13), fill: COLORS.faint, baseline: "top" });
  const scoreText = scoreKm.toLocaleString("en-US");
  const suffixText = `/ ${maxKm.toLocaleString("en-US")} km`;
  const suffixFont = pixelFont(24);
  const suffixWidth = measureText(ctx, suffixText, suffixFont);
  const maxScoreWidth = CONTENT_W - Math.round(suffixWidth) - 24;
  const scoreSize = fitFontSize(ctx, scoreText, maxScoreWidth, size => pixelFont(size), 76, 40, 4);
  const scoreFont = pixelFont(scoreSize);
  const scoreBaseline = 500;
  drawText(ctx, scoreText, X0, scoreBaseline, { font: scoreFont, fill: COLORS.goldSoft, baseline: "alphabetic" });
  const scoreWidth = measureText(ctx, scoreText, scoreFont);
  drawText(ctx, suffixText, X0 + Math.round(scoreWidth) + 18, scoreBaseline, {
    font: suffixFont, fill: COLORS.faint, baseline: "alphabetic",
  });

  let yCursor = 512;
  if (perfect) {
    const ribbonY = 510;
    const ribbonH = 48;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(X0, ribbonY, CONTENT_W, ribbonH);
    ctx.fillStyle = COLORS.gold;
    ctx.fillRect(X0 + 6, ribbonY + 6, CONTENT_W - 12, ribbonH - 12);
    drawSprite(ctx, images, RANKRILLION_ART, X0 + 10, ribbonY + 6, 36, 36);
    const ribbonText = "PERFECT DIVE — ONE IN A RANKRILLION";
    const ribbonSize = fitFontSize(ctx, ribbonText, CONTENT_W - 80, size => pixelFont(size), 14, 10, 1);
    drawText(ctx, ribbonText, X0 + 56, ribbonY + Math.round(ribbonH / 2), {
      font: pixelFont(ribbonSize), fill: "#1c1405", baseline: "middle",
    });
    yCursor = ribbonY + ribbonH + 12;
  }

  if (bestTopicValue) {
    const safeForTopic = {
      ...safeModel,
      bestTopic: bestTopicValue,
    };
    drawTopicBand(ctx, safeForTopic, yCursor, 104);
    yCursor += 104 + 12;
  } else {
    yCursor += 8;
  }

  const distribution = safeModel.distribution || buildDistributionModel(scoreKm, dayNumber);
  const panelY = Math.round(yCursor);
  const panelH = 928 - panelY;
  drawDistributionPanel(ctx, distribution, X0, panelY, CONTENT_W, panelH);

  // Seven-round ladder
  const ladderTop = 946;
  const colW = 130, gap = 8, totalW = 7 * colW + 6 * gap;
  const startX = Math.round((SHARE_CARD_WIDTH - totalW) / 2);
  rounds.forEach((round, i) => {
    const colX = startX + i * (colW + gap);
    const centerX = colX + Math.floor(colW / 2);
    const roundNumber = Number.isFinite(Number(round && round.round)) ? Number(round.round) : i + 1;
    const scored = !!(round && (round.scored === true || round.status === "scored"));

    drawPixelPanel(ctx, colX + 41, ladderTop, 48, 26, {
      outer: COLORS.ink, border: COLORS.line, fill: COLORS.panel, step: 2, borders: 3,
    });
    drawText(ctx, String(roundNumber), centerX, ladderTop + 13, {
      font: pixelFont(12), fill: COLORS.goldSoft, align: "center", baseline: "middle",
    });

    const spriteY = ladderTop + 32;
    if (scored) {
      drawSprite(ctx, images, (round && round.icon) || "", colX + 5, spriteY, 120, 120);
    } else {
      drawMissTile(ctx, colX + 5, spriteY, 120);
    }

    const points = scored ? clamp(Number(round && round.points) || 0, 0, 100) : 0;
    const tierIdx = Number.isInteger(round && round.tierIdx) ? round.tierIdx : 5;
    const barX = colX + 13, barY = spriteY + 120 + 10, barW = 104, barH = 14;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);
    ctx.fillStyle = COLORS.bg0;
    ctx.fillRect(barX, barY, barW, barH);
    const filled = Math.round((barW * points) / 100);
    if (filled > 0) {
      ctx.fillStyle = TIER_COLORS[clamp(tierIdx, 0, TIER_COLORS.length - 1)] || COLORS.gold;
      ctx.fillRect(barX, barY, filled, barH);
      ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
      ctx.fillRect(barX, barY, filled, 3);
    }

    const kmLabel = String((round && round.kmLabel) || (scored ? "+0" : "0"));
    drawText(ctx, kmLabel, centerX, barY + 22, {
      font: bodyFont(20, 700),
      fill: scored ? COLORS.text : COLORS.faint,
      align: "center",
      baseline: "top",
    });
  });

  // Footer
  const dividerY = 1184;
  for (let i = 0; i < 30; i++) {
    const colors = [COLORS.gold, COLORS.line, COLORS.teal, COLORS.line];
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(68 + i * 32, dividerY, 16, 4);
  }
  if (displayUrl) {
    const urlSize = fitFontSize(ctx, displayUrl, CONTENT_W, size => bodyFont(size, 600), 22, 12, 1);
    drawText(ctx, displayUrl, 540, 1204, {
      font: bodyFont(urlSize, 600), fill: COLORS.muted, align: "center", baseline: "top",
    });
  }
  const footerText = `Rankrillion #${dayNumber} · Daily country & city deep dive`;
  const footerSize = fitFontSize(ctx, footerText, CONTENT_W, size => bodyFont(size, 400), 14, 10, 1);
  drawText(ctx, footerText, 540, 1240, {
    font: bodyFont(footerSize, 400), fill: COLORS.faint, align: "center", baseline: "top",
  });

  drawFrame(ctx);
}

/* ------------------------------------------------------------------ */
/* High-level browser renderer                                         */
/* ------------------------------------------------------------------ */

export async function renderShareCard(day, results, url = "", options = {}) {
  const model = options.model || buildShareCardModel(day, results, url);
  await loadShareCardFonts({ timeoutMs: options.fontTimeoutMs ?? 1200 });
  const images = await loadShareCardImages(model, { timeoutMs: options.imageTimeoutMs ?? 4000 });
  const canvas = createShareCardCanvas();
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create a Canvas 2D context.");
  drawShareCard(ctx, model, images);
  const blob = await canvasToPngBlob(canvas);
  return { canvas, blob };
}

export default {
  buildShareCardModel,
  drawShareCard,
  renderShareCard,
  shareFileName,
  xShareUrl,
  canNativeShare,
  canShareFiles,
  canCopyPngImage,
  canCopyText,
};
