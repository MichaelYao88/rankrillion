import { utcDateString, formatUnit } from "./game-core.mjs";

const container = document.getElementById("previewList");
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

const fmtDate = iso => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
  weekday: "long", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

async function boot() {
  try {
    const res = await fetch(new URL("./data/schedule.json", import.meta.url), { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load schedule");
    const schedule = await res.json();
    const today = utcDateString();
    const upcoming = schedule.days.filter(d => d.date > today);
    if (!upcoming.length) {
      container.innerHTML = `<p class="muted">No future days are scheduled yet.</p>`;
      return;
    }
    const days = await Promise.all(upcoming.map(async entry => {
      const dayRes = await fetch(new URL(`./data/days/${entry.date}.json`, import.meta.url), { cache: "no-cache" });
      if (!dayRes.ok) throw new Error(`Could not load ${entry.date}`);
      return { entry, day: await dayRes.json() };
    }));
    container.innerHTML = `<ol class="preview-list">${days.map(({ entry, day }) => {
      const prompts = day.prompts.map(p => {
        const top = p.answers && p.answers[0];
        const topHtml = top
          ? `<div class="preview-top"><span class="preview-top-rank">#1</span><span class="preview-top-flag">${esc(top[2])}</span><span class="preview-top-name">${esc(top[0])}</span><span class="preview-top-value">${esc(formatUnit(top[3], p))}</span></div>`
          : "";
        return `<li class="preview-prompt"><div class="preview-prompt-line"><span class="preview-domain">${p.domain === "city" ? "City" : "Country"}</span><span class="preview-title">${esc(p.title)}</span>${p.metric.sensitive ? ' <span class="chip chip-sensitive">Sensitive</span>' : ""}</div>${topHtml}</li>`;
      }).join("");
      return `<li class="preview-day" id="day-${esc(entry.date)}">
        <div class="preview-day-head">
          <div><span class="archive-day">#${esc(entry.day)}</span><span class="preview-date">${esc(fmtDate(entry.date))}</span></div>
          <a class="btn btn-primary preview-play" href="./?d=${esc(entry.date)}">Play this day →</a>
        </div>
        <ol class="preview-prompts">${prompts}</ol>
      </li>`;
    }).join("")}</ol>
    <p class="micro archive-note">${days.length} upcoming day${days.length === 1 ? "" : "s"} · questions and #1 answers contain spoilers · each day leaves this page as its UTC date arrives.</p>`;
  } catch (err) {
    console.error(err);
    container.innerHTML = `<p class="error-text">Couldn’t load the future preview: ${esc(err.message)}</p>`;
  }
}

boot();
