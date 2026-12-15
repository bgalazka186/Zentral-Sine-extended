"use strict";
/* Round 9: "the 'continue in video' button does not seem to work". It did not: the ↪ node was
 * built, given a click listener and a title, stored on `deps.box._handoff` -- and never inserted
 * into the control bar. `refreshCard()` then set `.hidden` and a title on a button that was not in
 * the document, so the owner could look for it forever. The same was true of the enlarge (⛶) and
 * find (↻) controls.
 *
 * A button that is not in the tree cannot be pressed. This test reads the controller's build
 * function the way the DOM would: which created buttons are appended to the bar, and which are
 * only stored.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const file = fs.readFileSync(
  path.join(__dirname, "..", "additional", "video", "controllers", "ZentralVideoSidebar.js"),
  "utf8",
);
// The card builder: from the control bar's class to the point where the card is assembled.
const from = file.indexOf('bar.className = "zentral-video-preview-bar";');
const to = file.indexOf("bar.style.cssText =");
assert.ok(from > 0 && to > from, "the card builder is where this test expects it");
const build = file.slice(from, to);

const created = [...build.matchAll(/document\.createElement\("(button|div|span|input)"\)/g)];
assert.ok(created.length > 10, "found the controls: " + created.length);

// Every `const x = document.createElement("button")` name that the bar must contain.
const names = new Set();
// `const handoff=document.createElement("button"); handoff.type=...` on one line, so the name is
// whatever identifier sits left of the call (not just after a `const` keyword).
for (const m of build.matchAll(/(\w+)\s*=\s*document\.createElement\("button"\)/g))
  names.add(m[1]);

// `bar.append(...)` / `bar.append(a)` statements, flattened.
const appended = new Set();
for (const m of build.matchAll(/\bbar\.append\(([\s\S]*?)\);/g))
  for (const word of m[1].split(",")) {
    // `deps.playButton` and `playButton` are the same button.
    const name = word.trim().replace(/^deps\./, "");
    if (/^\w+$/.test(name)) appended.add(name);
  }
// The card box itself also holds a button on purpose: the idle card's resume row is a full-width line above the bar,
// not an icon in it (`deps.box.append(..., resume, bar, ...)`).
for (const m of build.matchAll(/\bdeps\.box\.append\(([\s\S]*?)\);/g))
  for (const word of m[1].split(",")) {
    const name = word.trim();
    if (/^\w+$/.test(name)) appended.add(name);
  }
// Buttons the builder puts into an array on purpose and `arrangeControls()` inserts on the
// picture (or back into the bar): the ±10 s strips.
for (const m of build.matchAll(/(\w+)\.push\(button\)/g)) names.delete("button");

// Buttons the builder deliberately does not put in the bar on the first pass:
//   playButton / muteButton / next / open are in the bar's first `append`;
//   skip buttons are moved onto the picture or back into the bar by arrangeControls().
const handled = /arrangeControls|deps\.picture\.append\(button\)|deps\.controlBar\.append\(button\)/.test(file);

const missing = [...names].filter((name) => !appended.has(name) && name !== "skipButtons");
assert.deepEqual(
  missing,
  [],
  "created but never appended, so unpressable: " + missing.join(", ") +
  "\nappended: " + [...appended].join(", "),
);
assert.ok(handled, "the re-parenting path still exists");

// The three controls round 9 is about, named, so a rename cannot quietly drop one.
for (const control of ["handoff", "enlarge", "discover"]) {
  assert.ok(names.has(control), control + " is still built");
  assert.ok(appended.has(control), control + " is inserted into the bar (this was the bug)");
}

// And the click path itself: the closing-tab offer is tried first, then the live handoff.
const handoffBlock = file.slice(file.indexOf("deps.box._handoff=handoff"), file.indexOf("deps.box._handoff=handoff") + 1);
assert.ok(/hasClosingOffer\?\.\(\)/.test(file.slice(file.indexOf('const handoff=document.createElement("button")'), file.indexOf("deps.box._handoff=handoff"))),
  "the ↪ press asks about the closing-tab offer before the live one");
assert.ok(handoffBlock.length === 1);

console.log("ok - every control the card builds reaches the bar (" + names.size + " buttons)");
console.log("\nvideo-card-controls (1 passed)");
