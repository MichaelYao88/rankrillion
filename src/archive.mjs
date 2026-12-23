import { scoreResults, utcDateString, formatDistance } from "./game-core.mjs";

const LS_PREFIX = "rankrillion:v6:";
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));
const fmtDate = iso => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
  weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

const container = document.getElementById("archiveList");

function readSaved(date) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + date);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !Array.isArray(s.results) || s.results.length !== 7) return null;
    return s;
  } catch { return null; }
}

async function boot() {
  try {
    const res = await fetch(new URL("./data/schedule.json", import.meta.url), { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load schedule");
    const schedule = await res.json();
    const today = utcDateString();
    const days = schedule.days.filter(d => d.date <= today).slice().reverse();
    if (!days.length) {
      container.innerHTML = `<p class="muted">No dives have gone live yet. Day 1 arrives ${esc(fmtDate(schedule.startDate))}.</p>`;
      return;
    }
    container.innerHTML = `<ol class="archive-list">${days.map(d => {
      const saved = readSaved(d.date);
      let status = `<span class="archive-status new">Play</span>`;
      if (saved && saved.phase === "done") {
        status = `<span class="archive-status done">${formatDistance(scoreResults(saved.results))}</span>`;
      } else if (saved) {
        status = `<span class="archive-status progress">In progress</span>`;
      }
      const todayTag = d.date === today ? `<span class="today-tag">Today</span>` : "";
      return `<li class="archive-row">
        <a class="archive-link" href="./?d=${esc(d.date)}">
          <span class="archive-day">#${d.day}</span>
          <span class="archive-date">${esc(fmtDate(d.date))}${todayTag}</span>
          ${status}
        </a>
      </li>`;
    }).join("")}</ol>
    <p class="micro archive-note">Future dives are hidden until their UTC date arrives. Archive scores are stored in this browser only.</p>`;
  } catch (err) {
    console.error(err);
    container.innerHTML = `<p class="error-text">Couldn’t load the archive: ${esc(err.message)}</p>`;
  }
}

boot();
