import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  APP_VERSION, DESCRIPTION_MAX, ISSUE_TYPES, MAX_ENCODED_BODY, REPORT_REPO,
  buildDiagnostics, buildGitHubIssueUrl, buildIssueTitle, buildReportText,
  copyTextToClipboard, createReportPayload, formatDiagnostics, validateReportInput,
} from "../src/report-issue.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8");
const encoded = value => encodeURIComponent(String(value)).length;

const env = {
  url: "https://michaelyao88.github.io/rankrillion/?d=2026-12-24",
  viewport: "390×844",
  userAgent: "Mozilla/5.0 TestBrowser/1.0",
  appVersion: APP_VERSION,
  commit: "abc123",
  timestamp: "2026-12-24T12:00:00.000Z",
};

const gameContext = {
  page: "play",
  dayNumber: 42,
  date: "2026-12-24",
  roundIndex: 3,
  roundCount: 7,
  phase: "prompt",
  prompt: {
    question: "Name a country with more murders.",
    metricTitle: "Murder rate",
    metricStat: "Intentional homicides per 100,000 people",
  },
};

test("APP_VERSION matches package.json", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(APP_VERSION, pkg.version);
});

test("issue types expose labels and title prefixes", () => {
  assert.deepEqual(ISSUE_TYPES.map(t => t.id), ["bug", "data", "visual", "other"]);
  for (const t of ISSUE_TYPES) {
    assert.ok(t.label.length > 2);
    assert.ok(t.titlePrefix.startsWith("["));
    assert.ok(t.issueLabel.length > 0);
  }
});

test("validation accepts a valid report and trims input", () => {
  const out = validateReportInput({
    type: "data",
    description: "  The murder rate map is blank for Peru.  ",
    email: "  player@example.com  ",
  });
  assert.equal(out.valid, true);
  assert.deepEqual(out.errors, {});
  assert.deepEqual(out.value, {
    type: "data",
    description: "The murder rate map is blank for Peru.",
    email: "player@example.com",
  });
});

test("validation requires type and a non-whitespace description", () => {
  const empty = validateReportInput({});
  assert.equal(empty.valid, false);
  assert.match(empty.errors.type, /kind/i);
  assert.match(empty.errors.description, /description/i);

  const spaces = validateReportInput({ type: "bug", description: "   \n\t " });
  assert.equal(spaces.valid, false);
  assert.match(spaces.errors.description, /description/i);

  const unknown = validateReportInput({ type: "nonsense", description: "Something broke" });
  assert.equal(unknown.valid, false);
  assert.match(unknown.errors.type, /listed/i);
});

test("validation enforces description max length", () => {
  const exact = validateReportInput({ type: "other", description: "a".repeat(DESCRIPTION_MAX) });
  assert.equal(exact.valid, true);
  const long = validateReportInput({ type: "other", description: "a".repeat(DESCRIPTION_MAX + 1) });
  assert.equal(long.valid, false);
  assert.match(long.errors.description, new RegExp(String(DESCRIPTION_MAX)));
});

test("validation treats email as optional and rejects invalid addresses", () => {
  for (const email of ["", "   ", null, undefined]) {
    const out = validateReportInput({ type: "bug", description: "Bug", email });
    assert.equal(out.valid, true);
    assert.equal(out.value.email, null);
  }
  for (const email of ["not-an-email", "a@b", "a b@example.com", "@example.com", "a@.com"]) {
    const out = validateReportInput({ type: "bug", description: "Bug", email });
    assert.equal(out.valid, false, email);
    assert.match(out.errors.email, /valid email/i);
  }
});

