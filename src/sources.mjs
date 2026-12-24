const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

const container = document.getElementById("sourcesBody");

function link(url, text) {
  if (!url || !/^https?:\/\//i.test(url)) return esc(text || "");
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text || url)} ↗</a>`;
}

function metricBlock(title, list) {
  if (!list || !list.length) return "";
  return `<section class="source-section">
    <h2>${esc(title)}</h2>
    <ul class="source-list">
      ${list.map(m => `<li class="source-item">
        <div class="source-item-head">
          <strong>${esc(m.title)}</strong>
          <span class="chip">${esc(m.category || "Data")}</span>
          ${m.sensitive ? `<span class="chip chip-sensitive">Sensitive topic</span>` : ""}
        </div>
        <p class="source-stat">${esc(m.stat)} · <span>${esc(m.unit)}</span> · ${esc(String(m.year))}</p>
        <p class="source-line">${link(m.sourceUrl, m.source)}</p>
        ${m.caveat ? `<p class="source-caveat">${esc(m.caveat)}</p>` : ""}
      </li>`).join("")}
    </ul>
  </section>`;
}

async function boot() {
  try {
    const res = await fetch(new URL("./data/sources.json", import.meta.url), { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load sources");
    const data = await res.json();
    const snap = data.snapshot || {};
    const frames = (data.frames || []).filter(f => !f.contextOnly);
    const countryFrames = frames.filter(f => f.domain === "country");
    const cityFrames = frames.filter(f => f.domain === "city");
    const countryMetrics = (data.metrics || []).filter(m => m.domain === "country");
    const cityMetrics = (data.metrics || []).filter(m => m.domain === "city");
    const frameList = (list) => `<ul class="source-list frames-list">${list.map(f => `<li class="source-item">
      <div class="source-item-head"><strong>${esc(f.label)}</strong><span class="chip">${f.domain === "city" ? "🌆 City" : "🌍 Country"}</span></div>
      <p class="source-stat">${esc(f.rule)}</p>
      <p class="source-line">${link(f.sourceUrl, f.source)}</p>
    </li>`).join("")}</ul>`;

    container.innerHTML = `
      <div class="snapshot-box">
        <p><strong>Snapshot:</strong> ${link("https://github.com/" + (snap.repo || "MichaelYao88/rankd"), snap.repo || "MichaelYao88/rankd")} @ <code>${esc((snap.commit || "unknown").slice(0, 12))}</code></p>
        ${snap.syncedAt ? `<p class="micro">Synced ${esc(String(snap.syncedAt).slice(0, 10))}. Scores and day files are frozen per date.</p>` : ""}
        <p class="micro">196 countries are in the country table. City tables vary from a handful to over 6,000 places; only entries with a value for the prompt’s metric are eligible. Some US-only tables (home prices, city life expectancy, city obesity) use US cities or metros. Administrative regions, districts, counties, townships and cantonments are trimmed from city tables, and WHO PM2.5 is cut from 4,620 monitoring rows to 1,645 real cities (highest reading kept when rows collapse). Prompts can range from 18 to 1,500 eligible answers; tier cuts scale by percentage. Sensitive-topic datasets are included and marked; under-18s should use judgement.</p>
      </div>
      <section class="source-section">
        <h2>Frames — countries</h2>
        ${frameList(countryFrames)}
      </section>
      <section class="source-section">
        <h2>Frames — cities</h2>
        ${frameList(cityFrames)}
      </section>
      ${metricBlock("Country metrics", countryMetrics)}
      ${metricBlock("City metrics", cityMetrics)}
    `;
  } catch (err) {
    console.error(err);
    container.innerHTML = `<p class="error-text">Couldn’t load sources: ${esc(err.message)}</p>`;
  }
}

boot();
