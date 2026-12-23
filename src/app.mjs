import {
  TIERS, TIER_BY_ID, MISS_GLYPH, PROMPT_LIMIT_MS, MAX_SCORE,
  normalizeText, baseCityName, matchAnswer, scoreResults, tierOfResult,
  formatShare, utcDateString, msUntilNextUtcMidnight, timeLeftMs, formatValue, formatUnit,
} from "./game-core.mjs";
import {
  play as playSfx, stop as stopSfx, tick as tickSfx, resetTick, playTier,
  preload as preloadSfx, mountSoundToggle,
} from "./sfx.mjs";

const LS_PREFIX = "rankrillion:v6:";
const $ = sel => document.querySelector(sel);
const app = $("#app");

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

const fmtInt = n => Number(n).toLocaleString("en-US");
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
const JOURNEY_STAGES = [
  { tierId: "npc", transport: "walk", mode: "Walking", img: JOURNEY_ART.walk },
  { tierId: "tourist", transport: "bike", mode: "Cycling", img: JOURNEY_ART.bike },
  { tierId: "immigrant", transport: "train", mode: "Train", img: JOURNEY_ART.train },
  { tierId: "ishowspeed", transport: "plane", mode: "Plane", img: JOURNEY_ART.plane },
  { tierId: "deepcut", transport: "heli", mode: "Helicopter", img: JOURNEY_ART.heli },
  { tierId: "rankrillion", transport: "rocket", mode: "Rocket", img: JOURNEY_ART.rocket },
];
const JOURNEY_PATHS = {
  walk: "M -4 73 C 24 70, 70 76, 100 73",
  bike: "M -4 74 C 26 71, 68 77, 100 73",
  train: "M -4 76 C 30 74, 70 77, 100 74",
  plane: "M -4 54 C 22 30, 64 24, 100 42",
  heli: "M -4 42 C 26 28, 62 30, 100 38",
  rocket: "M -4 60 C 22 30, 68 18, 100 30",
};
const JOURNEY_SOUNDS = [
  "leg-1", "leg-2", "leg-3", "leg-4", "leg-5", "leg-6", "journey-land",
];
const STAGE_MS = 850;
const LANDING_BEAT_MS = 500;
const FANFARE_DELAY_MS = 350;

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

let schedule = null;
let day = null;
let places = null;
let state = null;
let isToday = true;
let banner = "";
let timerHandle = null;
let countdownHandle = null;
let shareUrl = "";
let journeyTimers = [];
let journeyToken = 0;
let activeJourney = null;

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
          ["prompt", "reveal", "done"].includes(s.phase)) {
        return s;
      }
    }
  } catch { /* storage unavailable */ }
  return {
    date,
    day: day.day,
    current: 0,
    phase: "prompt",
    results: Array(7).fill(null),
    promptStartedAt: Date.now(),
    completedAt: null,
  };
}

function saveState() {
  try { localStorage.setItem(LS_PREFIX + state.date, JSON.stringify(state)); } catch { /* ignore */ }
}

