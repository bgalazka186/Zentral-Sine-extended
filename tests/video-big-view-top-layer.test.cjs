"use strict";
/* VQ-3b.1 (owner report, 2026-12-05): "the embedded video especially big view of it is connected in many places to
 * primary zentral web panel; it can react to things like semi transparency when unfocused, reloads etc."
 *
 * The connection is physical, not a design choice: `playWatch()` creates the card with `box.after(watchCard)`, where
 * `box` is `#zentral-video-preview` inside the Zen sidebar. The card is therefore a child of the sidebar element in
 * the browser window's own document, and the `<browser>` inside it renders inside that document's stacking and
 * painting context. Any selector that reaches the sidebar — a translucency rule that dims an unfocused window, a
 * `filter` or `transform` on an ancestor, an `opacity` transition on a panel while it slides — reaches the video.
 * `ZentralPanels.css:324-327` and `ZentralBrowserIntegrations.css:680` do exactly that to Zentral's own panels.
 *
 * VQ-3b.1 keeps the card where it is (no DOM move, so the queue's lease, the observer and the geometry code are
 * unchanged) and puts the CARD's own surface into the browser's top layer while it is enlarged. A top-layer element
 * is rendered in the top layer's own stacking context: no ancestor `opacity`, `filter` or `transform` applies to it.
 * `overflow:hidden` on `.zvp-queue-stage` cannot clip it either -- the browser's own viewport is the picture now.
 *
 * Asserted: the attribute is set when the card enlarges and cleared on the way back; `showPopover`/`hidePopover` are
 * used and their absence is a graceful no-op (the attribute alone still gives the top layer in Zen); a failed
 * `showPopover` never breaks the big view; the CSS gives the surface per-property neutrality (so an ancestor that
 * *does* reach it cannot make it semi-transparent) and contains no rule that hides the card while it is a popover.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const file = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.css"), "utf8");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function slice(from, to) {
  const a = file.indexOf(from);
  assert.ok(a > 0, "found " + from);
  const b = file.indexOf(to, a);
  assert.ok(b > a, to + " follows " + from);
  return file.slice(a, b);
}

// The card's own top-layer helpers, plus setQueueBig, in one context: the helpers are what setQueueBig calls.
function world({ popover = true } = {}) {
  const helpers = slice("        // VQ-3b.1", "        function setQueueBig(on) {");
  // Anchored at the next top-level function, not at a comment: a comment added above setQueueBig moved the end once
  // already in this file's sibling tests.
  const setBig = slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {");
  const card = {
    attrs: new Map(),
    setAttribute(n, v) { this.attrs.set(n, String(v)); },
    getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; },
    hasAttribute(n) { return this.attrs.has(n); },
    toggleAttribute(n, on) { if (on) this.attrs.set(n, ""); else this.attrs.delete(n); },
    removeAttribute(n) { this.attrs.delete(n); },
    matches(sel) { return sel === ":popover-open" ? !!this._pop : false; },
    focus() {},
    _pop: false,
    showPopover() { this._pop = true; this.popoverShown = (this.popoverShown || 0) + 1; },
    hidePopover() { this._pop = false; this.popoverHidden = (this.popoverHidden || 0) + 1; },
  };
  if (!popover) { delete card.showPopover; delete card.hidePopover; }
  const warnings = [];
  const scope = {
    watchCard: card,
    disposed: false,
    console: { warn: (...a) => warnings.push(a.join(" ")), log() {} },
    t: (s) => s,
    watchBrowser: null,
    watchControls: () => {},
    enterBigPreview: () => false,
    leaveBigPreview: () => false,
    queueBigRestore() {}, applyQueueBigRect() {}, applyQueueZoom() {},
    syncBigAvailability() {},
    playQueue: { close() {} },
    setTimeout, clearTimeout, JSON, Math, String, Number, Object,
  };
  const api = vm.runInNewContext(
    helpers + "\n" + setBig + "\n({ setQueueBig, queueTopLayer, setQueueTopLayer })", scope);
  return { api, card, warnings };
}

test("VQ-3b.1: enlarging the card puts its surface in the top layer; leaving takes it out", () => {
  const w = world();
  assert.equal(w.api.setQueueBig(true), true);
  assert.equal(w.card.hasAttribute("data-enlarged"), true);
  assert.equal(w.card.getAttribute("popover"), "manual", "the card is a manual popover while enlarged");
  assert.equal(w.card.popoverShown, 1, "and the popover is actually opened, or the attribute is decoration");

  w.api.setQueueBig(false);
  assert.equal(w.card.hasAttribute("data-enlarged"), false);
  assert.equal(w.card.hasAttribute("popover"), false, "the attribute comes off with the big view");
  assert.equal(w.card.popoverHidden, 1);
});

test("VQ-3b.1: the top layer is entered again after a leave, and entering twice does not open twice", () => {
  const w = world();
  w.api.setQueueBig(true);
  w.api.setQueueBig(true);
  assert.equal(w.card.popoverShown, 1, "second enlarge is a no-op, not a second open");
  w.api.setQueueBig(false);
  w.api.setQueueBig(true);
  assert.equal(w.card.popoverShown, 2, "a real re-entry opens again");
});

test("VQ-3b.1: no popover API and a refusing showPopover are both survivable", () => {
  const bare = world({ popover: false });
  assert.equal(bare.api.setQueueBig(true), true, "the big view still works without showPopover");
  assert.equal(bare.card.getAttribute("popover"), "manual", "the attribute is set even so (Zen honours it)");
  assert.deepEqual(bare.warnings, [], "and a missing API is not a failure worth a warning");
  bare.api.setQueueBig(false);
  assert.equal(bare.card.hasAttribute("popover"), false);

  const throwing = world();
  throwing.card.showPopover = () => { throw new Error("already open"); };
  throwing.card.hidePopover = () => { throw new Error("not open"); };
  assert.equal(throwing.api.setQueueBig(true), true, "a throwing showPopover must not break the enlarge");
  assert.equal(throwing.card.hasAttribute("data-enlarged"), true);
  assert.equal(throwing.card.getAttribute("popover"), "manual");
  assert.equal(throwing.api.setQueueBig(false), true);
  assert.equal(throwing.card.hasAttribute("data-enlarged"), false);
  assert.equal(throwing.card.hasAttribute("popover"), false);
});

test("VQ-3b.1: the surface is per-property neutral, so nothing upstream can dim it", () => {
  // `revert` for opacity/filter/transform: the UA value, not `inherit` -- an ancestor cannot pass its value through.
  const rule = css.match(/#zentral-video-watch-queue\[data-enlarged\]\[\s*popover[^{]*\{([^}]*)\}/);
  assert.ok(rule, "there is a rule for the enlarged card while it is a popover");
  const body = rule[1];
  assert.match(body, /opacity:\s*revert\b/, "opacity reverts to the UA value (1), never inherit");
  assert.match(body, /filter:\s*revert\b/, "so does filter");
  assert.match(body, /transform:\s*revert\b/, "and transform");
  assert.doesNotMatch(body, /opacity:\s*inherit|filter:\s*inherit|transform:\s*inherit/, "inherit is the bug");
});

test("VQ-3b.1: nothing hides the card while it is a popover, and the top layer does not move the window", () => {
  // A popover that is `display:none !important` or `visibility:hidden` by a later rule is invisible even though the
  // attribute is right; and a `margin:auto` from the UA's popover rule would re-centre a dragged window.
  const blocks = css.match(/#zentral-video-watch-queue[^{]*\[?popover[^{]*\{[^}]*\}/g) || [];
  assert.ok(blocks.length > 0, "the popover rules are found");
  for (const block of blocks) {
    assert.doesNotMatch(block, /display:\s*none|visibility:\s*hidden/, "never hidden: " + block.slice(0, 60));
  }
  const popoverRule = css.match(/#zentral-video-watch-queue\[data-enlarged\]\[\s*popover[^{]*\{([^}]*)\}/)[1];
  assert.match(popoverRule, /margin:\s*0/, "the UA's popover margin is cancelled, so geometry stays ours");
  assert.match(popoverRule, /inset:\s*auto/, "and its inset:0, or right/bottom would fight the dragged left/top");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) { await fn(); passed += 1; console.log("ok -", name); }
  console.log("\nvideo-big-view-top-layer (" + passed + " passed)");
})().catch((error) => { console.error(error); process.exit(1); });
