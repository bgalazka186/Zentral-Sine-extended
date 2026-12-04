"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
/* Keeps z-heights_map.md honest and guards the stacking order that has already caused bugs:
 * panels vs RSS card vs Big Preview vs notes vs settings. */
const assert = require("node:assert/strict"),
  cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, "..");
const { rows } = require("../tools/build-z-map.cjs");
const find = (file, re) => {
  const r = rows.filter((x) => x.file.endsWith(file) && re.test(x.where));
  assert.ok(r.length, `z-index not found: ${file} ${re}`);
  return Math.max(...r.map((x) => x.value));
};
const settings = find("extension/settings/styles/ZentralSettingsFoundation.css", /zentral-settings-modal/);
const rss = find("additional/rss/ZentralRssDisplay.css", /bgalazka-rss-card/);
const notes = find("additional/notes/ZentralNotes.css", /data-host="float"/);
// TWO enlarged surfaces, two numbers: the clone (a popover, fallback 2147483643) and the queue
// card (a plain fixed window, 2147483644). The card's used to be 10000, which lost to every
// panel, the Notes sheet and the RSS card -- "z-height is too low, it is easily obscured".
const big = find("additional/video/ZentralVideoPreview.css", /zentral-video-preview.*data-enlarged/);
const queueBig = find("additional/video/ZentralVideoPreview.css", /zentral-video-watch-queue\[data-enlarged\]/);
const panelRoot = find("zentral/apps/styles/ZentralAppsInjected.css", /zen-app-panel-root/);
const edge = find("extension/appearance/ZentralAppearance.css", /reveal-edge/);
const pillShield = find("extension/panels/floating/ZentralFloatingPanels.css", /drag-shield/);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("z-heights_map.md is up to date", () => {
  cp.execFileSync(process.execPath, [path.join(root, "tools/build-z-map.cjs"), "--check"], { stdio: "pipe" });
});
// OW-79: the generated language registry must match the i18n/ directory, or a new language silently misses the menu.
test("the i18n registry is up to date", () => {
  cp.execFileSync(process.execPath, [path.join(root, "tools/build-languages.cjs"), "--check"], { stdio: "pipe" });
});
test("normal layers: settings > RSS card > Notes card > Big Preview fallback > panel parts", () => {
  assert.ok(settings > rss, "settings window above RSS card");
  assert.ok(rss > notes && notes > big, "RSS card > Notes card > Big Preview");
  assert.ok(big > pillShield && pillShield >= edge && edge > panelRoot, "Big Preview > pill/edge helpers > panel root");
});
test("the queue's big window sits above every panel and below the two cards it must defer to", () => {
  assert.ok(queueBig > panelRoot, "above the panel root (" + panelRoot + ")");
  assert.ok(queueBig > pillShield && queueBig > edge, "above the pill/edge helpers");
  assert.ok(queueBig < notes, "below the Notes floating card, which can be focused over it");
  assert.ok(queueBig < rss, "and below the RSS card");
  // The clone's own fallback must stay under the card: two windows, one order.
  assert.equal(queueBig, big + 1, "the card is exactly one step above the clone's fallback layer");
});
test("RSS, Notes, and Agenda hover cards share the top-layer popover engine that re-enters on every show", () => {
  const engine = fs.readFileSync(path.join(root, "loader/ZentralRuntime.js"), "utf8");
  assert.match(engine, /function createSidebarHoverCard\(/);
  assert.match(engine, /setAttribute\("popover", "manual"\)/);
  assert.match(engine, /c\.hidden = false;\s*\n?\s*raiseCard\(c\);/, "raised right after it becomes visible");
  assert.match(engine, /c\.hidePopover\?\.\(\);[\s\S]{0,120}c\.showPopover\(\);/, "hide+show moves it above earlier popovers");
  assert.match(engine, /dropCard\(node\)/, "leaves the top layer when hidden");
  const rssJs = fs.readFileSync(path.join(root, "additional/rss/ZentralRssDisplay.uc.js"), "utf8");
  const notesJs = readNotesSource();
  assert.match(rssJs, /createSidebarHoverCard/, "RSS uses the shared hover card engine");
  assert.match(notesJs, /createSidebarHoverCard/, "Notes & Agenda use the shared hover card engine");
  for (const cssFile of ["additional/rss/ZentralRssDisplay.css", "additional/notes/ZentralNotes.css"]) {
    const css = fs.readFileSync(path.join(root, cssFile), "utf8");
    for (const reset of [/inset:\s*auto/, /margin:\s*0/, /height:\s*auto/])
      assert.match(css, reset, cssFile + " resets popover default: " + reset);
  }
});
test("Big Preview is the other top-layer user (so ordering depends on show time)", () => {
  const js = fs.readFileSync(path.join(root, "additional/video/controllers/ZentralVideoEnlarge.js"), "utf8");
  assert.match(js, /setAttribute\("popover", "manual"\)/);
  assert.match(js, /showPopover\(\)/);
});
console.log(`\n${passed} z-height tests passed`);
