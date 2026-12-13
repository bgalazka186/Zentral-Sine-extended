'use strict';
/* VQ-1.25: "keyboard ownership never works from the pointer. `queueOwnsKeys` decides by `event.clientX/clientY`, but a
 * KeyboardEvent has no coordinates, so that branch always falls into the 'synthetic press' case and returns true only in
 * the enlarged view. In the sidebar, Space and arrows work only while focus is inside the card, not when the pointer is
 * over the picture as the comment promises."
 *
 * That is exactly right, and the tree says so: `queueOwnsKeys(event)` read `event.clientX`, which for a real `keydown` is
 * `undefined`, so the stage rectangle test could never run. The only surviving route was `document.activeElement` inside
 * the card, and the narrow enlarged-view fallback.
 *
 * THE FIX has to answer "is the owner working with the card?" from state, not from a key event's imaginary coordinates:
 *
 *   focus     `document.activeElement` is the card or inside it            (the route that already worked)
 *   hover     the last pointer position seen was over the card's stage     (the route the comment promised)
 *   enlarged  the big view owns the keys whatever the pointer is doing     (as before)
 *
 * HOVER IS TRACKED, NOT QUERIED. `:hover` looks like the answer and is not one here: the embed is a `<browser>`, so while
 * the pointer is over the picture the outer document's hover chain stops at the element boundary, and a `keydown` has no
 * coordinates to re-derive anything from. One capture-phase `pointermove` remembers the last inner coordinates and the
 * rule reads that. The listener exists only while the card does (`playQueueOff`), which is what keeps this from being a
 * window-wide cost.
 *
 * The second half of the row is the one that bites in practice: ← → must not seek while the focused control is a slider
 * or a list, because those use the same keys. That is a separate gate, decided from the event target, and it is tested
 * here too.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const preview = fs.readFileSync(path.join(__dirname, "..", "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");

function lift(source, marker) {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, "marker not found: " + marker);
  let depth = 0, began = false, end = -1;
  for (let i = at; i < source.length; i += 1) {
    if (source[i] === "{") { depth += 1; began = true; }
    else if (source[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  return source.slice(at, end);
}
function test(name, fn) { fn(); console.log("ok -", name); }

/* The card's stage rectangle, in fake window coordinates. */
const STAGE = { left: 100, top: 200, right: 500, bottom: 480 };

function world({ focus = null, pointer = null, enlarged = false, stage = STAGE } = {}) {
  const card = {
    id: "zentral-video-watch-queue",
    hasAttribute: (name) => (name === "data-enlarged" ? enlarged : false),
    contains: (node) => node === card || node === "inside-card",
    querySelector: (selector) => (selector === ".zvp-queue-stage" ? (stage ? { getBoundingClientRect: () => stage } : null) : null),
  };
  const box = { hasAttribute: (name) => (name === "data-enlarged" ? enlarged : false) };
  const scope = {
    watchCard: card,
    box,
    document: { activeElement: focus === "card" ? card : focus === "inside-card" ? "inside-card" : null },
    queuePointer: pointer,
  };
  // The rule as shipped, with the card/box members it reads supplied above. The lifted text is `(event) => {…}`, so the
  // factory RETURNS it -- calling `owns(...)` once yields the rule, and the rule is what an event goes through. (The
  // first version of this helper called the factory per assertion and compared a function to `true`.)
  const rule = new Function("watchCard", "box", "document", "queuePointer",
    lift(preview, "const queueOwnsKeys = (event) => {").replace("const queueOwnsKeys =", "return") + ";")(
    card, box, scope.document, pointer);
  return {
    card,
    owns: (event = {}) => rule(event),
  };
}

// ---- the defect: a key event has no coordinates ---------------------------------------------------
test("VQ-1.25: a coordinate-less keydown over the picture is owned (the bug: it never was)", () => {
  const w = world({ pointer: { x: 300, y: 300 } });
  // The pointer is on the stage; the KEY event has no clientX/clientY at all -- that is a real KeyboardEvent.
  assert.equal(w.owns({ type: "keydown", key: " " }), true,
    "hovering the picture is working with the card, and a key event cannot say so by coordinates");
});