test("buildDiagnostics captures known context without private fields", () => {
  const diag = buildDiagnostics(
    {
      ...gameContext,
      email: "secret@example.com",
      description: "Private detail",
      guess: "Peru",
    },
    env,
  );
  assert.equal(diag.url, env.url);
  assert.equal(diag.page, "play");
  assert.equal(diag.day, "#42");
  assert.equal(diag.date, "2026-12-24");
  assert.equal(diag.round, "3 of 7");
  assert.equal(diag.phase, "prompt");
  assert.equal(diag.prompt, "Name a country with more murders.");
  assert.match(diag.metric, /Murder rate/);
  assert.equal(diag.viewport, "390×844");
  assert.equal(diag.userAgent, env.userAgent);
  assert.equal(diag.appVersion, APP_VERSION);
  assert.equal(diag.commit, "abc123");
  assert.equal(diag.timestamp, env.timestamp);
  const text = formatDiagnostics(diag);
  assert.doesNotMatch(text, /secret@example\.com/);
  assert.doesNotMatch(text, /Private detail/);
  assert.doesNotMatch(text, /Peru/);
});

test("diagnostics omit absent prompt and round fields outside a round", () => {
  const intro = buildDiagnostics({ page: "play", dayNumber: 7, phase: "intro" }, env);
  assert.equal(intro.day, "#7");
  assert.equal(intro.phase, "intro");
  assert.equal("prompt" in intro, false);
  assert.equal("metric" in intro, false);
  assert.equal("round" in intro, false);
  assert.equal("error" in intro, false);

  const loadError = buildDiagnostics({ page: "play", phase: "load-error", errorMessage: "Could not load data" }, env);
  assert.equal(loadError.phase, "load-error");
  assert.equal(loadError.error, "Could not load data");
  assert.equal("prompt" in loadError, false);
});

test("formatDiagnostics uses stable labels and skips empty values", () => {
  const text = formatDiagnostics({
    url: "https://example.test/",
    page: "about",
    phase: "done",
    viewport: "800×600",
    userAgent: "UA",
    appVersion: "1.2.3",
    timestamp: "T",
    prompt: "",
    metric: null,
  });
  assert.equal(text, [
    "URL: https://example.test/",
    "Page: about",
    "Phase: done",
    "Viewport: 800×600",
    "User agent: UA",
    "App version: 1.2.3",
    "Timestamp: T",
  ].join("\n"));
  assert.equal(formatDiagnostics({}), "");
});

test("buildIssueTitle creates a single-line, clamped, prefixed title", () => {
  const title = buildIssueTitle({ type: "data", description: "Line one\n\nLine two " + "word ".repeat(60) });
  assert.ok(title.startsWith("[Data] "));
  assert.equal(title.includes("\n"), false);
  assert.ok(title.length <= 120);
  assert.match(buildIssueTitle({ type: "bug", description: "" }), /\[Bug\].*Issue report/);
});

