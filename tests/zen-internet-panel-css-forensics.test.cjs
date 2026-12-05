"use strict";
/* Zen Internet panel CSS — the forensic report must keep describing THIS tree.
 *
 * `docs/zen-internet-panel-css-forensics.md` answers what the feature was for and what happened to it. Its value is
 * that every claim is checkable: a line reference, a call site, a preference row, an upstream statement. A report that
 * drifts from the code teaches the next reader a tree that does not exist, which is the failure this file prevents. It
 * is the same rule `tests/frame-script-audit.test.cjs` applies to the §10.9 audit.
 *
 * Nothing here changes behaviour and nothing is deleted: the report is diagnosis, and the owner decides the option.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const report = read("docs/zen-internet-panel-css-forensics.md");
const styles = read("extension/panels/styling/ZentralPanelStyles.uc.js");
const panels = read("extension/panels/ZentralPanels.uc.js");
const settings = JSON.parse(read("extension/panels/styling/settings.json"));
const declared = settings.schema; // one flat array of preference rows; categories live in settings.settings
const generated = JSON.parse(read("preferences.json"));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** A citation like `:636-644` or `:766` → the lines it names, with a small window of tolerance. */
const linesAt = (file, from, to = from) => {
  const lines = file.split("\n");
  return lines.slice(Math.max(0, from - 3), to + 2).join("\n");
};
const cites = (line) => report.includes(line);

test("the report is diagnosis only, and names the three hypotheses it decides", () => {
  assert.match(report, /Diagnosis only\. Nothing is deleted, nothing is gated, nothing is fixed/);
  for (const phrase of [
    /\(a\) Bad approach/,
    /\(b\) Abandoned feature/,
    /\(c\) Wrongly marked unused because other parts are not in this repository/,
  ]) assert.match(report, phrase);
  assert.match(report, /Unknown/, "the gaps are named as unknown rather than filled");
});

test("§1 the pipeline it describes is the pipeline in the file", () => {
  // Every stage the table names must exist under the name the table uses.
  for (const fn of ["getZenCssStorage", "matchZenCssFeatures", "buildZenCss"]) {
    assert.match(styles, new RegExp(`function ${fn}\\(`), fn + " exists");
    assert.ok(cites(fn), fn + " is described in the report");
  }
  // The exact keys it says are read.
  const keys = ["styles", "transparentZenSettings", "skipThemingList", "skipForceThemingList",
    "fallbackBackgroundList", "stylesMapping", "userStylesMapping"];
  const block = styles.slice(styles.indexOf("const ZEN_CSS_KEYS = ["), styles.indexOf("];", styles.indexOf("const ZEN_CSS_KEYS = [")));
  for (const key of keys) {
    assert.ok(block.includes(`"${key}"`), key + " is read by the mod");
    assert.ok(report.includes(key), key + " is named by the report");
  }
  // The add-on id is the add-on's real id (checked against the upstream manifest when the report was written).
  assert.match(styles, /ZEN_CSS_EXTENSION_ID = "\{91aa3897-2634-4a8a-9092-279db23a7689\}"/);
  assert.ok(report.includes("{91aa3897-2634-4a8a-9092-279db23a7689}"), "the report names the id it reads");
});

test("§2.2 the line the report calls the whole failure still returns null there", () => {
  assert.match(linesAt(styles, 672), /if \(!manager\?\.loadFrameScript \|\| !manager\?\.sendAsyncMessage\) return null;/);
  assert.ok(cites("`:672` returns `null`"));
  // The four call sites whose early return the report counts — four, not three, not five. Two read the record
  // (`sendZenCss`, `requestZenCssDocument`); two only install the bridge (`updateZenCssBrowser`,
  // `attachZenInternetPanelBrowser`). Each is checked where the report says it is.
  const sites = { 783: /const record = ensureZenCssBridge\(browser\);/, 820: /^\s+ensureZenCssBridge\(browser\);$/m,
    931: /const record = ensureZenCssBridge\(browser, \{ replace: reset \}\);/, 1059: /^\s+ensureZenCssBridge\(browser\);$/m };
  for (const [line, pattern] of Object.entries(sites)) {
    assert.match(linesAt(styles, Number(line)), pattern, "call site at :" + line + " is still a caller");
  }
  assert.ok(cites("all four callers return early"));
  // The silent path must stay silent: no warn on the "no channel" branch, only on a throwing loadFrameScript.
  const body = styles.slice(styles.indexOf("function ensureZenCssBridge(browser"), styles.indexOf("function sendZenCss("));
  assert.equal(/console\.warn/.test(body), true, "a throwing loadFrameScript is still reported");
  assert.equal(/console\.warn[\s\S]*return null;\n      }/.test(body.slice(0, body.indexOf("record.onReady"))), false,
    "the null-for-no-channel branch is before any warning");
});

