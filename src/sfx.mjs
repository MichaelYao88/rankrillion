// Rankrillion retro sound manager.
// Self-contained vanilla ES module. Safe for headless browsers and autoplay
// restrictions: every Audio() and play() call is guarded so nothing can throw
// or block gameplay.

const LS_KEY = "rankrillion.muted";
const VOLUME = 1.0;

const SOUNDS = {
  click: "./assets/sfx/click.mp3",
  submit: "./assets/sfx/submit.mp3",
  error: "./assets/sfx/error.mp3",
  tick: "./assets/sfx/tick.mp3",
  timeout: "./assets/sfx/timeout.mp3",
  complete: "./assets/sfx/complete.mp3",
  "leg-1": "./assets/sfx/leg-1.mp3",
  "leg-2": "./assets/sfx/leg-2.mp3",
  "leg-3": "./assets/sfx/leg-3.mp3",
  "leg-4": "./assets/sfx/leg-4.mp3",
  "leg-5": "./assets/sfx/leg-5.mp3",
  "leg-6": "./assets/sfx/leg-6.mp3",
  "journey-land": "./assets/sfx/journey-land.mp3",
  "tier-rankrillion": "./assets/sfx/tier-rankrillion.mp3",
  "tier-deepcut": "./assets/sfx/tier-deepcut.mp3",
  "tier-ishowspeed": "./assets/sfx/tier-ishowspeed.mp3",
  "tier-immigrant": "./assets/sfx/tier-immigrant.mp3",
  "tier-tourist": "./assets/sfx/tier-tourist.mp3",
  "tier-npc": "./assets/sfx/tier-npc.mp3",
};

const SOUND_ON_IMG = "./assets/art/icon-sound-on.png";
const SOUND_OFF_IMG = "./assets/art/icon-sound-off.png";

let muted = readMuted();
const cache = new Map();
let lastTickSec = null;
let highlightHandle = null;
let changeListener = null;

function readMuted() {
  try {
    return localStorage.getItem(LS_KEY) === "1";
  } catch {
    return false;
  }
}

function persistMuted() {
  try {
    localStorage.setItem(LS_KEY, muted ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
}

function audioFor(name) {
  const src = SOUNDS[name];
  if (!src) return null;
  try {
    if (cache.has(name)) return cache.get(name);
    let el = null;
    if (typeof Audio !== "undefined") {
      el = new Audio(src);
      el.volume = VOLUME;
      el.preload = "auto";
    }
    cache.set(name, el);
    return el;
  } catch {
    cache.set(name, null);
    return null;
  }
}

export function isMuted() {
  return muted;
}

export function setMuted(value) {
  muted = !!value;
  persistMuted();
  renderToggle();
  if (changeListener) {
    try { changeListener(muted); } catch { /* ignore */ }
  }
}

export function toggleMuted() {
  setMuted(!muted);
}

export function onMuteChange(fn) {
  changeListener = typeof fn === "function" ? fn : null;
}

export function play(name, volume = VOLUME) {
  if (muted) return;
  const el = audioFor(name);
  if (!el) return;
  try {
    el.volume = Math.max(0, Math.min(1, Number(volume) || VOLUME));
    el.currentTime = 0;
    const p = el.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    /* autoplay blocked or unavailable — never throw */
  }
}

export function stop(name) {
  const el = cache.get(name);
  if (!el) return;
  try {
    el.pause();
    el.currentTime = 0;
  } catch {
    /* unavailable — never throw */
  }
}

// Countdown tick: fired once per second during the final 5 seconds.
export function tick(sec) {
  if (muted) return;
  if (!Number.isInteger(sec)) return;
  if (sec === lastTickSec) return;
  lastTickSec = sec;
  play("tick", 0.8);
}

export function resetTick() {
  lastTickSec = null;
}

// Preload every sound buffer. Safe to call on first user gesture.
export function preload() {
  for (const name of Object.keys(SOUNDS)) audioFor(name);
}

// Tier fanfare keyed by tier id (e.g. "deepcut" -> tier-deepcut.mp3).
export function playTier(tierId) {
  if (!tierId) return;
  play("tier-" + tierId, 0.9);
}

function toggleHtml() {
  const src = muted ? SOUND_OFF_IMG : SOUND_ON_IMG;
  const label = muted ? "Unmute sound effects" : "Mute sound effects";
  const state = muted ? "muted" : "unmuted";
  return `<button type="button" class="sound-toggle" id="soundToggle"
    aria-pressed="${muted}" aria-label="${label}" title="${label}">
    <img class="pix" src="${src}" width="32" height="32" alt=""
      decoding="async" draggable="false" />
    <span class="sound-label">${muted ? "Sound off" : "Sound on"}</span>
  </button>`;
}

function renderToggle() {
  const btn = document.getElementById("soundToggle");
  if (!btn) return;
  const src = muted ? SOUND_OFF_IMG : SOUND_ON_IMG;
  const label = muted ? "Unmute sound effects" : "Mute sound effects";
  const img = btn.querySelector("img");
  const span = btn.querySelector(".sound-label");
  if (img) { img.src = src; }
  if (span) { span.textContent = muted ? "Sound off" : "Sound on"; }
  btn.setAttribute("aria-pressed", String(muted));
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
}

// Mount (or refresh) a toggle button into the first matching header element.
// Call once after the page header is present and sfx is ready.
export function mountSoundToggle(mount = ".site-header") {
  const host = typeof mount === "string" ? document.querySelector(mount) : mount;
  if (!host) return;
  if (!document.getElementById("soundToggle")) {
    host.insertAdjacentHTML("beforeend", toggleHtml());
  }
  const btn = document.getElementById("soundToggle");
  if (btn) {
    btn.addEventListener("click", () => { toggleMuted(); });
  }
  renderToggle();
  if (highlightHandle) { clearTimeout(highlightHandle); highlightHandle = null; }
}

export { SOUND_ON_IMG as SOUND_ON, SOUND_OFF_IMG as SOUND_OFF };