test("buildReportText includes type, description, optional email and diagnostics", () => {
  const diagnostics = buildDiagnostics(gameContext, env);
  const text = buildReportText({
    type: "visual",
    description: "The results card overflows on a small phone.",
    email: "player@example.com",
    diagnostics,
  });
  assert.match(text, /\*\*Issue type:\*\* Visual or mobile issue/);
  assert.match(text, /The results card overflows on a small phone\./);
  assert.match(text, /player@example\.com/);
  assert.match(text, /### Diagnostics/);
  assert.match(text, /URL: https:\/\/michaelyao88\.github\.io\/rankrillion\/\?d=2026-12-24/);
  assert.doesNotMatch(text, /mailto:/i);

  const noEmail = buildReportText({ type: "bug", description: "Crashes", diagnostics });
  assert.match(noEmail, /Crashes/);
  assert.doesNotMatch(noEmail, /Contact email/);
});

test("buildGitHubIssueUrl encodes title, body and labels as a prefilled issue", () => {
  const url = buildGitHubIssueUrl({
    title: "[Bug] It's broken & weird?",
    body: "Line 1\nLine 2 with #hash, +plus, 100% & emoji 🧭",
    labels: ["bug", "report"],
  });
  assert.ok(url.startsWith(`https://github.com/${REPORT_REPO}/issues/new?`));
  const parsed = new URL(url);
  assert.equal(parsed.pathname, `/MichaelYao88/rankrillion/issues/new`);
  assert.equal(parsed.searchParams.get("title"), "[Bug] It's broken & weird?");
  assert.equal(parsed.searchParams.get("body"), "Line 1\nLine 2 with #hash, +plus, 100% & emoji 🧭");
  assert.equal(parsed.searchParams.get("labels"), "bug,report");
  assert.equal(url.includes("mailto:"), false);
});

test("buildGitHubIssueUrl omits empty labels and clamps oversized bodies", () => {
  const noLabel = buildGitHubIssueUrl({ title: "T", body: "B", labels: "" });
  assert.equal(new URL(noLabel).searchParams.has("labels"), false);

  const huge = "x".repeat(MAX_ENCODED_BODY + 500);
  const url = buildGitHubIssueUrl({ title: "T", body: huge, labels: "bug", maxEncodedBody: MAX_ENCODED_BODY });
  const bodyParam = url.split("&body=")[1].split("&labels=")[0];
  assert.ok(bodyParam.length <= MAX_ENCODED_BODY);
  assert.match(decodeURIComponent(bodyParam), /truncated to fit GitHub/);
});

test("createReportPayload truncates a long description for GitHub but keeps Copy report complete", () => {
  const description = "错".repeat(DESCRIPTION_MAX);
  assert.equal(description.length, DESCRIPTION_MAX);
  const input = {
    type: "data",
    description,
    email: "player@example.com",
  };
  const payload = createReportPayload({ input, context: gameContext, env });
  assert.equal(payload.validation.valid, true);
  assert.equal(payload.descriptionTruncated, true);
  assert.ok(encoded(payload.body) <= MAX_ENCODED_BODY);
  assert.match(payload.body, /description truncated to fit GitHub/);
  assert.match(payload.body, /URL: https:\/\/michaelyao88\.github\.io\/rankrillion/);
  assert.match(payload.body, /Round: 3 of 7/);
  assert.ok(payload.copyText.includes(description));
  assert.equal(payload.copyText.includes("description truncated to fit GitHub"), false);

  const parsed = new URL(payload.url);
  assert.equal(parsed.searchParams.get("title"), payload.title);
  assert.equal(parsed.searchParams.get("body"), payload.body);
  assert.equal(parsed.searchParams.get("labels"), payload.labels);
  assert.ok(encoded(payload.body) <= MAX_ENCODED_BODY);
  assert.ok(payload.url.length < 7000);
  assert.match(payload.url, /^https:\/\/github\.com\/MichaelYao88\/rankrillion\/issues\/new\?/);
});

test("createReportPayload handles short descriptions without truncation", () => {
  const payload = createReportPayload({
    input: { type: "bug", description: "The reveal list is blank.", email: "" },
    context: { page: "about", phase: "intro" },
    env,
  });
  assert.equal(payload.validation.valid, true);
  assert.equal(payload.descriptionTruncated, false);
  assert.equal(payload.labels, "bug");
  assert.match(payload.url, /labels=bug/);
  assert.equal(new URL(payload.url).searchParams.get("body"), payload.body);
});

test("createReportPayload keeps URL valid and bounded even for an oversized user agent", () => {
  const payload = createReportPayload({
    input: { type: "visual", description: "Layout issue" },
    context: gameContext,
    env: { ...env, userAgent: "Agent ".repeat(5000) },
  });
  assert.ok(encoded(payload.body) <= MAX_ENCODED_BODY);
  assert.equal(payload.descriptionTruncated, true);
  const parsed = new URL(payload.url);
  assert.equal(parsed.searchParams.get("body"), payload.body);
});

test("createReportPayload does not invent a mailto address", () => {
  const payload = createReportPayload({
    input: { type: "other", description: "Something looks off" },
    context: {},
    env,
  });
  for (const text of [payload.url, payload.copyText, payload.body]) {
    assert.doesNotMatch(text, /mailto:/i);
    assert.doesNotMatch(text, /@rankrillion/i);
  }
});

test("copyTextToClipboard uses the async clipboard when available", async () => {
  const writes = [];
  const ok = await copyTextToClipboard("hello", {
    navigator: { clipboard: { writeText: async text => { writes.push(text); } } },
    document: null,
  });
  assert.equal(ok, true);
  assert.deepEqual(writes, ["hello"]);
});

test("copyTextToClipboard falls back to a selected textarea and execCommand", async () => {
  const log = [];
  const ta = {
    value: "",
    style: {},
    parentNode: null,
    setAttribute: (name, value) => log.push(["attr", name, value]),
    select: () => log.push(["select"]),
    setSelectionRange: () => log.push(["range"]),
    remove: () => log.push(["remove"]),
  };
  const fakeDoc = {
    body: { appendChild: el => { el.parentNode = fakeDoc.body; log.push(["append", el.value]); } },
    createElement: tag => { log.push(["create", tag]); return ta; },
    execCommand: cmd => { log.push(["exec", cmd]); return true; },
  };
  const ok = await copyTextToClipboard("fallback text", {
    navigator: { clipboard: { writeText: async () => { throw new Error("denied"); } } },
    document: fakeDoc,
  });
  assert.equal(ok, true);
  assert.equal(ta.value, "fallback text");
  assert.ok(log.some(entry => entry[0] === "exec" && entry[1] === "copy"));
  assert.ok(log.some(entry => entry[0] === "remove"));
});

test("copyTextToClipboard returns false when clipboard and fallback fail", async () => {
  const fakeDoc = {
    body: { appendChild: () => {} },
    createElement: () => ({
      value: "", style: {}, parentNode: null,
      setAttribute() {}, select() {}, setSelectionRange() {}, remove() {},
    }),
    execCommand: () => false,
  };
  const ok = await copyTextToClipboard("nope", {
    navigator: { clipboard: { writeText: async () => { throw new Error("denied"); } } },
    document: fakeDoc,
  });
  assert.equal(ok, false);
});

test("all static pages expose menu, footer and mounting script for reporting", () => {
  for (const page of ["index.html", "about.html", "how-to-play.html", "archive.html"]) {
    const html = read(`src/${page}`);
    assert.match(html, /id="siteMenu"[\s\S]*?<button[^>]*class="menu-report"[^>]*data-report-issue[^>]*>Report an issue<\/button>/, page);
    assert.match(html, /<footer class="site-footer">[\s\S]*?<button[^>]*class="footer-link"[^>]*data-report-issue[^>]*>Report an issue<\/button>/, page);
    assert.match(html, /<script type="module" src="\.\/report-issue\.mjs"><\/script>/, page);
    assert.doesNotMatch(html, /mailto:/i, page);
  }
});

test("about Corrections links to the dialog and keeps a plain repo link", () => {
  const html = read("src/about.html");
  assert.match(html, /data-report-issue[^>]*>Open an issue on the repository<\/button>/);
  assert.match(html, /href="https:\/\/github\.com\/MichaelYao88\/rankrillion\/issues\/new"/);
});

test("app.mjs wires results, load-error and context into the report dialog", () => {
  const app = read("src/app.mjs");
  assert.match(app, /import \{ mountReportIssue, APP_VERSION \} from "\.\/report-issue\.mjs"/);
  assert.match(app, /mountReportIssue\(\{ getContext: reportContext, appVersion: APP_VERSION \}\)/);
  assert.match(app, /Something wrong\? Report an issue<\/button>/);
  assert.match(app, /class="btn btn-ghost" data-report-issue>Report an issue<\/button>/);
  assert.match(app, /context\.roundIndex = state\.current \+ 1/);
  assert.match(app, /context\.phase = "load-error"/);
});

test("report styles provide pixel frame, overlay and mobile bottom sheet", () => {
  const css = read("src/styles.css");
  assert.match(css, /\.results-card, \.share-sheet, \.report-sheet/);
  assert.match(css, /\.report-overlay/);
  assert.match(css, /\.report-action-primary/);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*?\.report-overlay \{ padding: 0; place-items: end stretch/);
  assert.match(css, /\.menu-panel \.menu-report/);
  assert.match(css, /\.footer-link/);
});
