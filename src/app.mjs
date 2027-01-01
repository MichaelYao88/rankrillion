import {
  TIERS, TIER_BY_ID, MISS_GLYPH, PROMPT_LIMIT_MS, MAX_SCORE,
  normalizeText, baseCityName, matchAnswer, scoreResults, tierOfResult,
  nextDivePrompt, utcDateString, msUntilNextUtcMidnight, timeLeftMs, formatValue, formatUnit,
  distanceKm, formatDistance, rejectionMessage, eligibleSuggestions, missingCountryName,
  CUMULATIVE_ZONES, zoneForCumulativeKm, panoramaFractionForKm, journeyDurationMs, cumulativeKm,
  roundVehicleTimeline, vehicleAtTime,
  sampleAnswerView, remapCosmeticResults,
} from "./game-core.mjs";
import {
  play as playSfx, stop as stopSfx, tick as tickSfx, resetTick, playTier,
  preload as preloadSfx, mountSoundToggle,
} from "./sfx.mjs";
import { frameMapHtml } from "./frame-map.mjs";
import {
  buildShareCardModel, renderShareCard, shareFileName, xShareUrl,
  canNativeShare, canShareFiles, canCopyPngImage,
} from "./share-card.mjs";
import { mountReportIssue, APP_VERSION } from "./report-issue.mjs";

const LS_PREFIX = "rankrillion:v7:";
const MISSING_COUNTRY_BONUS_MS = 10_000;
let worldMap = null;
const $ = sel => document.querySelector(sel);
const app = $("#app");

// Keep the touch prompt view pinned to the visible viewport (above the
// on-screen keyboard) so there is never blank scrollable space below the card.
function syncPromptViewportHeight() {
  if (!document.body.classList.contains("is-prompt-view")) return;
  const vv = window.visualViewport;
  const h = Math.round(vv && vv.height ? vv.height : window.innerHeight);
  document.documentElement.style.setProperty("--prompt-viewport-height", `${h}px`);
}

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

const fmtInt = n => Number(n).toLocaleString("en-US");
const fmtKmNum = points => distanceKm(points).toLocaleString("en-US");
const isNarrow = () => typeof matchMedia === "function" && matchMedia("(max-width: 640px)").matches;
const fmtDate = iso => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
  weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const fmtDateShort = iso => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
  weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
});
const domainIcon = d => (d === "city" ? "🌆" : "🌍");
const domainName = d => (d === "city" ? "City" : "Country");
const MASCOT = "./assets/art/mascot-explorer.png";

const JOURNEY_ART = {
  walk: "./assets/art/travel-walk.png",
  bike: "./assets/art/travel-bike.png",
  train: "./assets/art/travel-train.png",
  plane: "./assets/art/travel-plane.png",
  heli: "./assets/art/travel-heli.png",
  rocket: "./assets/art/travel-rocket.png",
};
const JOURNEY_STAGES = CUMULATIVE_ZONES.map(z => ({
  ...z,
  img: JOURNEY_ART[z.transport],
}));
const JOURNEY_SOUNDS = [
  "leg-1", "leg-2", "leg-3", "leg-4", "leg-5", "leg-6", "journey-land",
];
const LANDING_BEAT_MS = 500;
const FANFARE_DELAY_MS = 350;

// Seamless 11-panel full-length panorama (6 major destinations + 5 full-length transition scenes).
const PANORAMA_SRC = "./assets/art/world-panorama.jpg";
const PANORAMA_ASPECT = 9700 / 540;

// Mostly linear travel with soft ease-in/out so the scenery starts moving right away.
function easeTravel(x) {
  return 0.7 * x + 0.3 * easeInOutSine(x);
}

// Transport-specific floating/bobbing: top fraction of viewport height, bob
// amplitude (fraction) and frequency (Hz), plus a resting tilt in degrees.
const TRAVELER_PROFILES = {
  walk: { top: 0.64, bob: 0.012, freq: 3.0, rot: 0 },
  bike: { top: 0.63, bob: 0.016, freq: 5.0, rot: 0 },
  train: { top: 0.65, bob: 0.003, freq: 1.4, rot: 0 },
  plane: { top: 0.30, bob: 0.022, freq: 1.8, rot: -8 },
  heli: { top: 0.32, bob: 0.028, freq: 2.6, rot: 0 },
  rocket: { top: 0.26, bob: 0.028, freq: 2.2, rot: -16 },
};

function easeInOutSine(x) {
  return -(Math.cos(Math.PI * x) - 1) / 2;
}

const domainArt = d => {
  const src = d === "city" ? "./assets/art/icon-city.png" : "./assets/art/icon-country.png";
  const alt = d === "city" ? "City icon" : "Country icon";
  return `<img class="pix chip-icon" src="${src}" alt="${alt}" width="32" height="32" decoding="async" draggable="false" />`;
};
function tierArt(tierIdx, w = 48, h = 48, cls = "pix tier-art") {
  const tier = TIERS[tierIdx] || TIERS[TIERS.length - 1];
  if (!tier.icon) return `<span class="tier-glyph">${tier.glyph}</span>`;
  return `<img class="${cls}" src="${tier.icon}" alt="${esc(tier.name)}" width="${w}" height="${h}" decoding="async" draggable="false" />`;
}
function mascotImg(w = 44, h = 44, cls = "pix") {
  return `<img class="${cls}" src="${MASCOT}" alt="Rankrillion explorer emblem" width="${w}" height="${h}" decoding="async" draggable="false" />`;
}
function pixelCompassSvg(size = 16, cls = "pixel-icon") {
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" focusable="false">
    <rect x="5" y="1" width="6" height="2" fill="#f6c453"/>
    <rect x="3" y="3" width="2" height="2" fill="#f6c453"/>
    <rect x="11" y="3" width="2" height="2" fill="#f6c453"/>
    <rect x="1" y="5" width="2" height="6" fill="#f6c453"/>
    <rect x="13" y="5" width="2" height="6" fill="#f6c453"/>
    <rect x="3" y="11" width="2" height="2" fill="#f6c453"/>
    <rect x="11" y="11" width="2" height="2" fill="#f6c453"/>
    <rect x="5" y="13" width="6" height="2" fill="#f6c453"/>
    <rect x="7" y="4" width="2" height="8" fill="#64f0ff"/>
    <rect x="4" y="7" width="8" height="2" fill="#64f0ff"/>
    <rect x="7" y="7" width="2" height="2" fill="#040a14"/>
  </svg>`;
}
function pixelTrophySvg(size = 18, cls = "pixel-icon") {
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" focusable="false">
    <rect x="4" y="1" width="8" height="2" fill="#f6c453"/>
    <rect x="3" y="3" width="10" height="6" fill="#ffe4a3"/>
    <rect x="1" y="4" width="2" height="4" fill="#f6c453"/>
    <rect x="13" y="4" width="2" height="4" fill="#f6c453"/>
    <rect x="6" y="9" width="4" height="2" fill="#f6c453"/>
    <rect x="5" y="11" width="6" height="2" fill="#f6c453"/>
    <rect x="4" y="13" width="8" height="2" fill="#9a6b14"/>
    <rect x="7" y="4" width="2" height="3" fill="#fff6d8"/>
  </svg>`;
}
function pixelDividerSvg(cls = "pixel-divider-svg") {
  const blocks = Array.from({ length: 15 }, (_, i) => {
    const colors = ["#f6c453", "#2a4a77", "#48d7c9", "#2a4a77"];
    return `<rect x="${i * 8}" y="2" width="5" height="4" fill="${colors[i % colors.length]}"/>`;
  }).join("");
  return `<svg class="${cls}" width="120" height="8" viewBox="0 0 120 8" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${blocks}</svg>`;
}

let schedule = null;
let day = null;
let places = null;
let baseTables = null;
let state = null;
let isToday = true;
let banner = "";
let timerHandle = null;
let countdownHandle = null;
let shareUrl = "";
let journeyTimers = [];
let journeyToken = 0;
let activeJourney = null;
let journeyRaf = null;
let shareDialogState = null;
let resultsRenderToken = 0;
let bootError = "";

function reportContext() {
  const context = { page: isToday ? "play" : "archive-play" };
  if (day) {
    context.dayNumber = day.day;
    context.date = day.date;
  }
  if (state) {
    context.phase = state.phase;
    if (state.phase === "prompt" || state.phase === "reveal") {
      const prompt = day && day.prompts ? day.prompts[state.current] : null;
      context.roundIndex = state.current + 1;
      context.roundCount = 7;
      if (prompt) {
        context.prompt = {
          question: prompt.question,
          title: prompt.title,
          metricTitle: prompt.metric && prompt.metric.title,
          metricStat: prompt.metric && prompt.metric.stat,
        };
      }
    }
  }
  if (bootError) {
    context.phase = "load-error";
    context.errorMessage = bootError;
  }
  return context;
}

function dataUrl(rel) {
  return new URL(rel, import.meta.url).href;
}

