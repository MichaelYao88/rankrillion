import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT, MASCOT_ART, RANKRILLION_ART,
  buildShareCardModel, drawShareCard, shareFileName, fileNameForDay,
  xShareUrl, shareToXUrl, canNativeShare, canShareFiles, canSharePngFile,
  canCopyPngImage, canCopyText,
} from "../src/share-card.mjs";
import { buildDistributionModel } from "../src/distribution.mjs";
import { TIERS, MISS_GLYPH, formatShare } from "../src/game-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8");

const URL = "https://rankrillion.example/";

const mixedPrompts = [
  { metric: { title: "Murder rate", category: "Crime" } },
  { metric: { title: "City murder rate", category: "Crime" } },
  { metric: { title: "Estimated autism rate", category: "Health" } },
  { metric: { title: "Obesity", category: "Health" } },
  { metric: { title: "Suicide rate", category: "Health" } },
  { metric: { title: "Fertility rate", category: "Health" } },
  { metric: { title: "Obesity", category: "Food" } },
];

const mixedResults = [
  { status: "scored", tier: "rankrillion", tierIdx: 0, points: 100 },
  { status: "scored", tier: "deepcut", tierIdx: 1, points: 85 },
  { status: "scored", tier: "ishowspeed", tierIdx: 2, points: 60 },
  { status: "scored", tier: "immigrant", tierIdx: 3, points: 30 },
  { status: "scored", tier: "tourist", tierIdx: 4, points: 15 },
  { status: "scored", tier: "npc", tierIdx: 5, points: 10 },
  { status: "missed", tierIdx: null, points: 0 },
];

const perfectResults = Array.from({ length: 7 }, () => ({
  status: "scored", tier: "rankrillion", tierIdx: 0, points: 100,
}));

function createRecordingContext() {
  const calls = { fillRect: [], fillText: [], drawImage: [] };
  const ctx = {
    canvas: { width: 0, height: 0 },
    imageSmoothingEnabled: true,
    fillStyle: "",
    font: "",
    textAlign: "",
    textBaseline: "",
    fillRect(x, y, w, h) {
      calls.fillRect.push({ x, y, w, h, fillStyle: this.fillStyle });
    },
    fillText(text, x, y) {
      calls.fillText.push({
        text: String(text), x, y, font: this.font,
        fillStyle: this.fillStyle, textAlign: this.textAlign, textBaseline: this.textBaseline,
      });
    },
    drawImage(img, x, y, w, h) {
      calls.drawImage.push({ img, x, y, w, h, imageSmoothingEnabled: this.imageSmoothingEnabled });
    },
    measureText(text) {
      const match = String(this.font || "").match(/(\d+)px/);
      const size = match ? Number(match[1]) : 16;
      return { width: String(text).length * size * 0.6 };
    },
  };
  return { ctx, calls };
}

const stubImage = width => ({ width, height: width, complete: true });

const approxSize = call => {
  const match = String(call.font || "").match(/(\d+)px/);
  return match ? Number(match[1]) : 16;
};

const assertTextsWithinBounds = calls => {
  for (const call of calls.fillText) {
    const size = approxSize(call);
    const width = call.text.length * size * 0.6;
    let left = call.x;
    if (call.textAlign === "center") left = call.x - width / 2;
    else if (call.textAlign === "right") left = call.x - width;
    assert.ok(left >= -1, `${call.text} starts at ${left}`);
    assert.ok(left + width <= SHARE_CARD_WIDTH + 1, `${call.text} ends at ${left + width}`);
    assert.ok(call.y >= 0 && call.y <= SHARE_CARD_HEIGHT, `${call.text} y ${call.y}`);
  }
};

const findText = (calls, predicate) => calls.fillText.find(c => predicate(c.text));
const plotBgRect = calls => calls.fillRect.find(c => c.fillStyle === "#071121" && c.w === 864);