function clearJourneyTimers() {
  for (const id of journeyTimers) clearTimeout(id);
  journeyTimers = [];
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
    <div class="day-bar">
      <div class="day-headline">
        ${mascotImg(44, 44, "pix day-mascot")}
        <div class="day-id">
          <span class="day-kicker">${isToday ? "Today's dive" : "Archive dive"}</span>
          <strong>Daily #${day.day}</strong>
          <span class="day-date">${esc(fmtDate(day.date))}</span>
        </div>
      </div>
      <div class="day-score" aria-label="Score ${score} of ${MAX_SCORE}">
        <span class="score-points">${score}</span><span class="score-max">/${MAX_SCORE}</span>
      </div>
    </div>
    ${banner ? `<div class="banner">${esc(banner)}</div>` : ""}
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
        if (r) return `<span class="${cls}" title="Prompt ${i + 1}">×</span>`;
        return `<span class="${cls}" title="Prompt ${i + 1}"><span class="meter-num">${i + 1}</span></span>`;
      }).join("")}
    </div>
  `;
}

function hasFrame(prompt) {
  return !!(prompt && prompt.frame && !prompt.frameless && !prompt.frame.frameless);
}

function termTipHtml(term, tip) {
  return `<span class="term-tip" tabindex="0" data-tooltip="${esc(tip)}" title="${esc(tip)}">${esc(term)}</span>`;
}

// Wrap the first occurrence of the frame's size term (e.g. “large” or
// “mid-size or larger”) in a hoverable/focusable tooltip. Text is escaped
// before and after the injected span.
function titleHtml(prompt) {
  const title = String(prompt && prompt.title || "");
  const term = prompt && prompt.frame && prompt.frame.term;
  const tip = prompt && prompt.frame && prompt.frame.tooltip;
  if (!term || !tip) return esc(title);
  const at = title.toLowerCase().indexOf(String(term).toLowerCase());
  if (at < 0) return esc(title);
  return esc(title.slice(0, at)) + termTipHtml(title.slice(at, at + String(term).length), tip) + esc(title.slice(at + String(term).length));
}

function frameLabelHtml(frame) {
  if (frame && frame.tooltip) return termTipHtml(frame.label, frame.tooltip);
  return esc(frame ? frame.label : "");
}

function definitionHtml(prompt) {
  return `
    <div class="definition-grid${hasFrame(prompt) ? "" : " single"}">
      ${hasFrame(prompt) ? `
      <div class="def">
        <span class="def-label">Frame</span>
        <strong>${frameLabelHtml(prompt.frame)}</strong>
        <span>${esc(prompt.frame.rule)}</span>
      </div>` : ""}
      <div class="def">
        <span class="def-label">Metric</span>
        <strong>${esc(prompt.metric.title)}</strong>
        <span>${esc(prompt.metric.stat)} (${esc(String(prompt.metric.year))})</span>
      </div>
    </div>
  `;
}

function sourceHtml(prompt) {
  const m = prompt.metric;
  const f = prompt.frame;
  return `
    <div class="source-box">
      ${hasFrame(prompt) ? `<p><span class="source-tag">Frame</span> ${esc(f.rule)} — <a href="${esc(f.sourceUrl)}" target="_blank" rel="noopener">${esc(f.source)} ↗</a></p>` : ""}
      <p><span class="source-tag">Metric</span> ${esc(m.stat)} (${esc(String(m.year))}) — <a href="${esc(m.sourceUrl)}" target="_blank" rel="noopener">${esc(m.source)} ↗</a></p>
      ${m.caveat ? `<details class="caveat"><summary>Data note</summary><p>${esc(m.caveat)}</p></details>` : ""}
    </div>
  `;
}

function renderPrompt() {
  resetJourneyBackdrop();
  const prompt = day.prompts[state.current];
  const isCity = prompt.domain === "city";
  app.innerHTML = `
    ${renderMasthead()}
    <section class="prompt-card" aria-labelledby="promptTitle">
      <div class="prompt-top">
        <span class="chip chip-domain">${domainArt(prompt.domain)} ${domainName(prompt.domain)}</span>
        <span class="chip">${esc(prompt.metric.category || "Data")}</span>
        ${prompt.metric.sensitive ? `<span class="chip chip-sensitive">Sensitive topic</span>` : ""}
        ${prompt.excludedTop ? `<span class="chip chip-excluded">Top ${prompt.excludedTop} excluded</span>` : ""}
        <span class="prompt-count">Prompt ${state.current + 1} of 7</span>
      </div>
      <h1 id="promptTitle" class="prompt-title">${titleHtml(prompt)}</h1>
      <p class="prompt-question">${esc(prompt.question)}</p>
      ${definitionHtml(prompt)}
      <div class="timer-row">
        <img class="timer-icon pix" src="./assets/art/icon-timer.png" alt="Timer" width="32" height="32" decoding="async" draggable="false" />
        <div class="timer-track"><div class="timer-fill" id="timerFill"></div></div>
        <span class="timer-num" id="timerNum" role="timer" aria-label="Time remaining">25s</span>
      </div>
      <form id="guessForm" class="guess-form" autocomplete="off">
        <label for="guessInput" class="sr-only">Your ${isCity ? "city" : "country"}</label>
        <div class="input-wrap">
          <input id="guessInput" name="guess" type="text" maxlength="80"
            placeholder="Type ${isCity ? "a city" : "a country"}…" spellcheck="false" autocapitalize="words" />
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
  const showError = msg => { err.textContent = msg; err.classList.toggle("show", !!msg); };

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
    if (outcome && outcome.error === "invalid") {
      showError(`Not an eligible ${isCity ? "city" : "country"} for this prompt. Try again — the clock is still running.`);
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

  startTimer();
  setTimeout(() => input.focus(), 20);
}