async function getJson(rel) {
  const res = await fetch(dataUrl(rel), { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load ${rel} (${res.status})`);
  return res.json();
}

function loadState(date) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + date);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.date === date && Array.isArray(s.results) && s.results.length === 7 &&
          Number.isInteger(s.current) && s.current >= 0 && s.current < 7 &&
          ["intro", "prompt", "reveal", "done"].includes(s.phase)) {
        // An intro save is only valid while nothing has been answered yet.
        if (s.phase === "intro" && s.results.some(Boolean)) s.phase = "prompt";
        if (s.phase === "intro") s.promptStartedAt = null;
        s.promptBonusMs = Number(s.promptBonusMs) || 0;
        return s;
      }
    }
  } catch { /* storage unavailable */ }
  return {
    date,
    day: day.day,
    current: 0,
    phase: "intro",
    results: Array(7).fill(null),
    promptStartedAt: null,
    promptBonusMs: 0,
    completedAt: null,
  };
}

function saveState() {
  try { localStorage.setItem(LS_PREFIX + state.date, JSON.stringify(state)); } catch { /* ignore */ }
}

function hasPlayedDate(date) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + date);
    if (!raw) return false;
    const s = JSON.parse(raw);
    return !!(s && s.date === date && s.phase === "done" && Array.isArray(s.results));
  } catch { return false; }
}

function nextDiveAction() {
  if (!schedule || !day) return null;
  const today = utcDateString();
  const scheduleDates = schedule.days.map(d => d.date);
  const playedDates = scheduleDates.filter(date => date < today && hasPlayedDate(date));
  return nextDivePrompt(today, day.date, scheduleDates, playedDates);
}

function openUnlockDialog() {
  closeUnlockDialog();
  const overlay = document.createElement("div");
  overlay.className = "unlock-overlay";
  overlay.id = "unlockModal";
  overlay.innerHTML = `
    <section class="unlock-card" role="dialog" aria-modal="true" aria-labelledby="unlockTitle">
      <button type="button" class="unlock-close" aria-label="Close">×</button>
      ${mascotImg(64, 64, "pix unlock-mascot")}
      <p class="eyebrow">Rankrillion Unlimited</p>
      <h2 id="unlockTitle">Unlock unlimited</h2>
      <p>You've played today's and yesterday's dives. Unlimited is coming soon: it will open every past puzzle, any time.</p>
      <button type="button" class="btn btn-primary" id="unlockCloseBtn">Keep exploring</button>
    </section>`;
  const onKey = e => { if (e.key === "Escape") closeUnlockDialog(); };
  overlay.addEventListener("click", e => { if (e.target === overlay) closeUnlockDialog(); });
  document.body.append(overlay);
  overlay.querySelectorAll(".unlock-close, #unlockCloseBtn").forEach(b => b.addEventListener("click", closeUnlockDialog));
  document.addEventListener("keydown", onKey);
  overlay._onKey = onKey;
  overlay.querySelector("#unlockCloseBtn")?.focus();
}

function closeUnlockDialog() {
  const overlay = document.getElementById("unlockModal");
  if (!overlay) return;
  if (overlay._onKey) document.removeEventListener("keydown", overlay._onKey);
  overlay.remove();
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall back below */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = typeof document.execCommand === "function" ? document.execCommand("copy") : false;
    ta.remove();
    return !!ok;
  } catch { return false; }
}

function closeShareDialog({ restoreFocus = true } = {}) {
  const dialog = shareDialogState;
  if (!dialog) return;
  shareDialogState = null;
  dialog.closed = true;
  dialog.token += 1;
  if (dialog.onKey) document.removeEventListener("keydown", dialog.onKey, true);
  if (dialog.overlay && dialog.overlay.parentNode) dialog.overlay.remove();
  document.body.classList.remove("share-open");
  if (app) {
    app.inert = false;
    app.removeAttribute("inert");
  }
  if (dialog.objectUrls) {
    for (const objectUrl of dialog.objectUrls) {
      try { URL.revokeObjectURL(objectUrl); } catch { /* ignore */ }
    }
    dialog.objectUrls.clear();
  }
  if (restoreFocus) {
    const shareBtn = document.getElementById("shareResultBtn");
    if (shareBtn) shareBtn.focus({ preventScroll: true });
  }
}

function openShareDialog(dayData, results, url, options = {}) {
  closeShareDialog({ restoreFocus: false });
  const model = options.model || buildShareCardModel(dayData, results, url);
  const caption = model.caption;
  const fileName = model.fileName || shareFileName(model);
  const nativeSupported = canNativeShare(navigator);
  const getClipboardItem = () => (typeof ClipboardItem !== "undefined" ? ClipboardItem : undefined);
  const copyImageSupported = canCopyPngImage(navigator, getClipboardItem());

  const overlay = document.createElement("div");
  overlay.className = "share-overlay";
  overlay.id = "shareOverlay";
  overlay.innerHTML = `
    <section class="share-sheet" role="dialog" aria-modal="true" aria-labelledby="shareTitle" aria-describedby="shareCaption" tabindex="-1">
      <button type="button" class="share-close" id="shareCloseBtn" aria-label="Close share dialog">×</button>
      <div class="share-preview" id="sharePreview">
        <div class="share-preview-frame" id="sharePreviewFrame">
          <div class="share-preview-loading" id="sharePreviewLoading">Crafting your card…</div>
        </div>
      </div>
      <div class="share-content">
        <p class="eyebrow share-eyebrow">Rankrillion #${esc(model.dayNumber)}</p>
        <h2 id="shareTitle" class="share-title">Share your dive</h2>
        <p class="share-caption" id="shareCaption">${esc(caption)}</p>
        <div class="share-actions-grid" id="shareActions">
          <button type="button" class="share-action share-action-primary" id="shareNativeBtn" data-action="native">
            <span class="action-label">Share to IG/FB</span>
            <span class="action-hint" id="shareNativeHint"></span>
          </button>
          <button type="button" class="share-action" id="shareDownloadBtn" data-action="download">
            <span class="action-label">Download PNG</span>
            <span class="action-hint" id="shareDownloadHint"></span>
          </button>
          <button type="button" class="share-action" id="shareCopyImageBtn" data-action="copy-image">
            <span class="action-label">Copy Image</span>
            <span class="action-hint" id="shareCopyImageHint"></span>
          </button>
          <button type="button" class="share-action" id="shareCopyTextBtn" data-action="copy-text">
            <span class="action-label">Copy Text</span>
            <span class="action-hint">Copies the spoiler-free caption</span>
          </button>
          <a class="share-action share-action-x" id="shareXBtn" data-action="x" href="${esc(xShareUrl(caption))}" target="_blank" rel="noopener noreferrer">
            <span class="action-label">Share to X</span>
            <span class="action-hint">Opens X with the caption (text only)</span>
          </a>
        </div>
        <p class="share-status" id="shareStatus" role="status" aria-live="polite"></p>
      </div>
    </section>`;
  document.body.append(overlay);
  document.body.classList.add("share-open");
  if (app) {
    app.inert = true;
    app.setAttribute("inert", "");
  }

  const sheet = overlay.querySelector(".share-sheet");
  const closeBtn = overlay.querySelector("#shareCloseBtn");
  const previewFrame = overlay.querySelector("#sharePreviewFrame");
  const loading = overlay.querySelector("#sharePreviewLoading");
  const statusEl = overlay.querySelector("#shareStatus");
  const nativeBtn = overlay.querySelector("#shareNativeBtn");
  const nativeHint = overlay.querySelector("#shareNativeHint");
  const downloadBtn = overlay.querySelector("#shareDownloadBtn");
  const downloadHint = overlay.querySelector("#shareDownloadHint");
  const copyImageBtn = overlay.querySelector("#shareCopyImageBtn");
  const copyImageHint = overlay.querySelector("#shareCopyImageHint");
  const copyTextBtn = overlay.querySelector("#shareCopyTextBtn");
  const xBtn = overlay.querySelector("#shareXBtn");

  const dialog = {
    overlay,
    sheet,
    closed: false,
    token: 0,
    blob: null,
    canvas: null,
    model,
    fileName,
    objectUrls: new Set(),
    renderFailed: false,
    onKey: null,
  };
  shareDialogState = dialog;

  const setStatus = (message, kind = "ok") => {
    if (dialog.closed) return;
    statusEl.textContent = message;
    statusEl.dataset.kind = kind === "error" ? "error" : "ok";
  };

  const updateButtons = () => {
    if (dialog.closed) return;
    nativeBtn.disabled = !nativeSupported;
    nativeHint.textContent = nativeSupported
      ? (dialog.blob ? "Uses your device's share sheet (PNG when supported)" : "Uses your device's share sheet")
      : "Not supported in this browser.";

    const hasBlob = !!dialog.blob;
    downloadBtn.disabled = !hasBlob;
    downloadHint.textContent = hasBlob
      ? `Saves ${fileName} (1080×1350)`
      : (dialog.renderFailed ? "Card unavailable — use Copy Text or Share to X." : "Preparing PNG…");

    copyImageBtn.disabled = !copyImageSupported || !hasBlob;
    copyImageHint.textContent = !copyImageSupported
      ? "Clipboard image copy isn't supported here — use Download PNG."
      : hasBlob
        ? "Copies the PNG to your clipboard"
        : (dialog.renderFailed ? "Card unavailable — use Download PNG or Copy Text." : "Preparing PNG…");
  };

  const getFocusable = () => [...overlay.querySelectorAll("button:not([disabled]), a[href]")]
    .filter(el => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true");

  const focusFirstAction = () => {
    const first = [nativeBtn, downloadBtn, copyImageBtn, copyTextBtn].find(btn => !btn.disabled) || xBtn;
    if (first && typeof first.focus === "function") first.focus({ preventScroll: true });
  };

  const onKey = e => {
    if (dialog.closed) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeShareDialog();
      return;
    }
    if (e.key !== "Tab") return;
    const focusable = getFocusable();
    if (!focusable.length) {
      e.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || !overlay.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || !overlay.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  };
  dialog.onKey = onKey;
  document.addEventListener("keydown", onKey, true);

  overlay.addEventListener("click", e => {
    if (e.target === overlay) closeShareDialog();
  });
  closeBtn.addEventListener("click", () => closeShareDialog());

  nativeBtn.addEventListener("click", async () => {
    if (dialog.closed || !canNativeShare(navigator)) return;
    playSfx("click");
    const title = `Rankrillion #${model.dayNumber}`;
    try {
      let sharedWithFile = false;
      if (dialog.blob && typeof File === "function") {
        const file = new File([dialog.blob], fileName, { type: "image/png" });
        if (canShareFiles(navigator, file)) {
          await navigator.share({ files: [file], title, text: caption });
          sharedWithFile = true;
        }
      }
      if (!sharedWithFile) await navigator.share({ title, text: caption });
      setStatus(sharedWithFile ? "Shared the PNG + caption." : "Shared the caption.", "ok");
    } catch (err) {
      if (err && err.name === "AbortError") return;
      setStatus("Couldn't open the share sheet — try Download PNG or Copy Text.", "error");
    }
  });

  downloadBtn.addEventListener("click", async () => {
    if (dialog.closed) return;
    playSfx("click");
    try {
      let blob = dialog.blob;
      if (!blob) {
        setStatus("Regenerating the PNG…", "ok");
        const rendered = await renderShareCard(dayData, results, url, { model });
        if (dialog.closed || shareDialogState !== dialog) return;
        dialog.canvas = rendered.canvas;
        dialog.blob = blob = rendered.blob;
        previewFrame.innerHTML = "";
        rendered.canvas.className = "share-card-canvas";
        rendered.canvas.setAttribute("role", "img");
        rendered.canvas.setAttribute("aria-label", `Rankrillion day ${model.dayNumber} share card`);
        previewFrame.append(rendered.canvas);
        updateButtons();
      }
      const objectUrl = URL.createObjectURL(blob);
      dialog.objectUrls.add(objectUrl);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = fileName;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => {
        try { URL.revokeObjectURL(objectUrl); } catch { /* ignore */ }
        dialog.objectUrls.delete(objectUrl);
        if (shareDialogState) shareDialogState.objectUrls.delete(objectUrl);
      }, 1500);
      setStatus(`PNG downloaded — ${fileName}`, "ok");
    } catch {
      if (!dialog.closed) setStatus("Couldn't download the PNG — try Copy Text or Share to X.", "error");
    }
  });

  copyImageBtn.addEventListener("click", async () => {
    if (dialog.closed) return;
    playSfx("click");
    const Ctor = getClipboardItem();
    if (!dialog.blob || !canCopyPngImage(navigator, Ctor)) return;
    try {
      const item = new Ctor({ "image/png": dialog.blob });
      await navigator.clipboard.write([item]);
      setStatus("Image copied to clipboard!", "ok");
    } catch {
      setStatus("Couldn't copy the image — use Download PNG instead.", "error");
    }
  });

  copyTextBtn.addEventListener("click", async () => {
    if (dialog.closed) return;
    playSfx("click");
    const copied = await copyTextToClipboard(caption);
    if (dialog.closed) return;
    setStatus(copied ? "Copied caption to clipboard!" : "Copy failed — select the caption above.", copied ? "ok" : "error");
  });

  updateButtons();
  focusFirstAction();

  const token = ++dialog.token;
  const reuseInlinePreview = !!options.preRenderedPromise;
  const renderPromise = reuseInlinePreview
    ? Promise.resolve(options.preRenderedPromise).catch(() => renderShareCard(dayData, results, url, { model }))
    : renderShareCard(dayData, results, url, { model });
  renderPromise.then(({ canvas, blob }) => {
    if (dialog.closed || shareDialogState !== dialog || token !== dialog.token) return;
    dialog.canvas = canvas;
    dialog.blob = blob;
    dialog.renderFailed = false;
    previewFrame.innerHTML = "";
    if (reuseInlinePreview && blob && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const objectUrl = URL.createObjectURL(blob);
      dialog.objectUrls.add(objectUrl);
      const img = document.createElement("img");
      img.className = "share-card-canvas";
      img.src = objectUrl;
      img.alt = `Rankrillion day ${model.dayNumber} share card`;
      previewFrame.append(img);
    } else {
      canvas.className = "share-card-canvas";
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Rankrillion day ${model.dayNumber} share card`);
      previewFrame.append(canvas);
    }
    previewFrame.classList.add("is-ready");
    updateButtons();
  }).catch(err => {
    if (dialog.closed || shareDialogState !== dialog || token !== dialog.token) return;
    dialog.renderFailed = true;
    console.error(err);
    if (loading) {
      loading.textContent = "Couldn't render the share card.";
      loading.classList.add("is-error");
    }
    setStatus("Couldn't render the share card — you can still copy the caption or share to X.", "error");
    updateButtons();
  });
}

function clearJourneyTimers() {
  for (const id of journeyTimers) clearTimeout(id);
  journeyTimers = [];
}

function cancelJourneyFrame() {
  if (journeyRaf) { cancelAnimationFrame(journeyRaf); journeyRaf = null; }
}

function journeyLater(fn, ms) {
  const id = setTimeout(() => {
    journeyTimers = journeyTimers.filter(t => t !== id);
    fn();
  }, ms);
  journeyTimers.push(id);
  return id;
}

function clearTimers() {
  if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
  if (countdownHandle) { clearInterval(countdownHandle); countdownHandle = null; }
  clearJourneyTimers();
}

function renderMasthead() {
  const score = scoreResults(state.results);
  const finished = state.results.filter(Boolean).length;
  return `
    <div class="dive-strip">
      <div class="dive-meter" aria-label="${finished} of 7 prompts answered">
        ${day.prompts.map((p, i) => {
          const r = state.results[i];
          let cls = "meter-slot";
          if (i === state.current && state.phase !== "done") cls += " current";
          if (r) cls += r.status === "scored" ? ` done tier-${r.tierIdx}` : " done missed";
          if (r && r.status === "scored") {
            const tier = TIERS[r.tierIdx] || TIERS[TIERS.length - 1];
            return `<span class="${cls}" title="${esc(tier.name)}">${tierArt(r.tierIdx, 26, 26)}</span>`;
          }
          if (r) return `<span class="${cls}" title="Round ${i + 1}">×</span>`;
          return `<span class="${cls}" title="Round ${i + 1}"><span class="meter-num">${i + 1}</span></span>`;
        }).join("")}
      </div>
      <div class="distance-pill" aria-label="Distance traveled ${fmtKmNum(score)} of ${fmtKmNum(MAX_SCORE)} km">
        <span class="dist-val">${fmtKmNum(score)}</span><span class="dist-max-full">/${fmtKmNum(MAX_SCORE)} km</span><span class="dist-max-short">/70k km</span>
      </div>
    </div>
    ${banner ? `<div class="banner">${esc(banner)}</div>` : ""}
  `;
}
function hasFrame(prompt) {
  return !!(prompt && prompt.frame && !prompt.frameless && !prompt.frame.frameless);
}

function termTipHtml(term, tip) {
  return `<span class="term-tip" tabindex="0" data-tooltip="${esc(tip)}">${esc(term)}</span>`;
}

// Wrap the first occurrence of the frame's size term (e.g. “large” or
// “mid-size or larger”) in a hoverable/focusable tooltip. Text is escaped
// before and after the injected span.
function emphasizeTitleHtml(html, prompt) {
  if (!prompt || prompt.domain !== "city") return html;
  let out = html;
  // When a city prompt mentions a country as the frame, colour the two words
  // differently so the answer type ("city") is unmistakable.
  if (/\bcountry\b/i.test(out)) out = out.replace(/\bcountry\b/i, '<span class="prompt-frame-word">$&</span>');
  if (/\bcity\b/i.test(out)) out = out.replace(/\bcity\b/i, '<span class="prompt-answer-word">$&</span>');
  return out;
}

function titleHtml(prompt) {
  const title = String(prompt && prompt.title || "");
  const term = prompt && prompt.frame && prompt.frame.term;
  const tip = prompt && prompt.frame && prompt.frame.tooltip;
  let html = esc(title);
  if (term && tip) {
    const at = title.toLowerCase().indexOf(String(term).toLowerCase());
    if (at >= 0) html = esc(title.slice(0, at)) + termTipHtml(title.slice(at, at + String(term).length), tip) + esc(title.slice(at + String(term).length));
  }
  return emphasizeTitleHtml(html, prompt);
}

function frameLabelHtml(frame) {
  if (frame && frame.tooltip) return termTipHtml(frame.label, frame.tooltip);
  return esc(frame ? frame.label : "");
}

function definitionHtml(prompt) {
  return `
    <div class="definition-grid single">
      <div class="def">
        <span class="def-label">Topic</span>
        <strong>${esc(prompt.metric.title)}</strong>
      </div>
    </div>
  `;
}

const compactRewardQuery = typeof matchMedia === "function" ? matchMedia("(max-width: 640px)") : null;

function sourceHtml(prompt) {
  const m = prompt.metric;
  const content = '<p><span class="source-tag">Metric</span> ' + esc(m.stat) + ' (' + esc(String(m.year)) + ') — <a href="' + esc(m.sourceUrl) + '" target="_blank" rel="noopener">' + esc(m.source) + ' ↗</a></p>' +
    (m.caveat ? '<details class="caveat"><summary>Data note</summary><p>' + esc(m.caveat) + '</p></details>' : "");
  if (compactRewardQuery && compactRewardQuery.matches) {
    return '<details class="source-box source-disclosure"><summary>Source</summary><div class="source-panel">' + content + '</div></details>';
  }
  return '<div class="source-box">' + content + '</div>';
}

if (compactRewardQuery) {
  compactRewardQuery.addEventListener("change", () => {
    const current = document.querySelector(".reveal-card .source-box");
    if (current && day && state) current.outerHTML = sourceHtml(day.prompts[state.current]);
  });
}
// Krillion-style start screen: an unstarted day waits here, and the 45s clock
// only starts once the player presses "Begin journey".
function renderIntro() {
  clearTimers();
  document.body.classList.remove("is-prompt-view", "is-results-view", "journey-active", "journey-landed");
  document.body.classList.add("is-intro-view");
  positionAmbientPanorama(0);
  app.innerHTML = `
    ${renderMasthead()}
    <section class="intro-card" aria-labelledby="introTitle">
      ${mascotImg(96, 96, "pix intro-mascot")}
      <h1 id="introTitle" class="intro-title">Ready to travel?</h1>
      <p class="intro-text">Seven prompts a day. Name any country or city that fits — the closer to #1, the further you travel.</p>
      <button type="button" class="btn btn-primary intro-begin" id="beginBtn">Begin journey →</button>
      <p class="micro intro-note">45 seconds per prompt · the clock starts when you begin</p>
    </section>
  `;
  const btn = $("#beginBtn");
  btn.addEventListener("click", beginJourney);
  setTimeout(() => { if (state.phase === "intro") btn.focus({ preventScroll: true }); }, 20);
}

function beginJourney() {
  if (!state || state.phase !== "intro") return;
  playSfx("click");
  state.phase = "prompt";
  state.current = 0;
  state.promptStartedAt = Date.now();
  state.promptBonusMs = 0;
  saveState();
  renderPrompt();
}

// Home page when today's dive is already complete: prompt for yesterday's
// puzzle, or unlock unlimited once yesterday has been played too.
function renderHomeNext() {
  clearTimers();
  document.body.classList.remove("is-prompt-view", "is-results-view", "journey-active");
  document.body.classList.add("is-intro-view");
  const score = scoreResults(state.results);
  positionAmbientPanorama(cumulativeKm(state.results));
  const next = nextDiveAction();
  if (!next) { renderResults(); return; }
  const unlock = next.kind === "unlock";
  app.innerHTML = `
    ${renderMasthead()}
    <section class="intro-card" aria-labelledby="introTitle">
      ${mascotImg(96, 96, "pix intro-mascot")}
      <p class="eyebrow">Today's dive complete</p>
      <h1 id="introTitle" class="intro-title">${unlock ? "Unlock unlimited" : "Yesterday's puzzle is waiting"}</h1>
      <p class="intro-text">${unlock
        ? "You've played today's and yesterday's dives. Unlock unlimited to keep going through every past puzzle."
        : `You traveled ${fmtKmNum(score)} / ${fmtKmNum(MAX_SCORE)} km today. Play yesterday's puzzle next.`}</p>
      ${unlock
        ? `<button type="button" class="btn btn-primary intro-begin" id="unlockBtn">Unlock unlimited →</button>`
        : `<a class="btn btn-primary intro-begin" id="yesterdayBtn" href="./?d=${esc(next.date)}">Play yesterday's puzzle →</a>`}
      <p class="micro intro-note"><a href="./?d=${esc(day.date)}">See today's result</a></p>
    </section>
  `;
  const unlockBtn = $("#unlockBtn");
  if (unlockBtn) unlockBtn.addEventListener("click", () => { playSfx("click"); openUnlockDialog(); });
  setTimeout(() => ($("#unlockBtn") || $("#yesterdayBtn"))?.focus({ preventScroll: true }), 20);
}

function renderPrompt() {
  document.body.classList.remove("is-intro-view");
  document.body.classList.add("is-prompt-view");
  document.body.classList.remove("is-results-view");
  positionAmbientPanorama(cumulativeKm(state.results, state.current));
  const prompt = day.prompts[state.current];
  const isCity = prompt.domain === "city";
  app.innerHTML = `
    ${renderMasthead()}
    <section class="prompt-card" aria-labelledby="promptTitle">
      <h1 id="promptTitle" class="prompt-title">${titleHtml(prompt)}</h1>
      <p class="prompt-question">${esc(prompt.question)}</p>
      ${definitionHtml(prompt)}
      ${frameMapHtml(worldMap, prompt)}
      <div class="timer-row">
        <img class="timer-icon pix" src="./assets/art/icon-timer.png" alt="Timer" width="32" height="32" decoding="async" draggable="false" />
        <div class="timer-track"><div class="timer-fill" id="timerFill"></div></div>
        <span class="timer-num" id="timerNum" role="timer" aria-label="Time remaining">45s</span>
      </div>
      <form id="guessForm" class="guess-form" autocomplete="off">
        <label for="guessInput" class="sr-only">Your ${isCity ? "city" : "country"}</label>
        <div class="input-wrap">
          <input id="guessInput" name="guess" type="text" maxlength="80"
            placeholder="Type ${isCity ? "a city" : "a country"}…" spellcheck="true" autocapitalize="words" />
          <div id="suggestions" class="suggestions" role="listbox" hidden></div>
        </div>
        <button type="submit" class="btn btn-primary" id="guessBtn">Lock it in</button>
      </form>
      <p class="micro help-line">Any eligible ${isCity ? "city" : "country"} scores · <strong>${fmtInt(prompt.eligible)}</strong> with data. Invalid answers are blocked, not scored — keep trying until time runs out.</p>
      <p class="form-error" id="formError" role="alert"></p>
    </section>
  `;
  const input = $("#guessInput");
  const form = $("#guessForm");
  const btn = $("#guessBtn");
  const sug = $("#suggestions");
  const err = $("#formError");
  const showError = (msg, kind = "") => {
    err.textContent = msg;
    err.classList.toggle("show", !!msg);
    err.classList.toggle("bonus", !!msg && kind === "bonus");
  };

  form.addEventListener("submit", e => {
    e.preventDefault();
    const value = input.value.trim();
    if (!value) { showError(`Type a ${isCity ? "city" : "country"} first.`); input.focus(); return; }
    const outcome = submitGuess(value);
    if (outcome && outcome.error === "ambiguous") {
      const names = (outcome.matches || []).slice(0, 3).map(m => m.name).join(" / ");
      showError(`Multiple matches${names ? " — " + names : ""}. Add a country or state.`);
      return;
    }
    if (outcome && outcome.error === "missing-country") {
      showError(outcome.message, "bonus");
      input.select();
      return;
    }
    if (outcome && outcome.error === "invalid") {
      showError(outcome.message || `Not an eligible ${isCity ? "city" : "country"} for this prompt. Try again — the clock is still running.`);
      input.select();
      return;
    }
  });

  input.addEventListener("input", () => {
    showError("");
    renderSuggestions(prompt, input.value, sug, input);
  });
  input.addEventListener("keydown", e => {
    if (e.key === "Escape") { sug.hidden = true; }
  });
  input.addEventListener("blur", () => setTimeout(() => { sug.hidden = true; }, 120));

  syncPromptViewportHeight();
  startTimer();
  // Don't pop the on-screen keyboard automatically on touch devices; it hides
  // part of the prompt. Desktop keeps autofocus for fast typing.
  const touchDevice = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  if (!touchDevice) setTimeout(() => input.focus(), 20);
}

function renderSuggestions(prompt, raw, container, input) {
  const q = normalizeText(raw);
  if (q.length < 2 || !places) { container.hidden = true; container.innerHTML = ""; return; }
  const hits = eligibleSuggestions(prompt, raw);
  if (!hits.length) { container.hidden = true; container.innerHTML = ""; return; }
  container.innerHTML = hits.map(h =>
    `<button type="button" class="suggestion" data-value="${esc(h.name)}"><span>${esc(h.emoji)}</span> ${esc(h.name)}</button>`
  ).join("");
  container.hidden = false;
  for (const b of container.querySelectorAll("button")) {
    b.addEventListener("mousedown", e => {
      e.preventDefault();
      input.value = b.dataset.value;
      container.hidden = true;
      input.focus();
    });
  }
}

function startTimer() {
  if (timerHandle) clearInterval(timerHandle);
  resetTick();
  const limit = PROMPT_LIMIT_MS + (Number(state.promptBonusMs) || 0);
  if (!state.promptStartedAt) { state.promptStartedAt = Date.now(); saveState(); }
  const deadline = state.promptStartedAt + limit;
  const fill = $("#timerFill");
  const num = $("#timerNum");
  let lastSec = null;
  const tick = () => {
    if (state.phase !== "prompt") { clearInterval(timerHandle); timerHandle = null; return; }
    const left = timeLeftMs(deadline);
    const sec = Math.max(0, Math.ceil(left / 1000));
    if (fill) {
      const pct = Math.max(0, Math.min(100, (left / limit) * 100));
      fill.style.width = pct + "%";
      fill.classList.toggle("low", left <= 7000);
    }
    if (num) {
      num.textContent = sec + "s";
      num.classList.toggle("low", sec >= 1 && sec <= 5);
    }
    if (sec >= 1 && sec <= 5 && sec !== lastSec) tickSfx(sec);
    lastSec = sec;
    if (left <= 0) {
      clearInterval(timerHandle); timerHandle = null;
      timeoutPrompt();
    }
  };
  tick();
  timerHandle = setInterval(tick, 100);
}

function submitGuess(rawValue) {
  if (state.phase !== "prompt") return { error: "ignored" };
  const prompt = day.prompts[state.current];
  const m = matchAnswer(prompt, rawValue, places);
  if (m.status === "ambiguous") { playSfx("error"); return { error: "ambiguous", matches: m.matches }; }
  if (m.status !== "ok") {
    const missingName = prompt.domain === "country" ? missingCountryName(rawValue) : null;
    if (missingName) {
      let awarded = 0;
      if (!(Number(state.promptBonusMs) > 0)) {
        state.promptBonusMs = MISSING_COUNTRY_BONUS_MS;
        awarded = MISSING_COUNTRY_BONUS_MS;
        saveState();
        startTimer();
      }
      playSfx("click");
      const message = `${missingName} isn’t in this prompt’s dataset (but should be).${awarded ? " +10 seconds added." : ""}`;
      return { error: "missing-country", message, bonusMs: awarded };
    }
    playSfx("error");
    const message = rejectionMessage(prompt, rawValue, places, baseTables);
    return { error: "invalid", message };
  }
  const a = m.answer;
  const tierIdx = a[6];
  state.results[state.current] = {
    status: "scored",
    guess: a[0],
    answerIndex: m.answerIndex,
    tierIdx,
    tier: TIERS[tierIdx].id,
    points: a[5],
    corrected: !!m.corrected,
  };
  state.phase = "reveal";
  state.promptStartedAt = null;
  state.promptBonusMs = 0;
  saveState();
  if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
  playSfx("submit");
  renderReveal(true);
  return { ok: true };
}

function timeoutPrompt() {
  if (state.phase !== "prompt") return;
  state.results[state.current] = { status: "timeout", guess: null, tierIdx: null, points: 0 };
  state.phase = "reveal";
  state.promptStartedAt = null;
  state.promptBonusMs = 0;
  saveState();
  playSfx("timeout");
  renderReveal(false);
}

function tierBadge(tierIdx, extraClass = "") {
  const tier = TIERS[tierIdx] || TIERS[TIERS.length - 1];
  return `<span class="tier-badge tier-${tierIdx} ${extraClass}">
    ${tierArt(tierIdx)}
    <span class="tier-name">${esc(tier.name)}</span>
    ${tier.subtitle ? `<span class="tier-sub">${esc(tier.subtitle)}</span>` : ""}
  </span>`;
}

function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function stageForTierIdx(tierIdx) {
  const n = Math.max(0, Math.min(5, Number.isInteger(tierIdx) ? tierIdx : 5));
  const stageIndex = 5 - n;
  return { ...JOURNEY_STAGES[stageIndex], stage: stageIndex + 1 };
}

function tierForStage(stage) {
  return TIER_BY_ID.get(stage.tierId) || TIERS.find(t => t.id === stage.tierId) || TIERS[TIERS.length - 1];
}

function ensureJourneyBackdrop() {
  let el = document.getElementById("journeyBackdrop");
  if (el) return el;
  const stops = JOURNEY_STAGES.map((stage, i) =>
    `<span class="journey-stop" data-stage="${i + 1}" data-transport="${stage.transport}">
      <img class="pix" src="${stage.img}" alt="" width="20" height="20" decoding="async" draggable="false" />
    </span>`
  ).join("");
  el = document.createElement("div");
  el.id = "journeyBackdrop";
  el.className = "journey-backdrop";
  el.setAttribute("aria-hidden", "true");
  el.dataset.leg = "1";
  el.dataset.transport = "walk";
  el.dataset.dest = "npc";
  el.dataset.km = "0";
  el.innerHTML = `
    <div class="journey-pano">
      <img class="journey-pano-img pix" src="${PANORAMA_SRC}" alt="" decoding="async" draggable="false" />
    </div>
    <div class="journey-scrim"></div>
    <div class="journey-traveler-wrap">
      <span class="journey-trail" aria-hidden="true"></span>
      <div class="journey-traveler-rot">
        <img class="journey-traveler pix" src="${JOURNEY_ART.walk}" alt="" decoding="async" draggable="false" />
      </div>
    </div>
    <div class="journey-hud">
      <div class="journey-rail">${stops}</div>
      <div class="journey-odo">
        <span class="journey-odo-label">Distance traveled</span>
        <span class="journey-odo-value">0 km</span>
        <span class="journey-odo-delta" hidden></span>
      </div>
      <div class="journey-meta">
        <span class="journey-mode">Walking</span>
        <span class="journey-sep">·</span>
        <span class="journey-dest-name">Airport Parking Lot</span>
      </div>
      <div class="journey-hint">Tap / Space to skip</div>
    </div>
  `;
  document.body.append(el);
  return el;
}

function preloadJourneyArt() {
  // Warm the tier portraits so the reveal never shows a cancelled first load.
  for (const tier of TIERS) {
    if (!tier.icon) continue;
    try { const img = new Image(); img.src = tier.icon; } catch { /* ignore */ }
  }
  if (typeof Image === "undefined") return;
  const srcs = new Set([PANORAMA_SRC]);
  for (const stage of JOURNEY_STAGES) {
    if (stage.img) srcs.add(stage.img);
  }
  for (const src of srcs) {
    try {
      const img = new Image();
      img.src = src;
      if (src === PANORAMA_SRC && typeof img.decode === "function") img.decode().catch(() => {});
    } catch { /* ignore */ }
  }
}

function applyDestZone(el, destZone) {
  if (!destZone) return;
  const tier = tierForStage(destZone);
  el.dataset.dest = destZone.tierId || tier.id;
  const destEl = el.querySelector(".journey-dest-name");
  if (destEl) destEl.textContent = destZone.destName || tier.destName || tier.name;
}

function applyStage(stage, { pop = true, destZone = null } = {}) {
  const el = ensureJourneyBackdrop();
  const s = JOURNEY_STAGES[Math.max(0, Math.min(JOURNEY_STAGES.length - 1, stage - 1))];
  el.dataset.leg = String(s.stage);
  el.dataset.transport = s.transport;
  const modeEl = el.querySelector(".journey-mode");
  if (modeEl) modeEl.textContent = s.mode;
  applyDestZone(el, destZone || s);
  el.querySelectorAll(".journey-stop").forEach((stop, i) => {
    const n = i + 1;
    stop.classList.toggle("passed", n < s.stage);
    stop.classList.toggle("current", n === s.stage);
  });
  const traveler = el.querySelector(".journey-traveler");
  if (traveler && s.img && traveler.getAttribute("src") !== s.img) {
    traveler.src = s.img;
    if (pop) {
      traveler.classList.remove("pop");
      void traveler.offsetWidth;
      traveler.classList.add("pop");
    }
  }
  return el;
}

function panoramaGeometry() {
  const vw = window.innerWidth || document.documentElement.clientWidth || 800;
  const vh = window.innerHeight || document.documentElement.clientHeight || 600;
  const sw = Math.max(vw, vh * PANORAMA_ASPECT);
  return { vw, vh, sw, maxX: Math.max(0, sw - vw) };
}

function applyPanorama(el, frac) {
  const { maxX } = panoramaGeometry();
  const clamped = Math.max(0, Math.min(1, Number(frac) || 0));
  const x = clamped * maxX;
  el.style.setProperty("--pano-x", `${(-x).toFixed(2)}px`);
}

function applyOdometer(el, km, deltaKm = 0) {
  const val = el.querySelector(".journey-odo-value");
  if (val) val.textContent = `${Math.round(km).toLocaleString("en-US")} km`;
  const deltaEl = el.querySelector(".journey-odo-delta");
  if (deltaEl) {
    if (deltaKm > 0) {
      deltaEl.textContent = `+${Math.round(deltaKm).toLocaleString("en-US")} km`;
      deltaEl.hidden = false;
    } else {
      deltaEl.textContent = "";
      deltaEl.hidden = true;
    }
  }
}

function applyTraveler(el, t, T) {
  const wrap = el.querySelector(".journey-traveler-wrap");
  if (!wrap) return;
  const rot = el.querySelector(".journey-traveler-rot");
  const profile = TRAVELER_PROFILES[el.dataset.transport] || TRAVELER_PROFILES.walk;
  const { vw, vh } = panoramaGeometry();
  const e = easeTravel(Math.min(1, T > 0 ? t / T : 1));
  // Start fully on screen and drift steadily right; never off-screen.
  const xFrac = 0.24 + 0.20 * e;
  const bob = profile.bob * Math.sin(2 * Math.PI * profile.freq * (t / 1000));
  const yFrac = profile.top + bob;
  wrap.style.transform = `translate3d(${(xFrac * vw).toFixed(1)}px, ${(yFrac * vh).toFixed(1)}px, 0)`;
  wrap.style.opacity = t < 260 ? String(Math.min(1, t / 260)) : "1";
  if (rot) rot.style.transform = `translate(-50%, -50%) rotate(${profile.rot}deg)`;
}

function setTravelerLanded(el) {
  const wrap = el.querySelector(".journey-traveler-wrap");
  if (!wrap) return;
  const rot = el.querySelector(".journey-traveler-rot");
  const profile = TRAVELER_PROFILES[el.dataset.transport] || TRAVELER_PROFILES.walk;
  const { vw, vh } = panoramaGeometry();
  wrap.style.transform = `translate3d(${(0.44 * vw).toFixed(1)}px, ${(profile.top * vh).toFixed(1)}px, 0)`;
  wrap.style.opacity = "1";
  if (rot) rot.style.transform = `translate(-50%, -50%) rotate(${profile.rot}deg)`;
}

function setTravelerReset(el) {
  const wrap = el.querySelector(".journey-traveler-wrap");
  if (wrap) { wrap.style.opacity = "0"; wrap.style.transform = "translate3d(0, 0, 0)"; }
}

function stopJourneySounds() {
  for (const name of JOURNEY_SOUNDS) stopSfx(name);
}

function onJourneySkipClick(event) {
  if (!activeJourney) return;
  event.preventDefault();
  event.stopPropagation();
  if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
  skipJourney();
}

function suppressJourneyKeyUp() {
  const handler = event => {
    if (event.key === " " || event.key === "Spacebar" || event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
    }
    window.removeEventListener("keyup", handler, true);
  };
  window.addEventListener("keyup", handler, true);
}

function onJourneySkipKey(event) {
  if (!activeJourney) return;
  if (event.key === " " || event.key === "Spacebar" || event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
    suppressJourneyKeyUp();
    skipJourney();
  }
}

function attachJourneySkip() {
  window.addEventListener("click", onJourneySkipClick, true);
  window.addEventListener("keydown", onJourneySkipKey, true);
}

function detachJourneySkip() {
  window.removeEventListener("click", onJourneySkipClick, true);
  window.removeEventListener("keydown", onJourneySkipKey, true);
}

function startJourney(fromKm, toKm, tierIdx) {
  clearJourneyTimers();
  cancelJourneyFrame();
  detachJourneySkip();
  stopJourneySounds();
  const deltaKm = Math.max(0, toKm - fromKm);
  const startZone = zoneForCumulativeKm(fromKm);
  const endZone = zoneForCumulativeKm(toKm);
  const durationMs = journeyDurationMs(deltaKm);
  const timeline = roundVehicleTimeline(tierIdx, durationMs);
  const firstLeg = timeline[0];
  const finalLeg = timeline[timeline.length - 1];
  const token = ++journeyToken;
  activeJourney = {
    token, fromKm, toKm, deltaKm, tierIdx, startZone, endZone,
    timeline,
    currentVehicleStage: firstLeg.stage,
    finalVehicleStage: finalLeg.stage,
    currentDestStage: startZone.stage,
    durationMs,
    running: true,
    startTime: performance.now(),
  };
  const el = ensureJourneyBackdrop();
  el.classList.remove("is-landed");
  el.classList.add("is-visible");
  document.body.classList.add("journey-active");
  document.body.classList.remove("journey-landed");
  applyStage(firstLeg.stage, { pop: false, destZone: startZone });
  applyPanorama(el, panoramaFractionForKm(fromKm));
  applyOdometer(el, fromKm, deltaKm);
  el.dataset.km = String(Math.round(fromKm));
  setTravelerReset(el);
  playSfx(firstLeg.sfx);
  attachJourneySkip();
  journeyRaf = requestAnimationFrame(tickJourney);
}

function tickJourney(now) {
  const j = activeJourney;
  if (!j || !j.running || j.token !== journeyToken) return;
  const el = ensureJourneyBackdrop();
  // rAF timestamps can precede the performance.now() captured at start; clamp to 0.
  const t = Math.max(0, now - j.startTime);
  const T = j.durationMs;

  const gp = easeTravel(Math.min(1, T > 0 ? t / T : 1));
  const kmNow = j.fromKm + (j.toKm - j.fromKm) * gp;
  const zoneNow = zoneForCumulativeKm(kmNow);
  const legNow = vehicleAtTime(j.timeline, t);
  if (legNow.stage !== j.currentVehicleStage) {
    j.currentVehicleStage = legNow.stage;
    j.currentDestStage = zoneNow.stage;
    applyStage(legNow.stage, { pop: true, destZone: zoneNow });
    playSfx(legNow.sfx);
  } else if (zoneNow.stage !== j.currentDestStage) {
    j.currentDestStage = zoneNow.stage;
    applyDestZone(el, zoneNow);
  }

  if (t >= T) {
    arriveJourney(j.token);
    return;
  }

  applyPanorama(el, panoramaFractionForKm(kmNow));
  applyTraveler(el, t, T);
  applyOdometer(el, kmNow, j.deltaKm);
  el.dataset.km = String(Math.round(kmNow));

  journeyRaf = requestAnimationFrame(tickJourney);
}

function arriveJourney(token) {
  if (!activeJourney || activeJourney.token !== token) return;
  const { endZone, finalVehicleStage, toKm, deltaKm, tierIdx } = activeJourney;
  activeJourney.running = false;
  cancelJourneyFrame();
  const el = ensureJourneyBackdrop();
  applyStage(finalVehicleStage, { pop: false, destZone: endZone });
  applyPanorama(el, panoramaFractionForKm(toKm));
  applyOdometer(el, toKm, deltaKm);
  el.dataset.km = String(Math.round(toKm));
  setTravelerLanded(el);
  el.classList.add("is-landed");
  playSfx("journey-land");
  const tier = TIERS[tierIdx] || TIERS[TIERS.length - 1];
  journeyLater(() => {
    if (!activeJourney || activeJourney.token !== token) return;
    playTier(tier.id);
  }, FANFARE_DELAY_MS);
  journeyLater(() => {
    if (!activeJourney || activeJourney.token !== token) return;
    landJourney(token, false);
  }, LANDING_BEAT_MS);
}

function landJourney(token, skipped) {
  if (!activeJourney || activeJourney.token !== token) return;
  activeJourney = null;
  cancelJourneyFrame();
  clearJourneyTimers();
  detachJourneySkip();
  const el = ensureJourneyBackdrop();
  el.classList.add("is-visible", "is-landed");
  document.body.classList.remove("journey-active");
  document.body.classList.add("journey-landed");
  const card = $(".reveal-card");
  if (card) card.classList.remove("journey-wait");
  const next = $("#nextBtn");
  if (next) {
    try { next.focus({ preventScroll: true }); } catch { next.focus(); }
  }
}

function skipJourney() {
  if (!activeJourney) return;
  const { token, endZone, finalVehicleStage, toKm, deltaKm, tierIdx } = activeJourney;
  cancelJourneyFrame();
  clearJourneyTimers();
  stopJourneySounds();
  const el = ensureJourneyBackdrop();
  el.classList.add("is-visible", "is-landed");
  applyStage(finalVehicleStage, { pop: false, destZone: endZone });
  applyPanorama(el, panoramaFractionForKm(toKm));
  applyOdometer(el, toKm, deltaKm);
  el.dataset.km = String(Math.round(toKm));
  setTravelerLanded(el);
  const tier = TIERS[tierIdx] || TIERS[TIERS.length - 1];
  playTier(tier.id);
  landJourney(token, true);
}

function showLandedReveal(totalKm, deltaKm, tierIdx, { playFanfare = false } = {}) {
  clearJourneyTimers();
  cancelJourneyFrame();
  detachJourneySkip();
  activeJourney = null;
  stopJourneySounds();
  const zone = zoneForCumulativeKm(totalKm);
  const timeline = roundVehicleTimeline(tierIdx);
  const finalLeg = timeline[timeline.length - 1];
  const el = ensureJourneyBackdrop();
  el.classList.add("is-visible", "is-landed");
  applyStage(finalLeg.stage, { pop: false, destZone: zone });
  applyPanorama(el, panoramaFractionForKm(totalKm));
  applyOdometer(el, totalKm, deltaKm);
  el.dataset.km = String(Math.round(totalKm));
  setTravelerLanded(el);
  document.body.classList.remove("journey-active");
  document.body.classList.add("journey-landed");
  const tier = TIERS[tierIdx] || TIERS[TIERS.length - 1];
  if (playFanfare) playTier(tier.id);
}

function positionAmbientPanorama(totalKm) {
  journeyToken += 1;
  clearJourneyTimers();
  cancelJourneyFrame();
  detachJourneySkip();
  stopJourneySounds();
  activeJourney = null;
  const zone = zoneForCumulativeKm(totalKm);
  const el = ensureJourneyBackdrop();
  el.classList.add("is-visible", "is-landed");
  document.body.classList.remove("journey-active");
  document.body.classList.add("journey-landed");
  applyStage(zone.stage, { pop: false });
  applyPanorama(el, panoramaFractionForKm(totalKm));
  applyOdometer(el, totalKm, 0);
  el.dataset.km = String(Math.round(totalKm));
  setTravelerReset(el);
}

function resetJourneyBackdrop() {
  journeyToken += 1;
  clearJourneyTimers();
  cancelJourneyFrame();
  detachJourneySkip();
  stopJourneySounds();
  activeJourney = null;
  document.body.classList.remove("journey-active", "journey-landed");
  const el = document.getElementById("journeyBackdrop");
  if (!el) return;
  el.classList.remove("is-visible", "is-landed");
  applyStage(1, { pop: false });
  applyPanorama(el, 0);
  applyOdometer(el, 0, 0);
  el.dataset.km = "0";
  setTravelerReset(el);
}

function revealRankSub(prompt, a) {
  if (prompt.variant === "most-average") {
    return `<span class="rank-sub" title="Closest to the middle: #${a[4]} of ${prompt.eligible}">#${a[4]} of ${prompt.eligible} · closest to middle</span>`;
  }
  return `<span class="rank-sub">#${a[4]}</span>`;
}

function sampleAnswerRow(item, prompt) {
  const a = item.answer;
  const tierIdx = a[6];
  const tier = TIERS[tierIdx];
  return `<li class="rank-row">
    <span class="rank-flag">${esc(a[2])}</span>
    <span class="rank-name">${esc(a[0])}${revealRankSub(prompt, a)}</span>
    <span class="rank-value">${esc(formatUnit(a[3], prompt))}</span>
    <span class="rank-tier tier-${tierIdx}" title="${esc(tier.name)}">${tier.glyph} <span class="rank-pts">+${formatDistance(a[5], { compact: isNarrow() })}</span></span>
  </li>`;
}

function renderReveal(fresh = false) {
  document.body.classList.remove("is-prompt-view", "is-results-view", "is-intro-view");
  const idx = state.current;
  const prompt = day.prompts[idx];
  const result = state.results[idx];
  const tier = result.status === "scored" ? TIERS[result.tierIdx] : null;
  const isScored = result.status === "scored";
  const animateJourney = isScored && fresh && !prefersReducedMotion();
  const sampleView = sampleAnswerView(prompt, result);
  const samples = sampleView.samples;
  const userRow = sampleView.userOutside && prompt.answers[result.answerIndex]
    ? `<li class="rank-row is-user user-outside">
        <span class="rank-flag">${esc(prompt.answers[result.answerIndex][2])}</span>
        <span class="rank-name">${esc(prompt.answers[result.answerIndex][0])}${revealRankSub(prompt, prompt.answers[result.answerIndex])} <span class="you-tag">you</span></span>
        <span class="rank-value">${esc(formatUnit(prompt.answers[result.answerIndex][3], prompt))}</span>
        <span class="rank-tier tier-${result.tierIdx}">${TIERS[result.tierIdx].glyph} <span class="rank-pts">+${formatDistance(result.points, { compact: isNarrow() })}</span></span>
      </li>`
    : "";

  let verdictTitle = "";
  let verdictMeta = "";
  let verdictClass = "";
  if (result.status === "scored") {
    const a = prompt.answers[result.answerIndex];
    verdictClass = "good";
    verdictTitle = "Valid answer";
    verdictMeta = `<strong>${esc(a[0])}</strong> — ${esc(formatUnit(a[3], prompt))} · rank <strong>#${a[4]}</strong> of ${fmtInt(prompt.eligible)}${result.corrected ? ` <span class="matched-note">Matched “${esc(a[0])}”</span>` : ""}`;
  } else if (result.status === "timeout") {
    verdictClass = "bad";
    verdictTitle = "Time's up";
    verdictMeta = "The clock hit zero. No answer recorded.";
  } else {
    verdictClass = "bad";
    verdictTitle = "Not in the eligible list";
    verdictMeta = result.guess ? `<strong>${esc(result.guess)}</strong> doesn’t qualify for this prompt.` : "No answer recorded.";
  }

  if (animateJourney) {
    document.body.classList.add("journey-active");
    document.body.classList.remove("journey-landed");
  }

  app.innerHTML = `
    ${renderMasthead()}
    <section class="reveal-card ${verdictClass}${animateJourney ? " journey-wait" : ""}" aria-live="polite">
      <h1 class="prompt-title small">${titleHtml(prompt)}</h1>
      <div class="verdict">
        ${result.status === "scored"
          ? `${tierBadge(result.tierIdx, "big")}<span class="verdict-points">+${formatDistance(result.points)}</span>`
          : `<span class="zero-points">+0 km</span>`}
        <div class="verdict-text">
          <strong class="verdict-title">${esc(verdictTitle)}</strong>
          <p>${verdictMeta}</p>
        </div>
      </div>
      <div class="top-list">
        <div class="list-head"><span>${prompt.variant === "most-average" ? "Closest to the middle" : `Sample answer${samples.length === 1 ? "" : "s"}`}</span><span>Value</span></div>
        <ol class="rank-list">
          ${samples.map(item => sampleAnswerRow(item, prompt)).join("")}
          ${userRow}
        </ol>
      </div>
      ${sourceHtml(prompt)}
      <div class="reveal-actions">
        <button type="button" class="btn btn-primary btn-next" id="nextBtn">${idx === 6 ? "See results" : "Next prompt"} →</button>
      </div>
    </section>
  `;
  const prevKm = cumulativeKm(state.results, idx);
  const deltaKm = isScored ? distanceKm(result.points) : 0;
  const newKm = prevKm + deltaKm;
  if (isScored) {
    if (animateJourney) {
      startJourney(prevKm, newKm, result.tierIdx);
    } else {
      showLandedReveal(newKm, deltaKm, result.tierIdx, { playFanfare: fresh && prefersReducedMotion() });
    }
  } else {
    positionAmbientPanorama(prevKm);
  }
  const next = $("#nextBtn");
  if (!animateJourney) {
    if (compactRewardQuery && compactRewardQuery.matches) next.focus({ preventScroll: true });
    else next.focus();
  }
  next.addEventListener("click", () => {
    playSfx("click");
    stopJourneySounds();
    if (state.current >= 6) {
      state.phase = "done";
      state.completedAt = Date.now();
      saveState();
      playSfx("complete");
      renderResults();
    } else {
      state.current += 1;
      state.phase = "prompt";
      state.promptStartedAt = Date.now();
      state.promptBonusMs = 0;
      saveState();
      renderPrompt();
    }
  });
}

function renderResults() {
  const renderToken = ++resultsRenderToken;
  clearTimers();
  document.body.classList.remove("is-prompt-view", "is-intro-view");
  document.body.classList.add("is-results-view");
  positionAmbientPanorama(cumulativeKm(state.results));
  const score = scoreResults(state.results);
  const perfect = score >= MAX_SCORE;
  const zone = zoneForCumulativeKm(distanceKm(score));
  const destTier = TIER_BY_ID.get(zone.tierId) || TIERS[TIERS.length - 1];
  const destImg = (destTier && destTier.destImg) || "./assets/art/dest-npc.png";
  const destName = zone.destName || (destTier && destTier.destName) || "Destination";
  const next = nextDiveAction();
  const nextHtml = !next ? "" : next.kind === "yesterday"
    ? `<a class="btn btn-primary btn-next" id="nextDiveBtn" href="./?d=${esc(next.date)}">Play yesterday's puzzle →</a>`
    : `<button type="button" class="btn btn-primary btn-next" id="unlockBtn">Unlock unlimited →</button>`;
  const rows = day.prompts.map((prompt, i) => {
    const r = state.results[i];
    const tier = r && r.status === "scored" ? TIERS[r.tierIdx] : null;
    const top = prompt.answers[0];
    const user = r && r.status === "scored"
      ? `${esc(r.guess)} · ${esc(formatUnit(prompt.answers[r.answerIndex][3], prompt))} · #${prompt.answers[r.answerIndex][4]}`
      : r && r.status === "timeout" ? "Timed out" : r && r.status === "missed" ? `Missed: ${esc(r.guess || "")}` : "—";
    return `<li class="result-row">
      <span class="result-no">${i + 1}</span>
      <span class="result-main">
        <span class="result-title">${domainIcon(prompt.domain)} ${esc(prompt.topic || prompt.title)}</span>
        <span class="result-user">${user || "—"}</span>
      </span>
      <span class="result-tier ${tier ? "tier-" + r.tierIdx : "missed"}">
        ${tier ? tierArt(r.tierIdx, 32, 32) : `<span class="result-glyph">${MISS_GLYPH}</span>`}
        <span class="result-pts">${r && r.status === "scored" ? "+" + formatDistance(r.points, { compact: isNarrow() }) : "0 km"}</span>
      </span>
      <span class="result-top">#1 ${esc(top[2])} ${esc(top[0])} <small>${esc(formatUnit(top[3], prompt))}</small></span>
    </li>`;
  }).join("");

  const inlineModel = buildShareCardModel(day, state.results, shareUrl);
  const inlineDistribution = inlineModel.distribution;
  const inlineAria = inlineDistribution
    ? `Rankrillion day ${inlineModel.dayNumber} share card. ${inlineDistribution.ariaLabel} ${inlineDistribution.topLabel}.`
    : `Rankrillion day ${inlineModel.dayNumber} share card for ${fmtKmNum(score)} km.`;

  app.innerHTML = `
    ${renderMasthead()}
    <section class="results-card">
      <div class="results-hero ${perfect ? "perfect" : ""}">
        <figure class="dest-postcard">
          <div class="dest-frame">
            <img class="dest-img pix" src="${esc(destImg)}" width="240" height="135"
              alt="${esc(`Pixel-art ${destName}, your final Rankrillion destination`)}"
              decoding="async" draggable="false" />
          </div>
          <figcaption class="dest-badge">
            ${pixelCompassSvg(16, "pixel-icon dest-compass")}
            <span class="dest-badge-label">Final stop</span>
            <span class="dest-badge-name">${esc(destName)}</span>
          </figcaption>
        </figure>
        <div class="results-summary">
          ${mascotImg(80, 80, "pix results-mascot")}
          <span class="results-eyebrow">${isToday ? "Daily dive complete" : "Archive dive complete"}</span>
          <div class="results-score-label">Distance traveled</div>
          <div class="results-score"><span>${fmtKmNum(score)}</span><small>/ ${fmtKmNum(MAX_SCORE)} km</small></div>
          ${perfect
            ? `<div class="perfect-badge">${pixelTrophySvg(18, "pixel-icon perfect-trophy")}<img class="perfect-rankrillion pix" src="./assets/art/tier-rankrillion.png" width="32" height="32" alt="" decoding="async" draggable="false" /><span>One in a Rankrillion</span></div><p class="results-sub">Seven for seven. An actually perfect dive.</p>`
            : `<p class="results-sub">${esc(scoreLine(score))}</p>`}
        </div>
      </div>
      <div class="share-cta">
        <div class="share-inline-card" id="shareInlineCard" role="img" aria-label="${esc(inlineAria)}" aria-busy="true">
          <div class="share-inline-loading" id="shareInlineLoading" aria-hidden="true">Crafting your card…</div>
        </div>
        <button type="button" class="btn btn-primary share-result-btn" id="shareResultBtn">Share result</button>
        <p class="share-cta-help">1080×1350 card + spoiler-free caption</p>
        <span id="resultsShareStatus" class="copy-status" role="status" aria-live="polite"></span>
      </div>
      <p class="share-report-line">
        <button type="button" class="text-link-btn" data-report-issue>Something wrong? Report an issue</button>
      </p>
      <div class="pixel-divider" aria-hidden="true">${pixelDividerSvg()}</div>
      <h2 class="section-title">The seven prompts</h2>
      <ol class="results-list">${rows}</ol>
      <div class="results-actions">
        ${nextHtml}
        ${!isToday ? `<a class="btn btn-ghost" href="./">Today's dive</a>` : ""}
        <a class="btn btn-ghost" href="./how-to-play.html">How to play</a>
      </div>
      <p class="next-countdown" id="nextCountdown"></p>
    </section>
  `;

  const shareResultBtn = $("#shareResultBtn");
  const unlockBtn = $("#unlockBtn");
  let inlineRenderPromise = null;
  const inlineContainer = $("#shareInlineCard");
  const inlineLoading = $("#shareInlineLoading");
  if (inlineContainer) {
    inlineRenderPromise = renderShareCard(day, state.results, shareUrl, { model: inlineModel });
    inlineRenderPromise.then(({ canvas }) => {
      if (renderToken !== resultsRenderToken || !inlineContainer.isConnected
        || document.getElementById("shareInlineCard") !== inlineContainer) return;
      canvas.className = "share-inline-canvas";
      canvas.setAttribute("aria-hidden", "true");
      inlineContainer.replaceChildren(canvas);
      inlineContainer.setAttribute("aria-busy", "false");
    }).catch(err => {
      if (renderToken !== resultsRenderToken || !inlineContainer.isConnected
        || document.getElementById("shareInlineCard") !== inlineContainer) return;
      console.error(err);
      inlineContainer.setAttribute("aria-busy", "false");
      inlineContainer.removeAttribute("role");
      inlineContainer.setAttribute("aria-label", "Share card preview unavailable.");
      if (inlineLoading) {
        inlineLoading.textContent = "Couldn't render your card — tap Share result to try again.";
        inlineLoading.classList.add("is-error");
        inlineLoading.setAttribute("aria-hidden", "false");
      }
    });
  }
  if (unlockBtn) unlockBtn.addEventListener("click", () => { playSfx("click"); openUnlockDialog(); });
  if (shareResultBtn) {
    shareResultBtn.addEventListener("click", () => {
      playSfx("click");
      openShareDialog(day, state.results, shareUrl, {
        model: inlineModel,
        preRenderedPromise: inlineRenderPromise,
      });
    });
  }

  const countdown = $("#nextCountdown");
  const updateCountdown = () => {
    if (!countdown) return;
    const ms = msUntilNextUtcMidnight();
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    countdown.textContent = `Next puzzle in ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")} UTC`;
  };
  updateCountdown();
  countdownHandle = setInterval(updateCountdown, 1000);
}