test("§2.2 the maintenance poll really calls the repair it says it calls", () => {
  assert.match(panels, /if \(ctx\.zenCssEnabled\(\)\) ctx\.repairZenInternetPanelCss\(browsers, false\);/);
  assert.ok(cites("ZentralPanels.uc.js:2409"));
  // And the health check it depends on can never be true without an acknowledged, applied ack.
  const healthy = styles.slice(styles.indexOf("function zenCssBrowserHealthy(browser)"), styles.indexOf("function requestZenCssDocument("));
  for (const guard of ["record.acknowledged", "record.applied", "record.ackWindowId === windowId"]) {
    assert.ok(healthy.includes(guard), "a healthy browser requires " + guard);
  }
});

test("§2.2 the latent retry defect is real, and the report does not pretend to fix it", () => {
  // `retryPanelTask` treats ONLY `false` as "not finished".
  assert.match(panels, /const done = safeCall\(task, "panel task"\) !== false;/);
  // `sendZenCss`'s task returns false after a successful send — the shape the report describes.
  const task = styles.slice(styles.indexOf("ctx.retryPanelTask(record, () => {"), styles.indexOf("async function updateZenCssBrowser("));
  assert.match(task, /sendAsyncMessage\(`\$\{ZEN_CSS_CHANNEL\}:apply`, payload\)/);
  assert.match(task, /\n        return false;\n/, "it returns false after sending");
  assert.match(report, /This is a latent defect of the \*working\*\s+path/, "the report says which path is affected");
  assert.ok(cites("**not fixed here**"), "it does not claim a fix");
});

test("§2.3 the silent 'not ready' returns the report describes", () => {
  assert.match(linesAt(styles, 835), /if \(!source \|\| revision !== zenCssRevision\) return;/);
  assert.match(linesAt(styles, 444), /if \(!extension\?\.policy\?\.active \|\| !extension\.hasPermission\("storage"\)\)/);
  assert.ok(cites("Not ready is not an empty theme"));
});

