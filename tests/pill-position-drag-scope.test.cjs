"use strict";
/* P3: dragging the panel pill must not restyle the whole window on every mouse move.
 *
 * `--bgalazka-pill-offset` is read by the pill and by the hover zone beside it. `applyPillPosition()` in
 * extension/panels/geometry/ZentralPanelGeometry.uc.js wrote it on the document element for every `mousemove` of
 * the gesture, and a custom property that changes on the root makes the browser restyle everything that inherits
 * it. Now the gesture writes the offset on the two elements that read it, and the saved value goes back on the
 * root when the gesture ends (the same value `updateCSSVars()` writes from the preference).
 *
 * The module cannot boot here, so the pill block is cut out of the real source and run in a `vm`.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = process.env.PANEL_GEOMETRY_FILE || path.join(__dirname, "..", "extension/panels/geometry/ZentralPanelGeometry.uc.js");
const source = fs.readFileSync(file, "utf8");
const from = source.indexOf("    function clampPillPosition(value) {");
const cleanupLine = "    ctx.registerCleanup(stopPillPositionDrag);";
const at = source.indexOf(cleanupLine, from);
const to = at + cleanupLine.length; // the registration is part of the block: cleanup has to end a gesture
assert.ok(from > 0 && at > from, "the pill block is still where the test cuts it");
const block = source.slice(from, to);

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

const VAR = "--bgalazka-pill-offset";

function makeStyle() {
  const props = new Map();
  return {
    props,
    getPropertyValue: (name) => props.get(name) || "",
    setProperty: (name, value) => props.set(name, String(value)),
    removeProperty: (name) => props.delete(name),
  };
}

function makeWorld({ withPill = true, withHoverZone = true } = {}) {
  const rootStyle = makeStyle();
  const root = { style: rootStyle, attrs: new Map(), setAttribute(n, v) { this.attrs.set(n, v); }, removeAttribute(n) { this.attrs.delete(n); }, hasAttribute(n) { return this.attrs.has(n); } };
  const pill = withPill ? { id: "zen-app-panel-pill", style: makeStyle() } : null;
  const zone = withHoverZone ? { id: "zone", style: makeStyle() } : null;
  const panelRoot = { id: "zen-app-panel-root", getBoundingClientRect: () => ({ height: 400 }) };
  const documentListeners = [];
  const windowListeners = [];
  const document = {
    documentElement: root,
    getElementById: (id) => ({ "zen-app-panel-pill": pill, "zen-app-panel-root": panelRoot })[id] || null,
    querySelectorAll: (selector) => (selector === "#zen-app-panel-root .zen-app-hover-zone" && zone ? [zone] : []),
    addEventListener: (type, fn) => documentListeners.push({ type, fn }),
    removeEventListener: (type, fn) => {
      const index = documentListeners.findIndex((entry) => entry.type === type && entry.fn === fn);
      if (index >= 0) documentListeners.splice(index, 1);
    },
  };
  const window = {
    addEventListener: (type, fn) => windowListeners.push({ type, fn }),
    removeEventListener: (type, fn) => {
      const index = windowListeners.findIndex((entry) => entry.type === type && entry.fn === fn);
      if (index >= 0) windowListeners.splice(index, 1);
    },
  };
  const prefs = new Map();
  const cleanups = [];
  const ctx = {
    getPref: (name, fallback) => (prefs.has(name) ? prefs.get(name) : fallback),
    setPref: (name, value) => prefs.set(name, value),
    registerCleanup: (fn) => cleanups.push(fn),
  };
  // A frame queue the test drives: the gesture writes the pill once per frame, with the last pointer position.
  const frames = [];
  const requestAnimationFrame = (fn) => frames.push(fn) - 1;
  const cancelAnimationFrame = (id) => {
    if (id >= 0 && id < frames.length) frames[id] = null;
  };
  const sandbox = {
    window,
    document,
    ctx,
    requestAnimationFrame,
    cancelAnimationFrame,
    PILL_POSITION_PREF: "zen.workspace.bgalazka.pill_position",
    PILL_POSITION_MIN: -50,
    PILL_POSITION_MAX: 50,
    pillPosDragState: null,
    Math,
    Number,
  };
  const api = vm.runInContext(
    block + "\n;({ applyPillPosition, startPillPositionDrag, onPillPositionDrag, stopPillPositionDrag, clampPillPosition });",
    vm.createContext(sandbox),
    { filename: "ZentralPanelGeometry.pill.js" },
  );
  return {
    api,
    root,
    rootStyle,
    pill,
    zone,
    panelRoot,
    prefs,
    cleanups,
    documentListeners,
    windowListeners,
    move(y) {
      for (const entry of [...documentListeners]) if (entry.type === "mousemove") entry.fn({ clientY: y });
      this.paint();
    },
    // Runs whatever frame the gesture queued (one per frame, not one per event).
    paint() {
      while (frames.length) {
        const fn = frames.shift();
        if (fn) fn();
      }
    },
    queued: () => frames.filter(Boolean).length,
    rootWrites: () => [...rootStyle.props.keys()].filter((name) => name === VAR).length,
  };
}

test("the gesture writes the offset on the pill and the hover zone, never on the document element", () => {
  const w = makeWorld();
  w.api.startPillPositionDrag({ clientY: 200 }, 200, 0);
  assert.equal(w.rootStyle.getPropertyValue(VAR), "", "the document element is left alone");
  assert.equal(w.pill.style.getPropertyValue(VAR), "0%");
  assert.equal(w.zone.style.getPropertyValue(VAR), "0%");
  for (const y of [210, 220, 260, 300]) w.move(y);
  assert.equal(w.rootStyle.getPropertyValue(VAR), "", "still nothing on the document element");
  assert.equal(w.pill.style.getPropertyValue(VAR), "25%", "200 px of 400 px is 25 percent of the panel");
  assert.equal(w.zone.style.getPropertyValue(VAR), "25%");
  assert.equal(w.root.hasAttribute("bgalazka-pill-pos-dragging"), true);
});

test("the fraction is kept during the gesture and the value is clamped", () => {
  const w = makeWorld();
  w.api.startPillPositionDrag({ clientY: 200 }, 200, 0);
  w.move(201);
  assert.equal(w.pill.style.getPropertyValue(VAR), "0.25%", "no rounding to whole percent while dragging");
  w.move(2000);
  assert.equal(w.pill.style.getPropertyValue(VAR), "50%");
  w.move(-2000);
  assert.equal(w.pill.style.getPropertyValue(VAR), "-50%");
});

test("ending the gesture saves the rounded value, puts it on the root and drops the overrides", () => {
  const w = makeWorld();
  w.api.startPillPositionDrag({ clientY: 200 }, 200, 0);
  w.move(260);
  w.api.stopPillPositionDrag();
  assert.equal(w.prefs.get("zen.workspace.bgalazka.pill_position"), 15, "60 px of a 400 px panel is 15 %, saved rounded");
  assert.equal(w.rootStyle.getPropertyValue(VAR), "15%", "the root carries the saved value again");
  assert.equal(w.pill.style.getPropertyValue(VAR), "", "the pill drops its override");
  assert.equal(w.zone.style.getPropertyValue(VAR), "");
  assert.equal(w.root.hasAttribute("bgalazka-pill-pos-dragging"), false);
  assert.deepEqual(w.documentListeners, [], "the move and up listeners are removed");
  assert.deepEqual(w.windowListeners, [], "and the blur listener");
});

test("without a pill or a hover zone the root is the only place the stylesheet can read", () => {
  const w = makeWorld({ withPill: false, withHoverZone: false });
  w.api.startPillPositionDrag({ clientY: 200 }, 200, 0);
  w.move(260);
  assert.equal(w.rootStyle.getPropertyValue(VAR), "15%");
  w.api.stopPillPositionDrag();
  assert.equal(w.rootStyle.getPropertyValue(VAR), "15%");
});

test("with a pill but no hover zone the pill carries the offset", () => {
  const w = makeWorld({ withHoverZone: false });
  w.api.startPillPositionDrag({ clientY: 200 }, 200, 0);
  w.move(220);
  assert.equal(w.pill.style.getPropertyValue(VAR), "5%");
  assert.equal(w.rootStyle.getPropertyValue(VAR), "");
});

test("a move without a gesture, and a panel with no height, change nothing", () => {
  const w = makeWorld();
  w.move(300);
  assert.equal(w.pill.style.getPropertyValue(VAR), "");
  w.api.startPillPositionDrag({ clientY: 200 }, 200, 0);
  w.move(260);
  assert.equal(w.pill.style.getPropertyValue(VAR), "15%");
  // The height is measured once, when the gesture starts: a panel that is somehow reported as having no height
  // afterwards does not move the pill, because nothing measures it again during the drag.
  w.panelRoot.getBoundingClientRect = () => ({ height: 0 });
  w.move(300);
  assert.equal(w.pill.style.getPropertyValue(VAR), "25%", "the height of the gesture is the one it started with");
});

test("cleanup ends a gesture in progress", () => {
  const w = makeWorld();
  w.api.startPillPositionDrag({ clientY: 200 }, 200, 0);
  w.move(260);
  for (const fn of w.cleanups) fn();
  assert.equal(w.root.hasAttribute("bgalazka-pill-pos-dragging"), false);
  assert.deepEqual(w.documentListeners, []);
  assert.equal(w.pill.style.getPropertyValue(VAR), "");
  assert.equal(w.rootStyle.getPropertyValue(VAR), "15%");
});

console.log(`\n${passed} pill position drag scope tests passed`);
