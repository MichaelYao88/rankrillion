export const REPORT_REPO = "MichaelYao88/rankrillion";
export const APP_VERSION = "0.1.0";
export const DESCRIPTION_MAX = 1200;
export const MAX_ENCODED_BODY = 6000;

export const ISSUE_TYPES = [
  { id: "bug", label: "Bug", titlePrefix: "[Bug]", issueLabel: "bug" },
  { id: "data", label: "Data or stat error", titlePrefix: "[Data]", issueLabel: "data-error" },
  { id: "visual", label: "Visual or mobile issue", titlePrefix: "[Visual/mobile]", issueLabel: "visual-mobile" },
  { id: "other", label: "Other", titlePrefix: "[Report]", issueLabel: "report" },
];

const DIAGNOSTIC_FIELDS = [
  ["url", "URL"],
  ["page", "Page"],
  ["day", "Day"],
  ["date", "Date"],
  ["round", "Round"],
  ["phase", "Phase"],
  ["prompt", "Prompt"],
  ["metric", "Metric"],
  ["error", "Error"],
  ["viewport", "Viewport"],
  ["userAgent", "User agent"],
  ["appVersion", "App version"],
  ["commit", "Commit"],
  ["timestamp", "Timestamp"],
];

const PAGE_NAMES = {
  "about.html": "about",
  "how-to-play.html": "how-to-play",
  "archive.html": "archive",
};

const typeDef = type => ISSUE_TYPES.find(t => t.id === type) || ISSUE_TYPES[ISSUE_TYPES.length - 1];

export function pageFromPath(pathname) {
  const file = String(pathname || "").split("/").pop() || "index.html";
  return PAGE_NAMES[file] || "play";
}

export function validateReportInput(input = {}) {
  const errors = {};
  const rawType = String(input.type ?? "").trim();
  const rawDescription = String(input.description ?? "");
  const description = rawDescription.trim();
  const rawEmail = String(input.email ?? "").trim();

  if (!rawType) errors.type = "Choose what kind of issue this is.";
  else if (!ISSUE_TYPES.some(t => t.id === rawType)) errors.type = "Choose one of the listed issue types.";

  if (!description) errors.description = "Add a short description of what happened.";
  else if (description.length > DESCRIPTION_MAX) {
    errors.description = `Keep the description to ${DESCRIPTION_MAX} characters or fewer.`;
  }

  if (rawEmail && (rawEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail))) {
    errors.email = "Enter a valid email address, or leave this blank.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: {
      type: rawType,
      description,
      email: rawEmail || null,
    },
  };
}

export function buildDiagnostics(context = {}, env = {}) {
  const ctx = context || {};
  const out = {};
  const page = ctx.page || env.page || null;
  const prompt = ctx.prompt || null;

  if (env.url) out.url = String(env.url);
  if (page) out.page = String(page);
  if (ctx.dayNumber != null) out.day = `#${ctx.dayNumber}`;
  if (ctx.date) out.date = String(ctx.date);
  if (ctx.roundIndex != null) {
    out.round = ctx.roundCount ? `${ctx.roundIndex} of ${ctx.roundCount}` : String(ctx.roundIndex);
  }
  if (ctx.phase) out.phase = String(ctx.phase);
  if (prompt) {
    const promptText = String(prompt.question || prompt.title || "").trim();
    if (promptText) out.prompt = promptText;
    const metric = [prompt.metricTitle, prompt.metricStat].filter(Boolean).map(String).join(" — ");
    if (metric) out.metric = metric;
  }
  if (ctx.errorMessage) out.error = String(ctx.errorMessage).slice(0, 500);
  if (env.viewport) out.viewport = String(env.viewport);
  if (env.userAgent) out.userAgent = String(env.userAgent);
  if (env.appVersion) out.appVersion = String(env.appVersion);
  if (env.commit) out.commit = String(env.commit);
  if (env.timestamp) out.timestamp = String(env.timestamp);
  return out;
}

export function formatDiagnostics(diagnostics = {}) {
  const diag = diagnostics || {};
  const lines = [];
  for (const [key, label] of DIAGNOSTIC_FIELDS) {
    const value = diag[key];
    if (value == null || value === "") continue;
    lines.push(`${label}: ${value}`);
  }
  return lines.join("\n");
}

export function buildIssueTitle({ type = "other", description = "" } = {}) {
  const prefix = typeDef(type).titlePrefix;
  const clean = String(description || "").replace(/\s+/g, " ").trim();
  const clipped = clean.length > 76 ? `${clean.slice(0, 73).trimEnd()}...` : clean;
  return `${prefix} ${clipped || "Issue report"}`.slice(0, 120);
}

