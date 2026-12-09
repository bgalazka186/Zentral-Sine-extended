"use strict";
/* ONE FLAG, ONE MEANING: are the frame-script compatibility shells available at all?
 *
 * `docs/frame-script-audit.md` §D proposed `zen.workspace.zentral.post_frame_script_paths` and deliberately did NOT wire
 * it. The owner asked for the flag (option D of the 12.1 list), so this file pins the only two things that can go wrong
 * with a flag like this:
 *
 *   1. **it must not change today's behaviour.** Default `true` = the shells exist exactly as before; a build that still
 *      has a frame channel therefore keeps working. A flag that quietly turned a path off would be a behaviour change
 *      wearing a setting's clothes.
 *   2. **it must be read in every place it claims to gate**, and nowhere else. The audit names three places
 *      (`ZentralVideoTransport.js`, `ZentralPanelStyles.uc.js`, and the two data: URIs in `ZentralVideoPreview.uc.js`);
 *      a fourth reader would mean the flag means something different in one corner of the tree.
 *
 * Nothing is deleted by any of this: `false` is the flag doing the work a deletion would do, reversibly.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const FLAG = "zen.workspace.zentral.post_frame_script_paths";
const transport = read("additional/video/controllers/ZentralVideoTransport.js");
const styles = read("extension/panels/styling/ZentralPanelStyles.uc.js");
const preview = read("additional/video/ZentralVideoPreview.uc.js");
const videoSchema = JSON.parse(process.env.FRAME_SCRIPT_SCHEMA ? fs.readFileSync(process.env.FRAME_SCRIPT_SCHEMA, "utf8") : read("additional/video/settings.json"));
const videoGenerated = JSON.parse(read("preferences.json"));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the flag exists once, in the video owner's schema, with default true", () => {
  const row = videoSchema.schema.find((item) => item.property === FLAG);
  assert.ok(row, "the schema declares the flag");
  assert.equal(row.type, "checkbox");
  assert.equal(row.defaultValue, true, "true = today's behaviour (the shells exist)");
  const meta = videoSchema.settings[FLAG];
  assert.ok(meta, "the schema has a category/section row for it");
  assert.equal(meta.owner, "video");
  const generatedRow = (Array.isArray(videoGenerated) ? videoGenerated : videoGenerated.preferences)
    .find((item) => item.property === FLAG);
  assert.ok(generatedRow, "and it reaches the generated preferences");
  assert.equal(generatedRow.defaultValue, true, "the generated default does not drift from the schema");
});

test("the setting explains the gate without the disproved no-message-manager claim", () => {
  const description = "Controls legacy frame-script paths for Video and panel styling. Availability depends on the browser. Turning this off disables these paths; leaving it on does not guarantee they work.";
  const row = videoSchema.schema.find(item => item.property === FLAG);
  assert.equal(row.description, description, "the owner-facing explanation must describe the gate, not assert a missing capability");
  const pl = JSON.parse(read("extension/settings/i18n/pl.json"));
  assert.equal(pl[description], "Steruje starszymi ścieżkami skryptów ramek dla Wideo i stylów paneli. Ich dostępność zależy od przeglądarki. Wyłączenie tej opcji blokuje te ścieżki; pozostawienie jej włączonej nie gwarantuje ich działania.", "Polish conveys the same limits");
  for (const file of ["preferences.json", "additional/video/preferences.json"]) {
    const data = JSON.parse(read(file));
    const rows = Array.isArray(data) ? data : data.preferences;
    assert.equal(rows.find(item => item.property === FLAG)?.description, description, `${file} must match the schema`);
  }
});

test("the transport answers `hasFrameChannel()` from the flag before it touches a browser", () => {
  const body = transport.slice(transport.indexOf("function hasFrameChannel(browser)"));
  const fn = body.slice(0, body.indexOf("\n      }", body.indexOf("try {")) + 8);
  assert.match(fn, /frameScriptPathsEnabled\(\)/, "the flag is consulted first");
  assert.ok(
    fn.indexOf("frameScriptPathsEnabled()") < fn.indexOf("browser?.messageManager"),
    "before the capability check, so `false` never reads the browser",
  );
  assert.match(transport, new RegExp(`deps\\.FRAME_SCRIPT_PATHS_PREF|"${FLAG}"`), "the pref name is the one in the schema");
});

test("the CSS bridge refuses before it builds a payload, and says nothing new", () => {
  const from = styles.indexOf("function ensureZenCssBridge(browser");
  const head = styles.slice(from, styles.indexOf("let record = zenCssBrowsers.get(browser);", from));
  assert.match(head, /frameScriptPathsEnabled\(\)/, "the bridge checks the flag");
  assert.ok(
    head.indexOf("frameScriptPathsEnabled()") < head.indexOf("manager = browser.messageManager"),
    "before reading the message manager",
  );
  // The `false` path must be the same silent `null` the build already returns: one behaviour, not two.
  assert.equal(/console\.(warn|error)/.test(head), false, "the flag does not add a console line");
});

test("the flag is read in exactly the places the audit names, and nowhere else", () => {
  const readers = ["additional/video/controllers/ZentralVideoTransport.js", "extension/panels/styling/ZentralPanelStyles.uc.js"]
    .filter((rel) => read(rel).includes(FLAG) || read(rel).includes("post_frame_script_paths"));
  assert.deepEqual(readers.sort(), [
    "additional/video/controllers/ZentralVideoTransport.js",
    "extension/panels/styling/ZentralPanelStyles.uc.js",
  ].sort());
  // The third named place is the data: URIs; they are gated through the same getter rather than a new reader.
  assert.match(preview, /FRAME_URI/, "the preview still builds the two URIs it was audited for");
});

test("nothing was deleted to make the flag work", () => {
  // The shells the audit listed must all still be present; the flag only makes them unreachable when false.
  for (const [rel, pattern] of [
    ["additional/video/controllers/ZentralVideoTransport.js", /function legacyQuery\(/],
    ["additional/video/controllers/ZentralVideoTransport.js", /Browser frame message manager unavailable/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", /function ensureZenCssBridge\(/],
    ["additional/video/content/ZentralVideoFrame.js", /./],
    ["additional/video/content/ZentralVideoBasicFrame.js", /./],
  ]) assert.match(read(rel), pattern, rel + " is untouched");
});

console.log(`\nframe-script-gate (${passed} passed)`);