function scoreLine(score) {
  if (score >= 600) return "Deep in the trench. The atlas knows your name.";
  if (score >= 450) return "A serious dive. A few Deep Cuts in there.";
  if (score >= 300) return "Solid navigation. The bottom is still down there.";
  if (score >= 150) return "You found the map. The deep cuts are waiting.";
  return "A surface-level dip. Tomorrow goes deeper.";
}

function renderLoadError(err) {
  app.innerHTML = `
    <section class="prompt-card error-card">
      <h1 class="prompt-title">Couldn’t load the dive</h1>
      <p>${esc(err && err.message ? err.message : String(err))}</p>
      <p class="error-actions">
        <a class="btn btn-primary" href="./">Try again</a>
        <button type="button" class="btn btn-ghost" data-report-issue>Report an issue</button>
      </p>
    </section>
  `;
}

function armAudio() {
  const once = () => preloadSfx();
  try {
    window.addEventListener("pointerdown", once, { once: true, passive: true });
    window.addEventListener("keydown", once, { once: true, passive: true });
  } catch { /* ignore */ }
}

async function boot() {
  bootError = "";
  mountReportIssue({ getContext: reportContext, appVersion: APP_VERSION });
  ensureJourneyBackdrop();
  preloadJourneyArt();
  mountSoundToggle(".header-actions");
  armAudio();
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncPromptViewportHeight);
    window.visualViewport.addEventListener("scroll", syncPromptViewportHeight);
  }
  window.addEventListener("resize", syncPromptViewportHeight);
  try {
    shareUrl = location.protocol === "file:"
      ? "https://rankrillion.com/"
      : location.origin + location.pathname.replace(/index\.html$/, "");
    const [sched, pl, bt, wm] = await Promise.all([
      getJson("./data/schedule.json"),
      getJson("./data/places.json").catch(() => null),
      getJson("./data/base-tables.json").catch(() => null),
      getJson("./data/world-map.json").catch(() => null),
    ]);
    worldMap = wm;
    schedule = sched; places = pl; baseTables = bt;
    if (!schedule || !Array.isArray(schedule.days) || !schedule.days.length) throw new Error("Schedule is empty");
    const params = new URLSearchParams(location.search);
    const wanted = params.get("d");
    const today = utcDateString();
    const byDate = new Map(schedule.days.map(d => [d.date, d]));
    let entry = wanted ? byDate.get(wanted) : byDate.get(today);
    if (wanted && !entry) {
      banner = `No puzzle for ${wanted}; showing the nearest available day.`;
    }
    if (!entry) {
      if (today < schedule.days[0].date) {
        entry = schedule.days[0];
        banner = "Preview: Day 1 isn’t live yet.";
      } else {
        const past = schedule.days.filter(d => d.date <= today);
        entry = past.length ? past[past.length - 1] : schedule.days[0];
        if (entry.date !== today) banner = `No puzzle scheduled for ${today}; replaying the latest available day.`;
      }
    }
    isToday = entry.date === today;
    const dayJson = await getJson(`./data/days/${entry.date}.json`);
    day = { ...dayJson, day: entry.day, date: entry.date };
    state = loadState(entry.date);
    if (remapCosmeticResults(day, state.results)) saveState();
    state.day = entry.day;
    // If the saved state is mid-prompt and the clock ran out while away, mark it timed out.
    if (state.phase === "prompt") {
      const started = Number(state.promptStartedAt) || Date.now();
      state.promptStartedAt = started;
      const limitMs = PROMPT_LIMIT_MS + (Number(state.promptBonusMs) || 0);
      if (Date.now() - started >= limitMs) {
        state.results[state.current] = { status: "timeout", guess: null, tierIdx: null, points: 0 };
        state.phase = "reveal";
        state.promptStartedAt = null;
        saveState();
      }
    }
    if (state.phase === "done") {
      if (isToday && !wanted && nextDiveAction()) renderHomeNext();
      else renderResults();
    }
    else if (state.phase === "reveal") renderReveal();
    else if (state.phase === "intro" && !state.results.some(Boolean)) renderIntro();
    else renderPrompt();

    // Enter on the start screen begins the journey (the focused button handles
    // its own Enter/Space activation, so skip it there to avoid a double start).
    window.addEventListener("keydown", e => {
      if (!state || state.phase !== "intro" || e.key !== "Enter" || e.repeat) return;
      if (e.target && e.target.closest && e.target.closest("button, a, input, textarea, select")) return;
      e.preventDefault();
      beginJourney();
    });
  } catch (err) {
    console.error(err);
    bootError = err && err.message ? err.message : String(err);
    renderLoadError(err);
  }
}

boot();

let panoramaResizeBound = false;
if (!panoramaResizeBound && typeof window !== "undefined") {
  panoramaResizeBound = true;
  window.addEventListener("resize", () => {
    const el = document.getElementById("journeyBackdrop");
    if (!el || activeJourney) return;
    applyPanorama(el, panoramaFractionForKm(Number(el.dataset.km) || 0));
  });
}