function renderSuggestions(prompt, raw, container, input) {
  const q = normalizeText(raw);
  if (q.length < 2 || !places) { container.hidden = true; container.innerHTML = ""; return; }
  const list = prompt.domain === "city" ? places.cities : places.countries;
  const hits = [];
  for (const entry of list) {
    const [name, iso3, emoji, aliases] = entry;
    const keys = [name, baseCityName(name)];
    for (const a of aliases || []) { keys.push(a, baseCityName(a)); }
    let rank = -1;
    for (const k of keys) {
      const n = normalizeText(k);
      if (n.startsWith(q)) { rank = 0; break; }
      if (q.length >= 4 && n.includes(q)) rank = 1;
    }
    if (rank >= 0) hits.push({ name, iso3, emoji, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const unique = [];
  const seen = new Set();
  for (const h of hits) {
    const k = normalizeText(h.name) + "|" + h.iso3;
    if (seen.has(k)) continue;
    seen.add(k);
    unique.push(h);
    if (unique.length >= 6) break;
  }
  if (!unique.length) { container.hidden = true; container.innerHTML = ""; return; }
  container.innerHTML = unique.map(h =>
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
  const limit = PROMPT_LIMIT_MS;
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
  if (m.status !== "ok") { playSfx("error"); return { error: "invalid" }; }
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
  el.style.setProperty("--leg-ms", `${STAGE_MS}ms`);
  el.innerHTML = `
    <div class="journey-dest-layer">
      <img class="journey-dest-img pix" src="./assets/art/dest-npc.png" alt="" decoding="async" draggable="false" />
    </div>
    <div class="journey-dest-layer">
      <img class="journey-dest-img pix" src="./assets/art/dest-npc.png" alt="" decoding="async" draggable="false" />
    </div>
    <div class="journey-scrim"></div>
    <svg class="journey-path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <mask id="journeyPathMask" maskUnits="userSpaceOnUse" x="-5" y="-5" width="110" height="110">
          <path id="journeyPathMaskPath" class="journey-path-mask" d="${JOURNEY_PATHS.walk}" pathLength="1000" />
        </mask>
      </defs>
      <path id="journeyPathBase" class="journey-path-base" d="${JOURNEY_PATHS.walk}" pathLength="1000" />
      <path id="journeyPathDots" class="journey-path-dots" d="${JOURNEY_PATHS.walk}" pathLength="1000" mask="url(#journeyPathMask)" />
    </svg>
    <img class="journey-traveler pix" src="${JOURNEY_ART.walk}" alt="" decoding="async" draggable="false" />
    <div class="journey-hud">
      <div class="journey-rail">${stops}</div>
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
  const srcs = new Set();
  for (const stage of JOURNEY_STAGES) {
    if (stage.img) srcs.add(stage.img);
    const tier = tierForStage(stage);
    if (tier.destImg) srcs.add(tier.destImg);
  }
  for (const src of srcs) {
    try {
      const img = new Image();
      img.src = src;
    } catch { /* ignore */ }
  }
}

function setJourneyPath(transport, draw = true) {
  const el = ensureJourneyBackdrop();
  const d = JOURNEY_PATHS[transport] || JOURNEY_PATHS.walk;
  for (const id of ["journeyPathMaskPath", "journeyPathBase", "journeyPathDots"]) {
    const path = el.querySelector("#" + id);
    if (path) path.setAttribute("d", d);
  }
  const svg = el.querySelector(".journey-path");
  if (!svg) return;
  svg.classList.remove("drawing");
  if (draw) {
    void svg.getBoundingClientRect();
    svg.classList.add("drawing");
  }
}

function setJourneyStage(stage, { crossfade = true } = {}) {
  const el = ensureJourneyBackdrop();
  const tier = tierForStage(stage);
  el.dataset.leg = String(stage.stage);
  el.dataset.transport = stage.transport;
  el.dataset.dest = tier.id;

  const layers = [...el.querySelectorAll(".journey-dest-layer")];
  let nextLayer;
  if (crossfade) {
    nextLayer = layers.find(layer => !layer.classList.contains("active")) || layers[0];
  } else {
    nextLayer = layers.find(layer => layer.classList.contains("active")) || layers[0];
  }
  if (nextLayer) {
    const img = nextLayer.querySelector(".journey-dest-img");
    if (img && tier.destImg && img.getAttribute("src") !== tier.destImg) img.src = tier.destImg;
  }
  for (const layer of layers) layer.classList.toggle("active", layer === nextLayer);

  const modeEl = el.querySelector(".journey-mode");
  if (modeEl) modeEl.textContent = stage.mode;
  const destEl = el.querySelector(".journey-dest-name");
  if (destEl) destEl.textContent = tier.destName || tier.name;
  el.querySelectorAll(".journey-stop").forEach((stop, i) => {
    const stopNo = i + 1;
    stop.classList.toggle("passed", stopNo < stage.stage);
    stop.classList.toggle("current", stopNo === stage.stage);
  });
  const traveler = el.querySelector(".journey-traveler");
  if (traveler && stage.img) traveler.src = stage.img;
  return el;
}

function startTravelerLeg(stage) {
  const el = ensureJourneyBackdrop();
  const traveler = el.querySelector(".journey-traveler");
  if (!traveler) return;
  traveler.src = stage.img || JOURNEY_ART[stage.transport];
  traveler.classList.remove("traveling");
  setJourneyPath(stage.transport, true);
  el.style.setProperty("--leg-ms", `${STAGE_MS}ms`);
  void traveler.offsetWidth;
  traveler.classList.add("traveling");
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

function startJourney(tierIdx) {
  clearJourneyTimers();
  detachJourneySkip();
  stopJourneySounds();
  const finalStage = stageForTierIdx(tierIdx);
  const token = ++journeyToken;
  activeJourney = { token, finalStage, currentLeg: 0, running: true };
  const el = ensureJourneyBackdrop();
  el.classList.remove("is-landed");
  el.classList.add("is-visible");
  document.body.classList.add("journey-active");
  document.body.classList.remove("journey-landed");
  attachJourneySkip();

  const runLeg = n => {
    if (!activeJourney || activeJourney.token !== token) return;
    activeJourney.currentLeg = n;
    const stage = { ...JOURNEY_STAGES[n - 1], stage: n };
    setJourneyStage(stage, { crossfade: n > 1 });
    startTravelerLeg(stage);
    playSfx("leg-" + n);
    journeyLater(() => {
      if (!activeJourney || activeJourney.token !== token) return;
      if (n < finalStage.stage) runLeg(n + 1);
      else arriveJourney(token);
    }, STAGE_MS);
  };
  runLeg(1);
}

function arriveJourney(token) {
  if (!activeJourney || activeJourney.token !== token) return;
  const { finalStage } = activeJourney;
  activeJourney.running = false;
  const stage = { ...JOURNEY_STAGES[finalStage.stage - 1], stage: finalStage.stage };
  const el = ensureJourneyBackdrop();
  setJourneyStage(stage, { crossfade: false });
  el.classList.add("is-landed");
  playSfx("journey-land");
  const tier = tierForStage(finalStage);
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
  const { finalStage } = activeJourney;
  activeJourney = null;
  clearJourneyTimers();
  detachJourneySkip();
  const stage = { ...JOURNEY_STAGES[finalStage.stage - 1], stage: finalStage.stage };
  const el = ensureJourneyBackdrop();
  el.classList.add("is-visible", "is-landed");
  if (skipped) {
    setJourneyStage(stage, { crossfade: false });
    setJourneyPath(stage.transport, false);
  }
  const traveler = el.querySelector(".journey-traveler");
  if (traveler) traveler.classList.remove("traveling");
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
  const { token, finalStage } = activeJourney;
  const stage = { ...JOURNEY_STAGES[finalStage.stage - 1], stage: finalStage.stage };
  clearJourneyTimers();
  stopJourneySounds();
  const el = ensureJourneyBackdrop();
  el.classList.add("is-visible", "is-landed");
  setJourneyStage(stage, { crossfade: false });
  setJourneyPath(stage.transport, false);
  playTier(tierForStage(finalStage).id);
  landJourney(token, true);
}

function showLandedReveal(tierIdx, { playFanfare = false } = {}) {
  clearJourneyTimers();
  detachJourneySkip();
  activeJourney = null;
  stopJourneySounds();
  const stage = stageForTierIdx(tierIdx);
  const el = ensureJourneyBackdrop();
  el.classList.add("is-visible", "is-landed");
  setJourneyStage(stage, { crossfade: false });
  setJourneyPath(stage.transport, false);
  const traveler = el.querySelector(".journey-traveler");
  if (traveler) traveler.classList.remove("traveling");
  document.body.classList.remove("journey-active");
  document.body.classList.add("journey-landed");
  if (playFanfare) playTier(tierForStage(stage).id);
}

function resetJourneyBackdrop() {
  journeyToken += 1;
  clearJourneyTimers();
  detachJourneySkip();
  stopJourneySounds();
  activeJourney = null;
  document.body.classList.remove("journey-active", "journey-landed");
  const el = document.getElementById("journeyBackdrop");
  if (!el) return;
  el.classList.remove("is-visible", "is-landed");
  const traveler = el.querySelector(".journey-traveler");
  if (traveler) traveler.classList.remove("traveling");
  const svg = el.querySelector(".journey-path");
  if (svg) svg.classList.remove("drawing");
  el.querySelectorAll(".journey-dest-layer").forEach(layer => layer.classList.remove("active"));
  el.querySelectorAll(".journey-stop").forEach(stop => stop.classList.remove("passed", "current"));
  el.dataset.leg = "1";
  el.dataset.transport = "walk";
  el.dataset.dest = "npc";
}

function answerRow(a, idx, prompt, userIdx) {
  const tierIdx = a[6];
  const tier = TIERS[tierIdx];
  const isUser = userIdx === idx;
  return `<li class="rank-row ${isUser ? "is-user" : ""}">
    <span class="rank-no">#${a[4]}</span>
    <span class="rank-flag">${esc(a[2])}</span>
    <span class="rank-name">${esc(a[0])}${isUser ? ' <span class="you-tag">you</span>' : ""}</span>
    <span class="rank-value">${esc(formatUnit(a[3], prompt))}</span>
    <span class="rank-tier tier-${tierIdx}" title="${esc(tier.name)}">${tier.glyph} <span class="rank-pts">+${a[5]}</span></span>
  </li>`;
}

function renderReveal(fresh = false) {
  resetJourneyBackdrop();
  const idx = state.current;
  const prompt = day.prompts[idx];
  const result = state.results[idx];
  const tier = result.status === "scored" ? TIERS[result.tierIdx] : null;
  const isScored = result.status === "scored";
  const animateJourney = isScored && fresh && !prefersReducedMotion();
  const top = prompt.answers.slice(0, 5);
  const userInTop = result.status === "scored" && top.some((_, i) => i === result.answerIndex);
  const userRow = result.status === "scored" && !userInTop && prompt.answers[result.answerIndex]
    ? `<li class="rank-row is-user user-outside">
        <span class="rank-no">#${prompt.answers[result.answerIndex][4]}</span>
        <span class="rank-flag">${esc(prompt.answers[result.answerIndex][2])}</span>
        <span class="rank-name">${esc(prompt.answers[result.answerIndex][0])} <span class="you-tag">you</span></span>
        <span class="rank-value">${esc(formatUnit(prompt.answers[result.answerIndex][3], prompt))}</span>
        <span class="rank-tier tier-${result.tierIdx}">${TIERS[result.tierIdx].glyph} <span class="rank-pts">+${result.points}</span></span>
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
      <div class="prompt-top">
        <span class="chip chip-domain">${domainArt(prompt.domain)} ${domainName(prompt.domain)}</span>
        <span class="chip">${esc(prompt.metric.category || "Data")}</span>
        ${prompt.metric.sensitive ? `<span class="chip chip-sensitive">Sensitive topic</span>` : ""}
        ${prompt.excludedTop ? `<span class="chip chip-excluded">Top ${prompt.excludedTop} excluded</span>` : ""}
        <span class="prompt-count">Prompt ${idx + 1} of 7</span>
      </div>
      <h1 class="prompt-title small">${titleHtml(prompt)}</h1>
      <div class="verdict">
        ${result.status === "scored"
          ? `${tierBadge(result.tierIdx, "big")}<span class="verdict-points">+${result.points}</span>`
          : `<span class="zero-points">+0</span>`}
        <div class="verdict-text">
          <strong class="verdict-title">${esc(verdictTitle)}</strong>
          <p>${verdictMeta}</p>
        </div>
      </div>
      <div class="top-list">
        <div class="list-head"><span>Top 5 answer${top.length === 1 ? "" : "s"}</span><span>Value</span></div>
        <ol class="rank-list">
          ${top.map((a, i) => answerRow(a, i, prompt, result.status === "scored" ? result.answerIndex : -1)).join("")}
          ${userRow}
        </ol>
      </div>
      ${definitionHtml(prompt)}
      ${sourceHtml(prompt)}
      <div class="reveal-actions">
        <button type="button" class="btn btn-primary btn-next" id="nextBtn">${idx === 6 ? "See results" : "Next prompt"} →</button>
      </div>
    </section>
  `;
  if (isScored) {
    if (animateJourney) {
      startJourney(result.tierIdx);
    } else {
      showLandedReveal(result.tierIdx, { playFanfare: fresh && prefersReducedMotion() });
    }
  }
  const next = $("#nextBtn");
  if (!animateJourney) next.focus();
  next.addEventListener("click", () => {
    playSfx("click");
    resetJourneyBackdrop();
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
      saveState();
      renderPrompt();
    }
  });
}

function renderResults() {
  clearTimers();
  resetJourneyBackdrop();
  const score = scoreResults(state.results);
  const perfect = score >= MAX_SCORE;
  const url = shareUrl;
  const shareText = formatShare(day, state.results, url);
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
        <span class="result-pts">${r && r.status === "scored" ? "+" + r.points : "0"}</span>
      </span>
      <span class="result-top">#1 ${esc(top[2])} ${esc(top[0])} <small>${esc(formatUnit(top[3], prompt))}</small></span>
    </li>`;
  }).join("");

  app.innerHTML = `
    ${renderMasthead()}
    <section class="results-card">
      <div class="results-hero ${perfect ? "perfect" : ""}">
        <span class="results-eyebrow">${isToday ? "Daily dive complete" : "Archive dive complete"}</span>
        ${mascotImg(80, 80, "pix results-mascot")}
        <div class="results-score"><span>${score}</span><small>/${MAX_SCORE}</small></div>
        ${perfect
          ? `<div class="perfect-badge">💎 One in a Rankrillion</div><p class="results-sub">Seven for seven. An actually perfect dive.</p>`
          : `<p class="results-sub">${esc(scoreLine(score))}</p>`}
      </div>
      <div class="share-box">
        <pre id="shareText" class="share-text">${esc(shareText)}</pre>
        <div class="share-actions">
          <button type="button" class="btn btn-primary" id="copyBtn">Copy result</button>
          <span id="copyStatus" class="copy-status" role="status"></span>
        </div>
      </div>
      <h2 class="section-title">The seven prompts</h2>
      <ol class="results-list">${rows}</ol>
      <div class="results-actions">
        <a class="btn btn-ghost" href="./archive.html">Archive</a>
        <a class="btn btn-ghost" href="./how-to-play.html">How to play</a>
        ${!isToday ? `<a class="btn btn-primary" href="./">Today's dive</a>` : ""}
      </div>
      <p class="next-countdown" id="nextCountdown"></p>
    </section>
  `;

  const copyBtn = $("#copyBtn");
  const status = $("#copyStatus");
  copyBtn.addEventListener("click", async () => {
    playSfx("click");
    try {
      await navigator.clipboard.writeText(shareText);
      status.textContent = "Copied!";
    } catch {
      const ta = document.createElement("textarea");
      ta.value = shareText; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); status.textContent = "Copied!"; }
      catch { status.textContent = "Copy failed — select the text above."; }
      ta.remove();
    }
    setTimeout(() => { if (status) status.textContent = ""; }, 2500);
  });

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
      <p><a class="btn btn-primary" href="./">Try again</a></p>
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
  ensureJourneyBackdrop();
  preloadJourneyArt();
  mountSoundToggle(".header-actions");
  armAudio();
  try {
    shareUrl = location.protocol === "file:"
      ? "https://michaelyao88.github.io/rankrillion/"
      : location.origin + location.pathname.replace(/index\.html$/, "");
    const [sched, pl] = await Promise.all([
      getJson("./data/schedule.json"),
      getJson("./data/places.json").catch(() => null),
    ]);
    schedule = sched; places = pl;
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
    state.day = entry.day;
    // If the saved state is mid-prompt and the clock ran out while away, mark it timed out.
    if (state.phase === "prompt") {
      const started = Number(state.promptStartedAt) || Date.now();
      state.promptStartedAt = started;
      if (Date.now() - started >= PROMPT_LIMIT_MS) {
        state.results[state.current] = { status: "timeout", guess: null, tierIdx: null, points: 0 };
        state.phase = "reveal";
        state.promptStartedAt = null;
        saveState();
      }
    }
    if (state.phase === "done") renderResults();
    else if (state.phase === "reveal") renderReveal();
    else renderPrompt();
  } catch (err) {
    console.error(err);
    renderLoadError(err);
  }
}

boot();