test("buildShareCardModel builds mixed-score card model and destination", () => {
  const day = { day: 12, prompts: mixedPrompts };
  const model = buildShareCardModel(day, mixedResults, URL);
  assert.equal(model.dayNumber, 12);
  assert.equal(model.scoreKm, 30_000);
  assert.equal(model.maxKm, 70_000);
  assert.equal(model.perfect, false);
  assert.equal(model.caption, formatShare(day, mixedResults, URL));
  assert.match(model.caption, /You know your murder rates!/);
  assert.equal(model.destination.tierId, "immigrant");
  assert.equal(model.destination.destName, "Harbor Metropolis");
  assert.equal(model.destination.destImg, "./assets/art/dest-immigrant.png");
  assert.equal(model.rounds.length, 7);
  assert.deepEqual(model.rounds.map(r => r.status), [
    "scored", "scored", "scored", "scored", "scored", "scored", "missed",
  ]);
  assert.deepEqual(model.rounds.map(r => r.round), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(model.rounds.map(r => r.points), [100, 85, 60, 30, 15, 10, 0]);
  assert.deepEqual(model.rounds.map(r => r.kmLabel), [
    "+10k", "+8.5k", "+6k", "+3k", "+1.5k", "+1k", "0",
  ]);
  assert.equal(model.rounds[0].tierId, "rankrillion");
  assert.equal(model.rounds[0].tierIdx, 0);
  assert.equal(model.rounds[0].icon, "./assets/art/tier-rankrillion.png");
  assert.equal(model.rounds[6].tierId, null);
  assert.equal(model.rounds[6].tierIdx, null);
  assert.equal(model.rounds[6].icon, null);
  assert.equal(model.rounds[6].km, 0);
  assert.equal(model.bestTopic, "murder rates");
  assert.equal(model.callout, "You know your murder rates!");
  assert.equal(model.url, URL);
  assert.equal(model.displayUrl, "rankrillion.example/");
  assert.equal(model.fileName, "rankrillion-day-12.png");
  const expectedDistribution = buildDistributionModel(30_000, 12);
  assert.equal(model.distribution.dayNumber, "12");
  assert.equal(model.distribution.percentile, expectedDistribution.percentile);
  assert.equal(model.distribution.topPercent, 100 - expectedDistribution.percentile);
  assert.deepEqual(model.distribution.params, expectedDistribution.params);
  assert.equal(model.distribution.headline, expectedDistribution.headline);
  assert.equal(model.distribution.topLabel, expectedDistribution.topLabel);
  assert.equal(model.distribution.kicker, "Distance vs other players");
  assert.match(model.distribution.ariaLabel, /30,000 of 70,000 km/);
  assert.match(model.distribution.ariaLabel, /better than \d+ percent of players/);
});

test("buildShareCardModel handles a perfect day", () => {
  const day = { day: 1, prompts: mixedPrompts };
  const model = buildShareCardModel(day, perfectResults, URL);
  assert.equal(model.scoreKm, 70_000);
  assert.equal(model.maxKm, 70_000);
  assert.equal(model.perfect, true);
  assert.match(model.caption, /^Rankrillion #1 — 70,000 \/ 70,000 km/);
  assert.deepEqual(model.distribution, buildDistributionModel(70_000, 1));
  assert.equal(model.distribution.percentile, 99);
  assert.equal(model.distribution.topLabel, "Top 1%");
  assert.equal(model.destination.tierId, "rankrillion");
  assert.equal(model.destination.destName, "Bioluminescent Paradise Lagoon");
  assert.equal(model.destination.destImg, "./assets/art/dest-rankrillion.png");
  for (const round of model.rounds) {
    assert.equal(round.status, "scored");
    assert.equal(round.tierId, "rankrillion");
    assert.equal(round.tierIdx, 0);
    assert.equal(round.icon, "./assets/art/tier-rankrillion.png");
    assert.equal(round.kmLabel, "+10k");
  }
});

test("buildShareCardModel handles all misses and missing/partial data", () => {
  const allMissed = Array(7).fill({ status: "missed", tierIdx: null, points: 0 });
  const day = { day: 3, prompts: mixedPrompts };
  const model = buildShareCardModel(day, allMissed, URL);
  assert.equal(model.scoreKm, 0);
  assert.equal(model.perfect, false);
  assert.equal(model.destination.tierId, "npc");
  assert.equal(model.destination.destName, "Airport Parking Lot");
  assert.equal(model.destination.destImg, "./assets/art/dest-npc.png");
  assert.equal(model.rounds.length, 7);
  for (const round of model.rounds) {
    assert.equal(round.status, "missed");
    assert.equal(round.icon, null);
    assert.equal(round.kmLabel, "0");
  }
  assert.equal(model.bestTopic, null);
  assert.equal(model.callout, "");
  assert.doesNotMatch(model.caption, /You know your/);
  assert.equal(model.fileName, "rankrillion-day-3.png");

  const sparse = buildShareCardModel(undefined, undefined, undefined);
  assert.equal(sparse.dayNumber, 0);
  assert.equal(sparse.scoreKm, 0);
  assert.equal(sparse.maxKm, 70_000);
  assert.equal(sparse.rounds.length, 7);
  assert.equal(sparse.rounds.every(r => r.status === "missed"), true);
  assert.equal(sparse.destination.tierId, "npc");
  assert.equal(sparse.url, "");
  assert.equal(sparse.displayUrl, "");
  assert.equal(sparse.fileName, "rankrillion-day-0.png");
  assert.equal(sparse.bestTopic, null);
  assert.equal(sparse.callout, "");

  const partial = buildShareCardModel(
    { day: 5, prompts: [{ metric: { title: "Obesity", category: "Health" } }] },
    [{ status: "scored", tierIdx: 0, points: 100 }],
    URL,
  );
  assert.equal(partial.rounds.length, 7);
  assert.equal(partial.rounds[0].scored, true);
  assert.equal(partial.rounds[0].tierId, "rankrillion");
  assert.equal(partial.rounds[0].icon, "./assets/art/tier-rankrillion.png");
  assert.equal(partial.rounds[1].status, "missed");
  assert.equal(partial.bestTopic, "obesity");
  assert.equal(partial.callout, "You know your obesity!");
});

test("filename, caption, and X share URL helpers", () => {
  const model = buildShareCardModel({ day: 9, prompts: mixedPrompts }, mixedResults, URL);
  assert.equal(shareFileName(model), "rankrillion-day-9.png");
  assert.equal(shareFileName(9), "rankrillion-day-9.png");
  assert.equal(shareFileName({ dayNumber: 11 }), "rankrillion-day-11.png");
  assert.equal(fileNameForDay(4), "rankrillion-day-4.png");
  assert.equal(model.caption, formatShare({ day: 9, prompts: mixedPrompts }, mixedResults, URL));
  assert.ok(model.caption.endsWith(URL));
  assert.match(model.caption, /You know your murder rates!/);
  assert.equal(xShareUrl(model.caption), `https://twitter.com/intent/tweet?text=${encodeURIComponent(model.caption)}`);
  assert.equal(shareToXUrl("hello & world"), "https://twitter.com/intent/tweet?text=hello%20%26%20world");
  const decoded = decodeURIComponent(xShareUrl(model.caption).split("?text=")[1]);
  assert.equal(decoded, model.caption);
});

test("action capability helpers detect native share, files, clipboard image, and text", () => {
  assert.equal(canNativeShare(null), false);
  assert.equal(canNativeShare({}), false);
  assert.equal(canNativeShare({ share() {} }), true);

  const fileNav = {
    share() {},
    canShare(payload) {
      return Array.isArray(payload.files) && payload.files.length === 1;
    },
  };
  assert.equal(canShareFiles(fileNav, { name: "card.png" }), true);
  assert.equal(canSharePngFile(fileNav, { name: "card.png" }), true);
  assert.equal(canShareFiles(fileNav, null), false);
  assert.equal(canShareFiles({}, { name: "card.png" }), false);
  assert.equal(canShareFiles({ canShare() { throw new Error("no"); } }, {}), false);

  const Ctor = function ClipboardItem() {};
  assert.equal(canCopyPngImage({ clipboard: { write() {} } }, Ctor), true);
  assert.equal(canCopyPngImage({ clipboard: { write() {} } }, undefined), false);
  assert.equal(canCopyPngImage({ clipboard: {} }, Ctor), false);
  assert.equal(canCopyPngImage(null, Ctor), false);
  const UnsupportedCtor = function ClipboardItem() {};
  UnsupportedCtor.supports = type => type !== "image/png";
  assert.equal(canCopyPngImage({ clipboard: { write() {} } }, UnsupportedCtor), false);
  const SupportedCtor = function ClipboardItem() {};
  SupportedCtor.supports = type => type === "image/png";
  assert.equal(canCopyPngImage({ clipboard: { write() {} } }, SupportedCtor), true);

  assert.equal(canCopyText({ clipboard: { writeText() {} } }), true);
  assert.equal(canCopyText({ clipboard: {} }), false);
  assert.equal(canCopyText(null), false);
});

test("drawShareCard renders 1080x1350 with crisp sprites, all rounds, and plain text", () => {
  const day = { day: 4, prompts: mixedPrompts };
  const model = buildShareCardModel(day, perfectResults, URL);
  const { ctx, calls } = createRecordingContext();
  const images = new Map();
  const mascot = stubImage(64);
  const destination = stubImage(240);
  images.set(MASCOT_ART, mascot);
  images.set(RANKRILLION_ART, stubImage(64));
  images.set(model.destination.destImg, destination);
  const tierImages = [];
  for (let i = 0; i < 7; i++) {
    const img = stubImage(64);
    tierImages.push(img);
    images.set(`./assets/art/tier-${i}.png`, img);
  }
  model.rounds.forEach((round, i) => { round.icon = `./assets/art/tier-${i}.png`; });

  drawShareCard(ctx, model, images);

  assert.equal(SHARE_CARD_WIDTH, 1080);
  assert.equal(SHARE_CARD_HEIGHT, 1350);
  assert.equal(ctx.canvas.width, 1080);
  assert.equal(ctx.canvas.height, 1350);
  assert.equal(ctx.imageSmoothingEnabled, false);

  const destinationDraw = calls.drawImage.find(c => c.img === destination);
  assert.ok(destinationDraw);
  assert.equal(destinationDraw.w, 464);
  assert.equal(destinationDraw.h, 252);
  assert.equal(destinationDraw.imageSmoothingEnabled, false);

  const tierDraws = calls.drawImage.filter(c => tierImages.includes(c.img));
  assert.equal(tierDraws.length, 7);
  for (const draw of tierDraws) {
    assert.equal(draw.w, 120);
    assert.equal(draw.h, 120);
    assert.equal(draw.imageSmoothingEnabled, false);
  }
  for (const draw of calls.drawImage) {
    assert.equal(draw.imageSmoothingEnabled, false);
    assert.equal(Number.isInteger(draw.x), true);
    assert.equal(Number.isInteger(draw.y), true);
    assert.equal(Number.isInteger(draw.w), true);
    assert.equal(Number.isInteger(draw.h), true);
  }

  const texts = calls.fillText.map(c => c.text);
  assert.ok(texts.some(t => t.includes("RANKRILLION")));
  assert.ok(texts.some(t => t.includes("DAY #4")));
  assert.ok(texts.some(t => t.includes("70,000")));
  assert.ok(texts.some(t => t.includes("murder rates")));
  assert.ok(texts.some(t => t.includes("rankrillion.example/")));
  assert.ok(texts.some(t => t.includes("PERFECT DIVE")));
  assert.equal(model.distribution.kicker, "Distance vs other players");
  assert.ok(texts.includes(model.distribution.kicker));
  assert.ok(texts.includes(model.distribution.headline));
  assert.ok(texts.includes(model.distribution.topLabel));
  assert.ok(texts.includes("Avg"));
  assert.ok(texts.includes("You · 70,000 km"));
  assert.ok(texts.includes("0 km"));
  assert.ok(texts.includes("35,000 km"));
  assert.ok(texts.includes("70,000 km"));
  const youCall = findText(calls, t => t.startsWith("You ·"));
  const avgCall = findText(calls, t => t === "Avg");
  assert.ok(youCall && avgCall);
  assert.ok(avgCall.y > youCall.y + 40, "Avg label sits clearly below You callout");
  assert.ok(youCall.x > 108 && youCall.x < 972, "You callout stays inside plot");
  assert.ok(avgCall.x > 108 && avgCall.x < 972, "Avg label stays inside plot");
  assert.ok(calls.fillRect.some(c => c.fillStyle === "rgba(246, 196, 83, 0.38)"));
  assert.equal(texts.some(t => t === MISS_GLYPH || [...t].includes(MISS_GLYPH)), false);
  for (const tier of TIERS) {
    assert.equal(texts.some(t => t.includes(tier.glyph)), false, tier.glyph);
  }
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(texts.join(" ")), false);
  for (const call of calls.fillText) {
    assert.equal(Number.isInteger(call.x), true, call.text);
    assert.equal(Number.isInteger(call.y), true, call.text);
    const sizeMatch = call.font.match(/(\d+)px/);
    assert.ok(sizeMatch, call.font);
    assert.equal(String(Number(sizeMatch[1])), sizeMatch[1]);
  }
  assertTextsWithinBounds(calls);
});

test("drawShareCard handles missed rounds and missing images with pixel placeholders", () => {
  const model = buildShareCardModel({ day: 8, prompts: mixedPrompts }, mixedResults, URL);
  const { ctx, calls } = createRecordingContext();
  drawShareCard(ctx, model, new Map());

  assert.equal(ctx.canvas.width, 1080);
  assert.equal(ctx.canvas.height, 1350);
  assert.equal(calls.drawImage.length, 0);
  assert.ok(calls.fillRect.length > 100);
  const texts = calls.fillText.map(c => c.text);
  assert.ok(texts.some(t => t.includes("30,000")));
  assert.ok(texts.some(t => t.includes("murder rates")));
  assert.ok(texts.some(t => t.includes("rankrillion.example/")));
  assert.ok(texts.some(t => t === "0"));
  assert.equal(texts.some(t => t === MISS_GLYPH || [...t].includes(MISS_GLYPH)), false);
  for (const tier of TIERS) {
    assert.equal(texts.some(t => t.includes(tier.glyph)), false, tier.glyph);
  }

  // Without a topic the band collapses and the ladder moves up, keeping the card valid.
  const noTopic = buildShareCardModel(
    { day: 8, prompts: mixedPrompts },
    Array(7).fill({ status: "missed", points: 0 }),
    URL,
  );
  const { ctx: ctx2, calls: calls2 } = createRecordingContext();
  drawShareCard(ctx2, noTopic, {});
  assert.equal(calls2.fillText.some(t => t.text.includes("You know your")), false);
  assert.ok(calls2.fillText.some(t => t.text.includes("Better than")));
  assert.ok(calls2.fillText.some(t => t.text.includes("rankrillion.example/")));
  assert.equal(calls2.fillRect.some(c => c.fillStyle === "rgba(246, 196, 83, 0.38)"), false);
  assertTextsWithinBounds(calls2);
});

test("non-perfect card uses the free space to enlarge the bell-curve plot", () => {
  const { ctx: perfectCtx, calls: perfectCalls } = createRecordingContext();
  drawShareCard(perfectCtx, buildShareCardModel({ day: 4, prompts: mixedPrompts }, perfectResults, URL), {});
  const perfectPlot = plotBgRect(perfectCalls);
  assert.ok(perfectPlot);

  const { ctx: normalCtx, calls: normalCalls } = createRecordingContext();
  drawShareCard(normalCtx, buildShareCardModel({ day: 4, prompts: mixedPrompts }, mixedResults, URL), {});
  const normalPlot = plotBgRect(normalCalls);
  assert.ok(normalPlot);
  assert.ok(normalPlot.h > perfectPlot.h + 20, `expected larger non-perfect plot: ${normalPlot.h} vs ${perfectPlot.h}`);
  assert.ok(normalPlot.y < perfectPlot.y);
});

test("perfect card with a very long topic keeps all text inside its bands", () => {
  const longTopic = "estimated metropolitan homicide victimization rates across small island nations";
  const prompts = Array.from({ length: 7 }, () => ({
    metric: { title: longTopic, category: "Crime" },
  }));
  const model = buildShareCardModel({ day: 33, prompts }, perfectResults, URL);
  assert.match(model.bestTopic || "", /homicide/);
  const { ctx, calls } = createRecordingContext();
  drawShareCard(ctx, model, new Map());

  const topicCalls = calls.fillText.filter(c => /estimated|metropolitan|homicide|victimization/i.test(c.text));
  assert.ok(topicCalls.length > 0);
  for (const call of topicCalls) {
    assert.ok(call.y > 560 && call.y < 680, `${call.text} y=${call.y}`);
  }
  const panelBg = plotBgRect(calls);
  assert.ok(panelBg && panelBg.y > 680, "bell panel sits below the fixed topic band");
  assertTextsWithinBounds(calls);
});

test("share sheet primary action is labelled Share to IG/FB", () => {
  const app = read("src/app.mjs");
  assert.ok(app.includes("Share to IG/FB"));
  assert.equal(app.includes("Native Share"), false);
  assert.ok(app.includes("navigator.share"));
});
