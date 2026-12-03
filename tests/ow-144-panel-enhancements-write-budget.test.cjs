"use strict";
/* OW-144 — the floating-panel chrome must not write on every frame.
 *
 * The owner's feature probe caught `panel-enhancements` suspended reading 186 % of a core, 84.9 % main thread, with
 * `@bgalazka-tab-panel-launcher` at 196 writes in 12 s, and the browser process growing 3579 -> 3911 -> 4402 MB across
 * the three passes. `syncControls()` runs from the coalesced requestAnimationFrame of the panel enhancement, and it did
 * every one of these on every frame:
 *
 *   - four `document.getElementById(...)` calls and up to four `remove()` calls, for legacy controls that are retired
 *     once and never come back;
 *   - `classList.add` on the move button, a `title =` and a `setAttribute("aria-label")` with the same string;
 *   - `classList.toggle`, `aria-disabled`, `hidden`, `title` and `aria-label` on the dual-view button;
 *   - `pin.title = ...` on the pinned button.
 *
 * None of those is a state change. A write that assigns the value already present is still a DOM mutation: it wakes
 * every observer in the window and invalidates style for the node. The rule is the same one `ow-134` proves for the
 * widgets tray and `boost-widget-look` proves for the card: compare first, write only on a difference.
 *
 * This file reads the real source and decides two things: that the always-running function contains no unguarded write,
 * and that the retirement of the legacy controls is a one-time act rather than a per-frame query.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "extension/panels/floating/ZentralPanelEnhancements.js"), "utf8");

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log("ok - " + name);
  } catch (error) {
    console.log("not ok - " + name);
    console.log(error && error.stack || error);
    process.exitCode = 1;
  }
};

// The body of a named function, from its declaration to the next function at the same indent.
function bodyOf(name) {
  const start = SOURCE.indexOf("function " + name + "(");
  assert.ok(start >= 0, "ZentralPanelEnhancements.js no longer defines " + name);
  const after = SOURCE.slice(start);
  const end = after.search(/\n {6}\}\n/);
  return after.slice(0, end > 0 ? end : after.length);
}

test("syncControls writes only on a difference", () => {
  const body = bodyOf("syncControls");
  // A write is considered guarded when it is on a line that compares first, or when the statement immediately above it
  // (skipping comments) is an `if (...)` whose condition compares. That covers both `if (a.x !== b) a.x = b` and the
  // multi-line form the class toggle uses. A node's own construction ("if (!marker) { ... }") is never a repaint.
  const WRITE = /(\.title\s*=|(\.setAttribute\(|classList\.(add|toggle)\(|\.hidden\s*=))/;
  const lines = body.split("\n");
  const unguarded = [];
  let inCreation = 0;
  let depth = 0;
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    const opens = (line.match(/\{/g) || []).length;
    const closes = (line.match(/\}/g) || []).length;
    if (/^if \(![A-Za-z]+\) \{$/.test(trimmed)) inCreation = depth + 1;
    depth += opens - closes;
    if (inCreation && depth < inCreation) inCreation = 0;
    if (!WRITE.test(trimmed) || trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    if (inCreation) return;
    if (/!==|===|\.contains\(|if \(!/.test(trimmed)) return;
    // The guard may be the statement above (`if (...)` ending in `{` or a trailing call).
    for (let back = index - 1; back >= 0 && back > index - 3; back--) {
      const previous = lines[back].trim();
      if (!previous || previous.startsWith("//")) continue;
      if (/^if \(.*(!==|===|\.contains\()/.test(previous) || /!==|===/.test(previous)) return;
      break;
    }
    unguarded.push(trimmed);
  });
  assert.deepEqual(unguarded, [], "syncControls writes without comparing first: " + JSON.stringify(unguarded));
});

test("the legacy controls are retired once, not looked up on every frame", () => {
  const body = bodyOf("syncControls");
  const removals = body.match(/getElementById\([^)]*\)\?\.remove\(\)/g) || [];
  assert.ok(removals.length <= 1, "four per-frame removals are back: " + removals.join(", "));
  assert.match(body, /if \(!retiredLegacyControls\) \{/, "the retirement is guarded by a one-time flag");
  assert.match(SOURCE, /let retiredLegacyControls = false;/, "and the flag exists in the instance state");
  // The four ids are still retired, together, inside the guard.
  const guard = body.slice(body.indexOf("if (!retiredLegacyControls) {"));
  for (const id of ["zentral-mobile-btn", "zentral-save-url-btn", "zentral-detach-btn", "zentral-move-btn"])
    assert.ok(guard.includes(id), "the retired control " + id + " is still retired");
});

test("the same rule holds for the pill and marker writes around it", () => {
  const body = bodyOf("syncControls");
  // The disabled marker is created once and then only its flag is set, and `hidden` is compared.
  assert.match(body, /if \(!marker\) \{/, "the marker is still created only when missing");
  assert.match(body, /marker\.hidden !== !unavailable/, "the marker's hidden state is compared");
  assert.match(body, /push\.classList\.contains\("zentral-unavailable"\) !== unavailable/, "the class is compared");
});

console.log(`\now-144-panel-enhancements-write-budget (${passed} passed)`);
