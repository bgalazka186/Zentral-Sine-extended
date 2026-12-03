"use strict";
/* The hover-reveal strip is the invisible target that brings an autohidden panel back from the window edge.
 *
 * It is anchored to the window edge, so its height must be the height the panel really occupies. The owner reported a
 * case where that was untrue: a panel dragged far from the page (a small floating card, in a window that also pushes
 * the page for the sidebar) left the strip over a spot with no panel behind it, where it swallowed hovers meant for
 * the page. The strip now follows the panel whenever the panel is open, has a real height, and either stands above or
 * below the page box or covers most of the window -- the shapes "docked at an edge, away from the page" takes. While
 * the panel does overlap the page (a floating card in the middle of it), the page box stays the authority.
 *
 * The rule is cut out of the real source and evaluated as a function, so this test states the rule rather than a
 * regex of it. A live check is still the only way to see the strip, and tools/console/doctor.js reports the panel.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "extension/panels/interaction/ZentralPanelHover.js"), "utf8");
let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

// The rule exactly as the source writes it, plus the three names it reads from the surrounding scope.
const FROM = SOURCE.indexOf("        const panelForStrip = document.getElementById(\"zen-app-panel-root\");");
const TO = SOURCE.indexOf("        if (panelAtEdge) {", FROM);
assert.ok(FROM > 0 && TO > FROM, "the strip's panel rule is where this test cuts it");
const RULE = SOURCE.slice(FROM, TO);

function decide(panelBox, pageBox, windowHeight, { open = true } = {}) {
  // Only the right-hand side of the two declarations is replaced, so the rule's own text -- the three conditions the
  // assertions are about -- is the text under test. A rename in the source fails the marker assertion below rather
  // than silently checking nothing.
  const rendered = RULE
    .replace(/const panelBox = panelForStrip[\s\S]*?: null;/, `const panelBox = ${open ? "PANEL" : "null"};`)
    .replace('const panelForStrip = document.getElementById("zen-app-panel-root");',
             `const panelForStrip = ${open ? "{ getBoundingClientRect: () => PANEL, hasAttribute: () => true }" : "null"};`);
  assert.match(rendered, /const panelBox = (PANEL|null);/, "the panel box declaration is where this test cuts it");
  assert.doesNotMatch(rendered, /panelForStrip\?\.hasAttribute/, "the real declaration was replaced, not kept beside the fake");
  const fn = new Function("document", "box", "window", "PANEL", rendered + "\nreturn Boolean(panelAtEdge);");
  return fn(
    { getElementById: () => null },                              // the fake panel comes in as PANEL
    { getBoundingClientRect: () => pageBox },
    { innerHeight: windowHeight },
    panelBox,
  );
}

const PAGE = { top: 40, bottom: 1000 };

test("an open panel that stands above the page gets the strip", () => {
  // The page starts below it: a docked bar in a window that also pushes the page down.
  assert.equal(decide({ top: 0, bottom: 200, height: 200 }, { top: 240, bottom: 1200 }, 1400), true);
});
test("an open panel below the page gets it too", () => {
  assert.equal(decide({ top: 1010, bottom: 1200, height: 190 }, { top: 40, bottom: 1000 }, 1400), true);
});
test("a panel covering most of the window keeps the strip, so a full-height dock still reveals", () => {
  assert.equal(decide({ top: 0, bottom: 1000, height: 1000 }, PAGE, 1040), true);
});
test("a floating card in the middle of the page does not take the strip from the page box", () => {
  assert.equal(decide({ top: 300, bottom: 500, height: 200 }, PAGE, 1040), false,
    "overlapping the page: the page box stays the authority");
});
test("a closed or zero-height panel never takes it", () => {
  assert.equal(decide({ top: 0, bottom: 0, height: 0 }, PAGE, 1040), false);
  assert.equal(decide({ top: 0, bottom: 200, height: 200 }, PAGE, 1040, { open: false }), false,
    "nothing open, nothing to follow");
});
test("the strip it writes is clamped to the window, and it writes both numbers", () => {
  const body = SOURCE.slice(TO, SOURCE.indexOf("return;", TO));
  assert.match(body, /Math\.max\(0, panelBox\.top\)/);
  assert.match(body, /Math\.min\(window\.innerHeight, panelBox\.bottom\)/);
  assert.match(body, /edge\.style\.height/, "the height, not only the top: a strip that is one line tall is no target");
  assert.match(body, /edge\.style\.top/);
});

console.log(`\npanel-reveal-strip-follows-panel (${passed} passed)`);
