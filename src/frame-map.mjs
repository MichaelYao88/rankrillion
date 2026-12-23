// Inline "eligible countries" map for prompt cards.
// Highlights exactly the countries that have a legal answer on the prompt
// (prompt.answers[*][1]), with no country names or tooltips.

// Frameless prompts (all-countries / cities) only get a map when their
// eligible countries are a clear partial subset of the world.
export const FRAMELESS_MAP_MAX_COUNTRIES = 150;

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

export function isFrameless(prompt) {
  return !prompt || !prompt.frame || !!prompt.frameless || !!prompt.frame.frameless;
}

export function eligibleCountrySet(prompt) {
  const set = new Set();
  for (const a of (prompt && prompt.answers) || []) if (a && a[1]) set.add(a[1]);
  return set;
}

export function shouldShowFrameMap(prompt) {
  if (!prompt || !Array.isArray(prompt.answers)) return false;
  const n = eligibleCountrySet(prompt).size;
  if (!n) return false;
  if (isFrameless(prompt)) return n < FRAMELESS_MAP_MAX_COUNTRIES;
  return true;
}

// Parse a compact path (absolute M, relative l, Z) into rings of [x, y].
export function parsePath(d) {
  const rings = [];
  const re = /M(-?[\d.]+)[ ,](-?[\d.]+)(?:l([^MZ]*))?Z/g;
  let m;
  while ((m = re.exec(d))) {
    let x = Number(m[1]), y = Number(m[2]);
    const pts = [[x, y]];
    if (m[3]) {
      const nums = m[3].match(/-?(?:\d+\.?\d*|\.\d+)/g) || [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        x += Number(nums[i]); y += Number(nums[i + 1]);
        pts.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
      }
    }
    rings.push(pts);
  }
  return rings;
}

const boundsCache = new WeakMap();
function countryBounds(map) {
  if (boundsCache.has(map)) return boundsCache.get(map);
  const out = new Map();
  for (const [iso, d] of Object.entries(map.countries || {})) {
    const rings = parsePath(d).map(pts => {
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), cx: (Math.min(...xs) + Math.max(...xs)) / 2 };
    });
    out.set(iso, rings);
  }
  boundsCache.set(map, out);
  return out;
}

// Smallest horizontal window (handling the antimeridian) that contains every x.
function circularSpan(xs, W) {
  if (!xs.length) return { start: 0, span: W };
  const s = [...xs].sort((a, b) => a - b);
  let bestGap = -1, bestIdx = 0;
  for (let i = 0; i < s.length; i++) {
    const next = i + 1 < s.length ? s[i + 1] : s[0] + W;
    const gap = next - s[i];
    if (gap > bestGap) { bestGap = gap; bestIdx = i; }
  }
  const start = bestIdx + 1 < s.length ? s[bestIdx + 1] : s[0];
  return { start, span: W - bestGap };
}

// Choose the SVG viewBox: zoom to the highlighted countries with context
// padding when they form a compact region, otherwise show the whole world.
export function frameMapViewBox(map, eligible) {
  const [vx, vy, W, H] = map.viewBox;
  const bounds = countryBounds(map);
  const boxes = [];
  for (const iso of eligible) {
    const rings = bounds.get(iso) || [];
    if (rings.length) {
      // Frame on the country's main landmass so overseas territories
      // (e.g. French Guiana) don't blow up a regional view.
      const area = r => (r.x1 - r.x0) * (r.y1 - r.y0);
      boxes.push(rings.reduce((a, b) => (area(b) > area(a) ? b : a)));
    }
    const dot = map.dots && map.dots[iso];
    if (dot) boxes.push({ x0: dot[0] - 3, x1: dot[0] + 3, y0: dot[1] - 3, y1: dot[1] + 3, cx: dot[0] });
  }
  const full = { x: vx, y: vy, w: W, h: H, world: true, wrap: false };
  if (!boxes.length) return full;
  const { start, span } = circularSpan(boxes.map(b => b.cx), W);
  // Shift boxes into the unwrapped window [start, start + span].
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const b of boxes) {
    let sx = b.cx < start - 1e-6 ? b.cx + W : b.cx;
    const half = (b.x1 - b.x0) / 2;
    // Rings that themselves cross the antimeridian are already split, but
    // guard against degenerate widths.
    const wHalf = half > W / 2 ? 0 : half;
    x0 = Math.min(x0, sx - wHalf); x1 = Math.max(x1, sx + wHalf);
    y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
  }
  let w = x1 - x0, h = y1 - y0;
  const padX = Math.max(w * 0.22, 70), padY = Math.max(h * 0.22, 50);
  x0 -= padX; x1 += padX; y0 -= padY; y1 += padY;
  w = x1 - x0; h = y1 - y0;
  // Wide panels: keep a pleasant aspect ratio (~2.3:1) by expanding the short side.
  const ASPECT = 2.3;
  if (w / h < ASPECT) { const nw = h * ASPECT; const cx = (x0 + x1) / 2; x0 = cx - nw / 2; x1 = cx + nw / 2; w = nw; }
  else if (w / h > ASPECT * 1.35) { const nh = w / (ASPECT * 1.35); const cy = (y0 + y1) / 2; y0 = cy - nh / 2; y1 = cy + nh / 2; h = nh; }
  if (w >= W * 0.8) return full;
  // Clamp vertically to the map.
  if (y0 < vy) { y1 += vy - y0; y0 = vy; }
  if (y1 > vy + H) { y0 -= y1 - (vy + H); y1 = vy + H; }
  y0 = Math.max(vy, y0);
  const wrap = x0 < 0 || x1 > W;
  const r = v => Math.round(v * 10) / 10;
  return { x: r(x0), y: r(y0), w: r(w), h: r(Math.min(h, H)), world: false, wrap };
}

export function frameMapHtml(map, prompt) {
  if (!map || !shouldShowFrameMap(prompt)) return "";
  const eligible = eligibleCountrySet(prompt);
  const vb = frameMapViewBox(map, eligible);
  const W = map.viewBox[2];
  const unit = vb.w / 640; // keeps strokes/dots roughly constant on screen
  const land = [], hi = [], dots = [];
  for (const [iso, d] of Object.entries(map.countries)) {
    (eligible.has(iso) ? hi : land).push(`<path d="${d}"/>`);
  }
  for (const [iso, [x, y]] of Object.entries(map.dots || {})) {
      dots.push(`<circle class="${eligible.has(iso) ? "fm-dot-hi" : "fm-dot"}" cx="${x}" cy="${y}" r="${(eligible.has(iso) ? 4.2 : 2.2) * unit}"/>`);
  }
  const copies = vb.wrap ? [-W, 0, W] : [0];
  const group = shift => `<g${shift ? ` transform="translate(${shift} 0)"` : ""}><g class="fm-land">${land.join("")}</g><g class="fm-hi">${hi.join("")}</g><g class="fm-dots">${dots.join("")}</g></g>`;
  const n = eligible.size;
  return `
      <figure class="frame-map${vb.world ? " is-world" : ""}" data-frame-map="${esc(prompt.frame ? prompt.frame.id : "")}" data-eligible="${n}" data-view="${vb.world ? "world" : "zoom"}">
        <svg viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Map highlighting the ${n} eligible countries for this prompt" focusable="false">
          <rect x="${vb.x - W}" y="${vb.y}" width="${vb.w + 2 * W}" height="${vb.h}" class="fm-ocean"/>
          ${copies.map(group).join("")}
        </svg>
        <figcaption class="frame-map-caption"><span class="frame-map-swatch" aria-hidden="true"></span>Highlighted: eligible countries (${n})</figcaption>
      </figure>`;
}