test("VQ-1.25: focus inside the card still owns it, as it did", () => {
  assert.equal(world({ focus: "inside-card" }).owns({ key: " " }), true);
  assert.equal(world({ focus: "card", pointer: null }).owns({ key: " " }), true);
});

test("VQ-1.25: a pointer that is not over the stage does not own the keys", () => {
  assert.equal(world({ pointer: { x: 50, y: 50 } }).owns({ key: " " }), false, "left of the picture");
  assert.equal(world({ pointer: { x: 900, y: 300 } }).owns({ key: " " }), false, "right of it");
  assert.equal(world({ pointer: { x: 300, y: 100 } }).owns({ key: " " }), false, "above it");
  assert.equal(world({ pointer: { x: 300, y: 700 } }).owns({ key: " " }), false, "below it");
  assert.equal(world({ pointer: null }).owns({ key: " " }), false, "no pointer seen, no focus: the window keeps the key");
});

test("VQ-1.25: the edges of the stage belong to the card", () => {
  for (const [x, y] of [[STAGE.left, STAGE.top], [STAGE.right, STAGE.bottom], [STAGE.left, STAGE.bottom]]) {
    assert.equal(world({ pointer: { x, y } }).owns({ key: " " }), true, `edge ${x},${y}`);
  }
});

test("VQ-1.25: the big view owns the keys whatever the pointer does (unchanged)", () => {
  assert.equal(world({ enlarged: true, pointer: null }).owns({ key: " " }), true,
    "the enlarged card is the whole interaction; it does not need a pointer");
});

test("VQ-1.25: a missing stage is not an exception and not an ownership", () => {
  assert.equal(world({ pointer: { x: 300, y: 300 }, stage: null }).owns({ key: " " }), false);
});

test("VQ-1.25: hover is remembered, not queried -- the rule never reads :hover on the stage", () => {
  // `:hover` cannot answer this: over the picture the pointer is inside a `<browser>` and the outer document's hover chain
  // stops at it. The rule must read the remembered pointer, and the module must remember one.
  const rule = lift(preview, "const queueOwnsKeys = (event) => {");
  assert.match(rule, /const at = queuePointer;/, "the rule reads the remembered pointer variable that really exists (it used to call a queuePointerAt() nobody defined)");
  assert.ok(!/:hover/.test(rule), "and never asks the DOM to guess");
  assert.match(preview, /addEventListener\("pointermove", queueTrackPointer/, "one capture-phase pointermove feeds it");
  assert.match(preview, /removeEventListener\("pointermove", queueTrackPointer/, "and it is removed with the card");
});

// ---- the second half of the row: ← → must not steal a slider's keys ------------------------------
test("VQ-1.25: the focused control inside the card keeps its own arrows", () => {
  const gate = (() => {
    const at = preview.indexOf("const queueKeyboardTargetBusy = (target) => {");
    assert.ok(at > 0, "the slider/list gate is a named rule");
    // Same shape: the factory returns the rule, so call it with no arguments and use what comes back.
    return new Function(lift(preview, "const queueKeyboardTargetBusy = (target) => {")
      .replace("const queueKeyboardTargetBusy =", "return") + ";")();
  })();
  const slider = { localName: "input", type: "range", closest: () => null };
  const select = { localName: "select", type: "", closest: () => null };
  const text = { localName: "input", type: "text", closest: () => null };
  const listbox = { localName: "div", type: "", closest: (sel) => (/listbox/.test(sel) ? {} : null) };
  const plain = { localName: "button", type: "", closest: () => null };
  for (const [node, expected, why] of [
    [slider, true, "a range input uses the arrows itself"],
    [select, true, "a select walks its options with them"],
    [text, true, "typing"],
    [listbox, true, "a listbox is navigated with them"],
    [plain, false, "a button has no arrow keys of its own"],
  ]) {
    assert.equal(gate(node), expected, why);
  }
  // And the handler consults it before claiming ← → or Space.
  const onKey = lift(preview, "const onKey = (event) => {");
  const arrowAt = onKey.indexOf('event.key === "ArrowLeft"');
  assert.ok(arrowAt > 0, "the arrow branch exists");
  const before = onKey.slice(0, arrowAt);
  assert.match(before, /queueKeyboardTargetBusy\(event\.target\)/,
    "the gate runs before the arrow branch, not after it");
});

console.log("\n9 keyboard-ownership checks passed");