export function buildReportText({ type = "other", description = "", email = null, diagnostics = {} } = {}) {
  const lines = [
    `**Issue type:** ${typeDef(type).label}`,
    "",
    String(description ?? ""),
    "",
  ];
  if (email) {
    lines.push(`**Contact email (public if posted on GitHub):** ${email}`, "");
  }
  lines.push("---", "", "### Diagnostics", "", "```", formatDiagnostics(diagnostics), "```");
  return lines.join("\n");
}

function encodedLength(text) {
  return encodeURIComponent(String(text)).length;
}

function truncateEncoded(text, maxEncoded, marker = "\n…") {
  const value = String(text ?? "");
  if (encodedLength(value) <= maxEncoded) return value;
  const chars = Array.from(value);
  let best = marker;
  let lo = 0;
  let hi = chars.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = chars.slice(0, mid).join("").trimEnd() + marker;
    if (encodedLength(candidate) <= maxEncoded) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

function buildFittedIssueBody({ type, description, email, diagnostics, maxEncodedBody = MAX_ENCODED_BODY }) {
  const full = buildReportText({ type, description, email, diagnostics });
  if (encodedLength(full) <= maxEncodedBody) return { body: full, descriptionTruncated: false };

  const marker = "\n\n…(description truncated to fit GitHub's URL limit — use Copy report for the full text.)";
  const make = desc => buildReportText({ type, description: desc + marker, email, diagnostics });
  const chars = Array.from(String(description ?? ""));
  let best = make("");
  let lo = 0;
  let hi = chars.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = make(chars.slice(0, mid).join("").trimEnd());
    if (encodedLength(candidate) <= maxEncodedBody) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (encodedLength(best) > maxEncodedBody) {
    best = truncateEncoded(best, maxEncodedBody, "\n\n…(truncated to fit GitHub's URL limit.)");
  }
  return { body: best, descriptionTruncated: true };
}

export function buildGitHubIssueUrl({
  title = "",
  body = "",
  labels = "",
  repo = REPORT_REPO,
  maxEncodedBody = MAX_ENCODED_BODY,
} = {}) {
  const safeTitle = String(title ?? "").replace(/\s+/g, " ").trim();
  let safeBody = String(body ?? "");
  if (encodedLength(safeBody) > maxEncodedBody) {
    safeBody = truncateEncoded(safeBody, maxEncodedBody, "\n\n…(truncated to fit GitHub's URL limit.)");
  }
  const labelText = Array.isArray(labels) ? labels.filter(Boolean).join(",") : String(labels ?? "").trim();
  const params = [
    `title=${encodeURIComponent(safeTitle)}`,
    `body=${encodeURIComponent(safeBody)}`,
  ];
  if (labelText) params.push(`labels=${encodeURIComponent(labelText)}`);
  return `https://github.com/${repo}/issues/new?${params.join("&")}`;
}

export function createReportPayload({ input = {}, context = {}, env = {} } = {}) {
  const validation = validateReportInput(input);
  const def = ISSUE_TYPES.find(t => t.id === validation.value.type);
  const type = def ? def.id : "other";
  const description = validation.value.description || String(input?.description ?? "").trim();
  const email = validation.value.email || null;
  const diagnostics = buildDiagnostics(context, env);
  const diagnosticsText = formatDiagnostics(diagnostics);
  const title = buildIssueTitle({ type, description });
  const copyText = buildReportText({ type, description, email, diagnostics });
  const fitted = buildFittedIssueBody({
    type,
    description,
    email,
    diagnostics,
    maxEncodedBody: MAX_ENCODED_BODY,
  });
  const labels = def ? def.issueLabel : "";
  const url = buildGitHubIssueUrl({
    title,
    body: fitted.body,
    labels,
    repo: REPORT_REPO,
    maxEncodedBody: MAX_ENCODED_BODY,
  });
  return {
    validation,
    diagnostics,
    diagnosticsText,
    title,
    body: fitted.body,
    copyText,
    descriptionTruncated: fitted.descriptionTruncated,
    labels,
    url,
  };
}

export async function copyTextToClipboard(text, deps = {}) {
  const value = String(text ?? "");
  const nav = deps.navigator ?? (typeof navigator !== "undefined" ? navigator : null);
  const doc = deps.document ?? (typeof document !== "undefined" ? document : null);
  try {
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
      await nav.clipboard.writeText(value);
      return true;
    }
  } catch { /* fall back below */ }
  if (!doc) return false;
  try {
    const ta = doc.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    const host = doc.body || doc.documentElement;
    if (host && typeof host.appendChild === "function") host.appendChild(ta);
    if (typeof ta.select === "function") ta.select();
    if (typeof ta.setSelectionRange === "function") ta.setSelectionRange(0, value.length);
    const ok = typeof doc.execCommand === "function" ? doc.execCommand("copy") : false;
    if (typeof ta.remove === "function") ta.remove();
    else if (ta.parentNode && typeof ta.parentNode.removeChild === "function") ta.parentNode.removeChild(ta);
    return !!ok;
  } catch {
    return false;
  }
}