test("§4(c) is decided on presence: every part it lists is actually in this tree", () => {
  const parts = [
    ["extension/panels/styling/ZentralPanelStyles.uc.js", /function getZenCssStorage\(/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", /function matchZenCssFeatures\(/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", /function buildZenCss\(/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", /function ensureZenCssBridge\(/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", /function zenCssBrowserHealthy\(/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", /function repairVisiblePanelPresentation\(/],
    ["extension/panels/ZentralPanels.uc.js", /ctx\.repairZenInternetPanelCss\(browsers, false\)/],
    ["extension/panels/ZentralPanels.uc.js", /ctx\.attachZenInternetPanelBrowser\(openedBrowser\)/],
    ["extension/panels/secondary-views/ZentralSecondaryViews.uc.js", /ctx\.attachZenInternetPanelBrowser\(browser\)/],
    ["extension/panels/navigation/ZentralPanelToolbar.uc.js", /ctx\.repairVisiblePanelPresentation\(true\)/],
  ];
  for (const [rel, pattern] of parts) assert.match(read(rel), pattern, rel + " carries its part");
  // The preference, its schema row and its generated row exist and agree on the default.
  const row = declared.find((p) => p.property === "zen.workspace.bgalazka.zen_internet_panel_css");
  assert.ok(row, "the panel preference is declared");
  assert.equal(row.defaultValue, false, "off by default, as the report says");
  const generatedRow = (Array.isArray(generated) ? generated : generated.preferences)
    .find((p) => p.property === "zen.workspace.bgalazka.zen_internet_panel_css");
  assert.ok(generatedRow, "and it reaches the generated preferences");
  assert.equal(generatedRow.defaultValue, false);
  assert.ok(settings.settings["zen.workspace.bgalazka.zen_internet_panel_css"], "with an owner row");
});

test("§6 the actor pattern the report points at is the pattern the tree uses", () => {
  const transport = read("additional/video/controllers/ZentralVideoTransport.js");
  assert.match(transport, /ChromeUtils\.registerWindowActor\(deps\.ACTOR, \{[\s\S]{0,120}safeForUntrustedWebProcess: true/);
  assert.match(transport, /currentWindowGlobal[\s\S]{0,160}getActor\(deps\.ACTOR\)/);
  assert.match(read("additional/video/content/ZentralVideoActor.sys.mjs"), /extends JSWindowActorChild/);
  assert.ok(cites("safeForUntrustedWebProcess: true"), "the report names the exact registration it recommends");
});

test("every line reference the report gives still lands on the code it describes", () => {
  // The citations that carry the argument, in the order the report makes them. A moved line cannot silently make the
  // document wrong: the pattern has to be within a few lines of the number the report prints.
  const citations = [
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 437, /async function getZenCssStorage\(/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 337, /const ZEN_CSS_KEYS = \[/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 525, /function matchZenCssFeatures\(host, source\)/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 565, /async function buildZenCss\(host, source\)/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 99, /const ZEN_CSS_FRAME_SOURCE = `\(\(\) => \{/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 589, /@import\\b\|url/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 663, /function ensureZenCssBridge\(browser/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 672, /return null;/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 783, /const record = ensureZenCssBridge\(browser\);/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 809, /return false;/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 819, /if \(!windowId\) \{/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 859, /function zenCssBrowserHealthy\(browser\)/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 1039, /Firefox can keep the same <browser> element/],
    ["extension/panels/ZentralPanels.uc.js", 2409, /ctx\.repairZenInternetPanelCss\(browsers, false\)/],
    ["extension/panels/ZentralPanels.uc.js", 262, /safeCall\(job\.task, "panel retry"\) !== false/],
    ["extension/panels/ZentralPanels.uc.js", 284, /safeCall\(task, "panel task"\) !== false/],
    ["extension/panels/ZentralPanels.uc.js", 2547, /ctx\.attachZenInternetPanelBrowser\(openedBrowser\)/],
    ["extension/panels/secondary-views/ZentralSecondaryViews.uc.js", 196, /ctx\.attachZenInternetPanelBrowser\(browser\)/],
    ["extension/panels/navigation/ZentralPanelToolbar.uc.js", 826, /ctx\.repairVisiblePanelPresentation\(true\)/],
    ["extension/panels/navigation/ZentralPanelToolbar.uc.js", 798, /Triple View style repair/],
    ["extension/panels/ZentralPanels.css", 57, /PANEL OPACITY/],
    ["additional/boost/ZentralBoost.uc.js", 2633, /allow_transparent_browser/],
    ["extension/panels/browsers/ZentralBrowserIntegrations.uc.js", 94, /getPanelUserContextId/],
  ];
  for (const [rel, line, pattern] of citations) {
    assert.match(linesAt(read(rel), line), pattern, rel + " around line " + line + " still says what the report cites");
  }
});

test("§5 the probe the report tells the owner to run exists, is read-only, and asks for the same facts", () => {
  const probe = read("tools/console/zen-css-probe.js");
  assert.ok(cites("tools/console/zen-css-probe.js"), "the report names the file");
  for (const asked of [
    "zen.workspace.bgalazka.zen_internet_panel_css",
    "{91aa3897-2634-4a8a-9092-279db23a7689}",
    "messageManager",
    "zeninternet-styles",
    "zentral-zen-internet-styles",
  ]) {
    assert.ok(probe.includes(asked), "the probe asks for " + asked);
    assert.ok(report.includes(asked), "the report explains " + asked);
  }
  // The phase-0 capabilities the 12.1 record needs, including the one that decides whether an actor can reach a panel.
  for (const asked of ["registerWindowActor", "unregisterWindowActor", "currentWindowGlobal", "getActor", "phase0"]) {
    assert.ok(probe.includes(asked), "the probe measures " + asked);
  }
  // Read-only: no setter, no storage write, no loadFrameScript, no pref change.
  for (const forbidden of [
    /\.setBoolPref\(/, /\.setCharPref\(/, /storage\.local\.set/, /loadFrameScript\(/,
    /\.setAttribute\(/, /\.remove\(\)/, /sendAsyncMessage\(/,
  ]) assert.equal(forbidden.test(probe), false, "the probe changes nothing: " + forbidden);
  // It does teach the owner how to record the baseline, but only as a second, deliberate step they paste themselves.
  assert.match(probe, /localStorage\.setItem\("zentral\.zenCss\.phase0"/, "the phase-0 baseline is recorded on request");
  assert.equal(/\n\s+localStorage\.setItem/.test(probe), false, "the probe never records it by itself");
  assert.match(probe, /Read-only/, "and says so");
});

console.log(`\nzen-internet-panel-css-forensics (${passed} passed)`);
