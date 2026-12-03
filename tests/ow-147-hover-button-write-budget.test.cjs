"use strict";
/* OW-147 — the hover-reveal button must not be rewritten when nothing about it changed.
 *
 * `syncHoverPanelAvailability()` is not on a timer, but it runs from five different paths: a preference change, a click
 * on the reveal ledge, a held press, a pointer exit, and the rebuild of the reveal edge. On every one of those it wrote
 * NINE properties on `#zen-app-hover-reveal-btn` unconditionally — `title =` with the same string,
 * `setAttribute("aria-pressed", ...)`, `removeAttribute("data-hold-active")` on a button that never had it, and so on.
 *
 * A write that assigns the value already present is still a DOM mutation: it wakes every attribute observer in the
 * window and invalidates style for the node. `#zen-app-hover-reveal-btn` and `@data-active` are two of the targets the
 * owner's feature probe named by number, which is why this is worth a file rather than a comment.
 *
 * The same rule the widgets tray, the panel chrome and ow-144 follow: compare first, write only on a difference.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "extension/panels/interaction/ZentralPanelHover.js"), "utf8");

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log("ok - " + name);
  } catch (error) {
    console.log("not ok - " + name);
    console.log((error && error.stack) || error);
    process.exitCode = 1;
  }
};

function bodyOf(name) {
  const start = SOURCE.indexOf("function " + name + "(");
  assert.ok(start >= 0, "ZentralPanelHover.js no longer defines " + name);
  const after = SOURCE.slice(start);
  const end = after.search(/\n {6}\}\n/);
  return after.slice(0, end > 0 ? end : after.length);
}

test("syncHoverPanelAvailability compares before it writes", () => {
  const body = bodyOf("syncHoverPanelAvailability");
  // Every write to the reveal button must be preceded by a comparison of that same property.
  const comparisons = [
    [/btn\.hidden !== wantHidden/, "hidden"],
    [/btn\.title !== title/, "title"],
    [/btn\.getAttribute\("aria-label"\) !== title/, "aria-label"],
    [/btn\.hasAttribute\("data-hold-active"\)/, "data-hold-active"],
    [/btn\.getAttribute\("data-active"\) !== active/, "data-active"],
    [/btn\.getAttribute\("aria-pressed"\) !== active/, "aria-pressed"],
    [/btn\.getAttribute\("data-once-hidden"\) !== once/, "data-once-hidden"],
  ];
  for (const [pattern, what] of comparisons)
    assert.match(body, pattern, "the write to " + what + " is compared first");
});

test("no unguarded assignment survives on the button", () => {
  const body = bodyOf("syncHoverPanelAvailability");
  const lines = body.split("\n").filter((line) => {
    const t = line.trim();
    if (!t || t.startsWith("//") || t.startsWith("*")) return false;
    return /btn\.(title|hidden|disabled|textContent)\s*=|btn\.setAttribute\(|btn\.removeAttribute\(/.test(t);
  });
  for (const line of lines) {
    const guarded =
      /!==|===|hasAttribute|if \(btn\.disabled\)/.test(line) ||
      // The declaration of the value compared on the next write is not itself a write.
      /^\s*const /.test(line);
    assert.ok(guarded, "unguarded write on the reveal button: " + line.trim());
  }
});

test("the stale duplicate aria-pressed write is gone", () => {
  // It read `btn.dataset.active`, a copy of the value the sync had just written, so it was a second unguarded write per
  // call that could also report a stale state.
  assert.doesNotMatch(SOURCE, /btn\.setAttribute\("aria-pressed", btn\.dataset\.active\)/);
});

test("the button is still driven by the real preference", () => {
  const body = bodyOf("syncHoverPanelAvailability");
  assert.match(body, /HIDE_HOVER_REVEAL_BTN/, "hidden follows its preference");
  assert.match(body, /const active = autohideEnabled \? "true" : "false"/, "active follows the autohide pref");
  assert.match(body, /toggleAttribute\(\s*"bgalazka-hover-panel-enabled"/, "and the root marker is still set");
});

console.log(`\now-147-hover-button-write-budget (${passed} passed)`);