let reportController = null;

export function mountReportIssue(options = {}) {
  if (typeof document === "undefined") return null;
  if (reportController) {
    Object.assign(reportController.options, options);
    return reportController;
  }

  const opts = { ...options };
  let overlay = null;
  let els = null;
  let openedContext = {};
  let openedEnv = {};
  let attempted = false;
  let returnFocusEl = null;
  let inertSaved = [];

  const inertTargets = () => [
    document.getElementById("app"),
    document.querySelector(".site-header"),
    document.querySelector(".site-footer"),
    document.getElementById("siteMenu"),
    document.getElementById("menuScrim"),
  ].filter(Boolean);

  const setBackgroundInert = () => {
    inertSaved = inertTargets().map(el => ({
      el,
      hadAttr: el.hasAttribute("inert"),
      wasInert: el.inert,
    }));
    for (const item of inertSaved) {
      item.el.inert = true;
      item.el.setAttribute("inert", "");
    }
  };

  const restoreBackgroundInert = () => {
    for (const item of inertSaved) {
      item.el.inert = item.wasInert;
      if (item.hadAttr) item.el.setAttribute("inert", "");
      else item.el.removeAttribute("inert");
    }
    inertSaved = [];
  };

  const setStatus = (message, kind = "ok") => {
    if (!els) return;
    els.status.textContent = message;
    els.status.dataset.kind = kind === "error" ? "error" : "ok";
  };

  const setFieldError = (fieldEl, errorEl, message, show) => {
    const text = show && message ? message : "";
    errorEl.textContent = text;
    if (text) fieldEl.setAttribute("aria-invalid", "true");
    else fieldEl.removeAttribute("aria-invalid");
  };

  const focusFirstError = payload => {
    const errors = payload.validation.errors;
    if (errors.type) els.type.focus({ preventScroll: true });
    else if (errors.description) els.description.focus({ preventScroll: true });
    else if (errors.email) els.email.focus({ preventScroll: true });
    else els.type.focus({ preventScroll: true });
  };

  const refresh = (showErrors = false, markAttempted = false) => {
    if (markAttempted) attempted = true;
    const input = {
      type: els.type.value,
      description: els.description.value,
      email: els.email.value,
    };
    const payload = createReportPayload({ input, context: openedContext, env: openedEnv });
    const show = showErrors || attempted;
    setFieldError(els.type, els.typeError, payload.validation.errors.type, show);
    setFieldError(els.description, els.descriptionError, payload.validation.errors.description, show);
    setFieldError(els.email, els.emailError, payload.validation.errors.email, show);
    els.descCount.textContent = `${els.description.value.length} / ${DESCRIPTION_MAX}`;
    els.githubLink.href = payload.validation.valid ? payload.url : "#";
    if (payload.validation.valid) els.githubLink.removeAttribute("aria-disabled");
    else els.githubLink.setAttribute("aria-disabled", "true");
    els.truncation.hidden = !payload.descriptionTruncated;
    els.truncation.textContent = payload.descriptionTruncated
      ? "Your description is long, so the GitHub issue link will use a shortened version. Copy report keeps the full text."
      : "";
    return payload;
  };

  const getFocusable = () => {
    if (!overlay) return [];
    const selector = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "summary",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    return [...overlay.querySelectorAll(selector)].filter(el => {
      if (el.hasAttribute("hidden") || el.closest("[hidden]")) return false;
      if (el.getAttribute("aria-hidden") === "true") return false;
      if (typeof el.getClientRects === "function" && el.getClientRects().length === 0) return false;
      return true;
    });
  };

  const onKey = e => {
    if (!overlay || overlay.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      controller.close();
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

  const build = () => {
    overlay = document.createElement("div");
    overlay.className = "report-overlay";
    overlay.id = "reportOverlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <section class="report-sheet" role="dialog" aria-modal="true" aria-labelledby="reportTitle" aria-describedby="reportIntro" tabindex="-1">
        <button type="button" class="share-close report-close" id="reportCloseBtn" aria-label="Close report dialog">×</button>
        <p class="eyebrow report-eyebrow">Rankrillion report</p>
        <h2 id="reportTitle" class="report-title">Report an issue</h2>
        <p id="reportIntro" class="report-intro">Tell us what went wrong. <strong>GitHub issues are public</strong> — don’t include private information. We’ll prepare a GitHub issue for you to submit, or you can copy the report.</p>
        <form id="reportForm" class="report-form" novalidate>
          <div class="report-field">
            <label for="reportType">What kind of issue is this?</label>
            <select id="reportType" name="type" required aria-describedby="reportTypeError">
              <option value="">Choose one…</option>
              ${ISSUE_TYPES.map(t => `<option value="${t.id}">${t.label}</option>`).join("")}
            </select>
            <p class="report-error" id="reportTypeError" role="alert"></p>
          </div>
          <div class="report-field">
            <div class="report-label-row">
              <label for="reportDescription">Short description</label>
              <span class="report-count" id="reportDescCount" aria-live="polite">0 / ${DESCRIPTION_MAX}</span>
            </div>
            <textarea id="reportDescription" name="description" rows="4" maxlength="${DESCRIPTION_MAX}" required
              aria-describedby="reportDescHelp reportDescCount reportDescriptionError"
              placeholder="What did you expect, and what happened?"></textarea>
            <p class="report-help" id="reportDescHelp">Required. Keep it brief — the diagnostics below are attached automatically.</p>
            <p class="report-error" id="reportDescriptionError" role="alert"></p>
          </div>
          <div class="report-field">
            <label for="reportEmail">Contact email <span class="report-optional">(optional)</span></label>
            <input id="reportEmail" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254"
              aria-describedby="reportEmailHelp reportEmailError" />
            <p class="report-help" id="reportEmailHelp">Only add this if you’re happy for it to be public in the GitHub issue. It is never included in diagnostics.</p>
            <p class="report-error" id="reportEmailError" role="alert"></p>
          </div>
          <details class="report-diagnostics">
            <summary>Diagnostics attached (no personal data)</summary>
            <p class="report-help">Current URL, page, day and round context, phase, viewport, browser user agent, app version and timestamp. No guesses, results or saved progress.</p>
            <pre id="reportDiagnostics"></pre>
          </details>
          <div class="report-actions">
            <a class="report-action report-action-primary" id="reportGithubLink" href="#" target="_blank" rel="noopener noreferrer">
              <span class="action-label">Open GitHub issue</span>
              <span class="action-hint">Opens a pre-filled issue in a new tab</span>
            </a>
            <button type="button" class="report-action" id="reportCopyBtn">
              <span class="action-label">Copy report</span>
              <span class="action-hint">Copy the full report to paste elsewhere</span>
            </button>
          </div>
          <p class="report-help report-truncation" id="reportTruncation" hidden></p>
          <p class="report-status" id="reportStatus" role="status" aria-live="polite"></p>
          <div class="report-fallback" id="reportFallback" hidden>
            <label for="reportFallbackText">Report text — select and copy</label>
            <textarea id="reportFallbackText" rows="8" readonly></textarea>
          </div>
        </form>
      </section>`;
    document.body.append(overlay);

    const q = sel => overlay.querySelector(sel);
    els = {
      sheet: q(".report-sheet"),
      closeBtn: q("#reportCloseBtn"),
      form: q("#reportForm"),
      type: q("#reportType"),
      typeError: q("#reportTypeError"),
      description: q("#reportDescription"),
      descriptionError: q("#reportDescriptionError"),
      descCount: q("#reportDescCount"),
      email: q("#reportEmail"),
      emailError: q("#reportEmailError"),
      diagnostics: q("#reportDiagnostics"),
      githubLink: q("#reportGithubLink"),
      copyBtn: q("#reportCopyBtn"),
      truncation: q("#reportTruncation"),
      status: q("#reportStatus"),
      fallback: q("#reportFallback"),
      fallbackText: q("#reportFallbackText"),
    };

    els.closeBtn.addEventListener("click", () => controller.close());
    overlay.addEventListener("click", e => {
      if (e.target === overlay) controller.close();
    });

    const onFieldInput = () => {
      const payload = refresh(attempted, false);
      // Once the player fixes the fields, clear a stale validation message.
      if (attempted && els.status.dataset.kind === "error" && payload.validation.valid
          && /^Fix the highlighted fields/.test(els.status.textContent)) {
        setStatus("", "ok");
      }
    };
    els.type.addEventListener("change", onFieldInput);
    els.description.addEventListener("input", onFieldInput);
    els.email.addEventListener("input", onFieldInput);

    els.githubLink.addEventListener("click", e => {
      const payload = refresh(true, true);
      if (!payload.validation.valid) {
        e.preventDefault();
        focusFirstError(payload);
        setStatus("Fix the highlighted fields first, then open GitHub.", "error");
        return;
      }
      els.githubLink.href = payload.url;
      setStatus(
        "GitHub opened in a new tab — press Submit there to send. If no tab opened, allow pop-ups or use Copy report.",
        "ok",
      );
    });

    els.form.addEventListener("submit", e => {
      e.preventDefault();
      const payload = refresh(true, true);
      if (!payload.validation.valid) {
        focusFirstError(payload);
        setStatus("Fix the highlighted fields first, then open GitHub.", "error");
        return;
      }
      els.githubLink.href = payload.url;
      els.githubLink.click();
    });

    els.copyBtn.addEventListener("click", async () => {
      const payload = refresh(true, true);
      if (!payload.validation.valid) {
        focusFirstError(payload);
        setStatus("Fix the highlighted fields first, then copy the report.", "error");
        return;
      }
      const copied = await copyTextToClipboard(payload.copyText);
      if (copied) {
        els.fallback.hidden = true;
        setStatus("Report copied to clipboard — paste it into a GitHub issue or anywhere you like.", "ok");
        return;
      }
      els.fallback.hidden = false;
      els.fallbackText.value = payload.copyText;
      els.fallbackText.focus({ preventScroll: true });
      if (typeof els.fallbackText.select === "function") els.fallbackText.select();
      setStatus("Couldn’t copy automatically — select the report text below and copy it.", "error");
    });
  };

  const open = trigger => {
    if (!overlay) build();
    if (!overlay.hidden) return;
    const active = trigger || (typeof document !== "undefined" ? document.activeElement : null);
    returnFocusEl = active && typeof active.focus === "function" ? active : null;

    if (active && typeof active.closest === "function" && active.closest("#siteMenu")) {
      const menu = document.getElementById("siteMenu");
      const toggle = document.getElementById("menuToggle");
      if (menu && !menu.hidden && toggle) {
        toggle.click();
        returnFocusEl = toggle;
      }
    }

    const context = typeof opts.getContext === "function" ? (opts.getContext() || {}) : {};
    const env = {
      url: opts.url || (typeof location !== "undefined" ? location.href.split("#")[0] : ""),
      page: context.page || (typeof location !== "undefined" ? pageFromPath(location.pathname) : "play"),
      viewport: typeof window !== "undefined" ? `${window.innerWidth}×${window.innerHeight}` : "",
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
      appVersion: opts.appVersion || APP_VERSION,
      commit: opts.appCommit || (typeof globalThis !== "undefined" ? globalThis.__RANKRILLION_COMMIT__ : null) || null,
      timestamp: new Date().toISOString(),
    };
    openedContext = context;
    openedEnv = env;
    attempted = false;
    els.diagnostics.textContent = formatDiagnostics(buildDiagnostics(context, env));
    els.fallback.hidden = true;
    els.fallbackText.value = "";
    els.status.textContent = "";
    els.status.dataset.kind = "ok";
    overlay.hidden = false;
    document.body.classList.add("report-open");
    setBackgroundInert();
    refresh(false, false);
    document.addEventListener("keydown", onKey, true);
    if (typeof els.type.focus === "function") els.type.focus({ preventScroll: true });
  };

  const close = () => {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.removeEventListener("keydown", onKey, true);
    document.body.classList.remove("report-open");
    restoreBackgroundInert();
    const target = returnFocusEl && returnFocusEl.isConnected
      ? returnFocusEl
      : (document.getElementById("menuToggle") || document.getElementById("app"));
    returnFocusEl = null;
    if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
  };

  const onTriggerClick = e => {
    const trigger = e.target && typeof e.target.closest === "function"
      ? e.target.closest("[data-report-issue]")
      : null;
    if (!trigger) return;
    e.preventDefault();
    open(trigger);
  };

  document.addEventListener("click", onTriggerClick);

  const controller = {
    options: opts,
    open,
    close,
    destroy() {
      close();
      document.removeEventListener("click", onTriggerClick);
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      els = null;
      reportController = null;
    },
  };
  reportController = controller;
  return controller;
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => mountReportIssue(), { once: true });
  } else {
    mountReportIssue();
  }
}
