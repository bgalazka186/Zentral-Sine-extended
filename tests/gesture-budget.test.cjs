"use strict";
/* A gesture budget: what a drag may cost *while the pointer is moving*.
 *
 * The rest of this tree's performance tests ask "how much does it cost". This one asks the other half — *when* it
 * happens — because that is what a live session catches and a per-call budget does not: a handler that is cheap but
 * runs twice per event, paints a frame the pointer did not move, or leaves a frame queued after the finger is up
 * still lags under a finger and never shows up in a static read.
 *
 * Each gesture is driven the way a browser drives it: pointerdown, a stream of moves with a clock that advances,
 * pointerup. The counters are frames requested, layout reads, style writes, pref writes and listeners left behind.
 *
 * Budgets (the ones the P3 fixes were written to):
 *   move      -> remember the position; no layout read, no style write, no frame of its own
 *   one frame -> one paint, whatever the number of events that arrived in it
 *   release   -> the last position is applied even if its frame was still queued
 *   teardown  -> nothing left: no listener, no frame, no timer
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

/* ------------------------------------------------------------------ the window */
function gestureWorld() {
  const state = {
    frames: new Map(),
    nextFrame: 1,
    timers: new Map(),
    nextTimer: 1,
    rafCalls: 0,
    layoutReads: 0,
    styleWrites: 0,
  };
  const tracked = [];

  const node = (extra = {}) => {
    const attrs = new Map();
    const props = new Map();
    const el = {
      attrs,
      listeners: [],
      isConnected: true,
      _rect: { left: 0, top: 0, width: 100, height: 30 },
      style: {
        setProperty(name, value) {
          state.styleWrites++;
          props.set(name, String(value));
        },
        getPropertyValue: (name) => props.get(name) ?? "",
        removeProperty(name) {
          state.styleWrites++;
          props.delete(name);
        },
      },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      getBoundingClientRect() {
        state.layoutReads++;
        const r = el._rect;
        return { ...r, right: r.left + r.width, bottom: r.top + r.height };
      },
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      hasAttribute: (k) => attrs.has(k),
      removeAttribute(k) {
        attrs.delete(k);
      },
      addEventListener(type, fn, opts) {
        el.listeners.push({ type, fn, capture: opts === true || opts?.capture === true });
        tracked.push({ type, el });
      },
      removeEventListener(type, fn) {
        el.listeners = el.listeners.filter((l) => !(l.type === type && l.fn === fn));
        const at = tracked.findIndex((t) => t.type === type && t.el === el);
        if (at >= 0) tracked.splice(at, 1);
      },
      closest: () => null,
      remove() {},
      appendChild: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
      contains: () => false,
      focus() {},
      ...extra,
    };
    return el;
  };

  const win = {
    requestAnimationFrame(fn) {
      state.rafCalls++;
      const id = state.nextFrame++;
      state.frames.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      state.frames.delete(id);
    },
    setTimeout(fn, ms) {
      const id = state.nextTimer++;
      state.timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      state.timers.delete(id);
    },
    // The window is one listener target, like the real one: registration and removal must see the same store, or a
    // leak would look like a clean teardown.
    addEventListener(type, fn) {
      win.listener.add(type, fn);
    },
    removeEventListener(type, fn) {
      win.listener.remove(type, fn);
    },
    listener: (() => {
      const all = [];
      return {
        add: (type, fn) => all.push({ type, fn }),
        remove: (type, fn) => {
          const at = all.findIndex((l) => l.type === type && l.fn === fn);
          if (at >= 0) all.splice(at, 1);
        },
        count: () => all.length,
        types: () => all.map((l) => l.type),
      };
    })(),
    innerWidth: 1280,
    innerHeight: 800,
  };

  // Run every queued frame once. A frame that queues another belongs to the NEXT pass, which is what makes "one
  // extra frame per event" visible instead of collapsing into a single run.
  const frame = () => {
    const batch = [...state.frames];
    state.frames.clear();
    for (const [, fn] of batch) fn(0);
    return batch.length;
  };
  return {
    state,
    win,
    node,
    frame,
    pendingFrames: () => state.frames.size,
    // Everything a gesture could leave registered: listeners on the nodes it touched and on the window itself.
    listeners: () => [...tracked.map((t) => t.type), ...win.listener.types()],
    // The counters under a name the extracted code cannot shadow: the divider block declares its own `state`.
    counters: state,
  };
}

/* ------------------------------------------------------------------ the pill drag */
// extension/panels/geometry/ZentralPanelGeometry.uc.js — cut from applyPillPosition to the cleanup registration, run
// against the fake window with the globals the block closes over.
function pillDrag() {
  const source = read("extension/panels/geometry/ZentralPanelGeometry.uc.js");
  const from = source.indexOf("    function applyPillPosition(value) {");
  const marker = "    ctx.registerCleanup(stopPillPositionDrag);";
  const to = source.indexOf(marker, from) + marker.length;
  assert.ok(from > 0 && to > from + marker.length, "the pill drag is still where this test cuts it");

  const w = gestureWorld();
  const panel = w.node();
  panel._rect = { left: 0, top: 0, width: 300, height: 400 }; // a 400 px tall panel
  const pill = w.node();
  const zone = w.node();
  const root = w.node();
  w.win.document = {
    documentElement: root,
    getElementById: (id) => (id === "zen-app-panel-root" ? panel : null),
    querySelectorAll: (sel) => (/pill/.test(sel) ? [pill] : /hover/.test(sel) ? [zone] : []),
    querySelector: (sel) => (/pill/.test(sel) ? pill : null),
    addEventListener: (type, fn, opts) => root.addEventListener(type, fn, opts),
    removeEventListener: (type, fn, opts) => root.removeEventListener(type, fn, opts),
  };
  w.win.getComputedStyle = () => ({ getPropertyValue: () => "" });

  const saved = [];
  const ctx = {
    registerCleanup() {},
    setPref(name, value) {
      saved.push([name, value]);
    },
    getPref: () => 50,
  };
  const PILL_OFFSET_VAR = "--bgalazka-pill-offset";
  const PILL_POSITION_PREF = "zen.workspace.zentral.apps.pill_position";
  const pillOffsetTargets = () => [pill, zone];
  const clampPillPosition = (value) => Math.max(0, Math.min(100, value));

  let pillPosDragState = null;
  const factory = new Function(
    "window",
    "document",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "ctx",
    "PILL_OFFSET_VAR",
    "PILL_POSITION_PREF",
    "pillOffsetTargets",
    "clampPillPosition",
    "setRootPillOffset",
    "pillPosDragStateRef",
    source.slice(from, to) +
      "\n return { applyPillPosition, startPillPositionDrag, onPillPositionDrag, stopPillPositionDrag," +
      " get state() { return pillPosDragState; } };",
  );
  const api = factory(
    w.win,
    w.win.document,
    w.win.requestAnimationFrame,
    w.win.cancelAnimationFrame,
    ctx,
    PILL_OFFSET_VAR,
    PILL_POSITION_PREF,
    pillOffsetTargets,
    clampPillPosition,
    (value) => root.style.setProperty(PILL_OFFSET_VAR, value + "%"),
    null,
  );
  return { ...w, api, panel, pill, saved };
}

const down = (clientY) => ({ clientY, button: 0, preventDefault() {}, stopPropagation() {} });
const move = (clientY) => ({ clientY, preventDefault() {}, stopPropagation() {} });

test("a drag measures the panel once, not once per move", () => {
  const w = pillDrag();
  const before = w.counters.layoutReads;
  w.api.startPillPositionDrag(down(600), 600, 50);
  const atStart = w.counters.layoutReads;
  assert.equal(atStart - before, 1, "the gesture must read the panel height exactly once, when it starts");
  for (let i = 0; i < 60; i++) w.api.onPillPositionDrag(move(600 + i));
  assert.equal(w.counters.layoutReads, atStart, "the pointer stream read layout again: the measurement is back in the hot path");
});

test("a move remembers the position and writes nothing", () => {
  const w = pillDrag();
  w.api.startPillPositionDrag(down(600), 600, 50);
  w.frame();
  const writes = w.state.styleWrites;
  for (let i = 0; i < 40; i++) w.api.onPillPositionDrag(move(600 + i));
  assert.equal(w.state.styleWrites, writes, "a move wrote a style; it must only remember the position");
});

test("forty moves in one frame cost one paint", () => {
  const w = pillDrag();
  w.api.startPillPositionDrag(down(600), 600, 50);
  w.frame();
  for (let i = 0; i < 40; i++) w.api.onPillPositionDrag(move(600 + i));
  assert.equal(w.pendingFrames(), 1, "the moves queued more than one frame");
  assert.equal(w.frame(), 1, "the moves must collapse into a single paint");
});

test("a stream that never stops costs one frame per frame, not one per event", () => {
  const w = pillDrag();
  w.api.startPillPositionDrag(down(600), 600, 50);
  w.frame();
  const calls = w.state.rafCalls;
  for (let f = 0; f < 30; f++) {
    for (let i = 0; i < 10; i++) w.api.onPillPositionDrag(move(600 + f * 10 + i));
    w.frame();
  }
  const requests = w.state.rafCalls - calls;
  assert.ok(requests <= 30, `${requests} frame requests for 30 frames: a move is scheduling a frame of its own`);
  assert.equal(w.pendingFrames(), 0, "a frame is still queued after the stream stopped");
});

test("a release applies the last position even when its frame was still queued", () => {
  const w = pillDrag();
  w.api.startPillPositionDrag(down(600), 600, 50);
  w.frame();
  // The panel is 400 px tall: 40 px of travel is 10 %.
  w.api.onPillPositionDrag(move(640));
  assert.equal(w.pendingFrames(), 1, "the move queued its paint");
  w.api.stopPillPositionDrag();
  assert.equal(w.pendingFrames(), 0, "the queued frame must be cancelled: its work is applied now instead");
  const stored = w.saved.at(-1);
  assert.deepEqual(stored, ["zen.workspace.zentral.apps.pill_position", 60], `the release stored ${JSON.stringify(stored)}`);
});

test("a release with nothing queued costs no frame, and a gesture writes the preference once", () => {
  const w = pillDrag();
  w.api.startPillPositionDrag(down(600), 600, 50);
  w.frame();
  const calls = w.state.rafCalls;
  for (let i = 0; i < 50; i++) w.api.onPillPositionDrag(move(600 + i));
  w.frame();
  w.api.stopPillPositionDrag();
  assert.equal(w.state.rafCalls, calls + 1, "fifty moves and their frame must be one request per frame, no more");
  // The position is saved when the gesture ends, once: a write per move would hit the pref service 50 times.
  assert.equal(w.saved.length, 1, `the gesture wrote the preference ${w.saved.length} times`);
});

test("the gesture leaves no listener, no frame and no timer behind", () => {
  const w = pillDrag();
  w.api.startPillPositionDrag(down(600), 600, 50);
  w.api.onPillPositionDrag(move(620));
  w.api.stopPillPositionDrag();
  assert.equal(w.pendingFrames(), 0, "a frame outlived the gesture");
  assert.equal(w.state.timers.size, 0, "a timer outlived the gesture");
  const left = w.listeners().filter((type) => /^(mousemove|mouseup|blur)$/.test(type));
  assert.deepEqual(left, [], `listeners left behind: ${left.join(", ")}`);
});

test("a second pointerdown does not stack a second gesture", () => {
  const w = pillDrag();
  w.api.startPillPositionDrag(down(600), 600, 50);
  w.api.onPillPositionDrag(move(610));
  const queued = w.pendingFrames();
  w.api.startPillPositionDrag(down(620), 620, 55);
  assert.equal(w.pendingFrames(), queued, "a second pointerdown queued a second frame for the same paint");
  // And the new gesture starts from its own position, not the abandoned one.
  assert.equal(w.api.state.startPosition, 55);
});

/* ------------------------------------------------------------------ the Triple View divider */
// extension/panels/secondary-views/ZentralSecondaryViews.uc.js — dragMetrics, balance, startResize, moveResize and
// endResize, cut out and run against the same fake window. The panel is 900 px tall with a 40 px toolbar and a
// 20 px divider; the drag moves the pointer 60 px.
function dividerDrag() {
  const source = read("extension/panels/secondary-views/ZentralSecondaryViews.uc.js");
  // Two slices: the geometry helpers and the balance, then the gesture itself. The layout that sits between them in
  // the module (the geometry observer, the hover observer) is not part of the drag.
  const firstFrom = source.indexOf("          const dragMetrics = () => {");
  const firstTo = source.indexOf("          state.divider = divider;", firstFrom);
  const secondFrom = source.indexOf("          let shield = null;", firstTo);
  const secondTo = source.indexOf("          state.resizeCleanup = endResize;\n", secondFrom);
  assert.ok(
    firstFrom > 0 && firstTo > firstFrom && secondFrom > firstTo && secondTo > secondFrom,
    "the divider drag is still where this test cuts it",
  );
  const body = source.slice(firstFrom, firstTo) + "\n" + source.slice(secondFrom, secondTo);

  const w = gestureWorld();
  const panel = w.node();
  panel._rect = { left: 0, top: 100, width: 800, height: 900 };
  panel.clientTop = 0;
  const toolbar = w.node();
  toolbar.offsetHeight = 40;
  const bar = w.node();
  bar.offsetHeight = 30;
  const divider = w.node();
  divider.offsetHeight = 20;
  divider._rect = { left: 0, top: 500, width: 800, height: 20 };
  // The handle the block itself creates (the drag shield) is a different element from the state's divider handle.
  const dividerHandle = w.node();
  let fits = 0;
  const bodyNode = w.node();
  bodyNode.appendChild = () => {};
  const doc = {
    documentElement: w.node(),
    body: bodyNode,
    getElementById: (id) => (id === "zen-app-panel-toolbar" ? toolbar : null),
    createElement: () => w.node(),
    addEventListener: (type, fn) => {
      doc._any = doc._any || [];
      doc._any.push({ type, fn, target: "document" });
    },
    removeEventListener: (type, fn) => {
      doc._any = (doc._any || []).filter((l) => !(l.type === type && l.fn === fn));
    },
  };
  w.win.document = doc;
  w.win.addEventListener = (type, fn) => w.win.listener.add(type, fn);
  w.win.removeEventListener = (type, fn) => w.win.listener.remove(type, fn);

  const state = { share: 0.5, divider, dividerHandle };
  const factory = new Function(
    "window",
    "document",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "state",
    "slider",
    "notesGap",
    "notesGapUp",
    "fitSecondaryBrowsers",
    "tripleShareFor",
    "rememberPair",
    "divider",
    "handle",
    "bar",
    "ResizeObserver",
    body +
      "\n return { dragMetrics, balance, startResize, moveResize, endResize, get metrics() { return metrics; }," +
      " get state() { return state; } };",
  );
  const api = factory(
    w.win,
    doc,
    (fn) => w.win.requestAnimationFrame(fn),
    (id) => w.win.cancelAnimationFrame(id),
    state,
    () => panel,
    () => 0,
    () => 0,
    () => {
      fits++;
    },
    ({ topPx, usable }) => Math.max(0, Math.min(1, topPx / usable)),
    () => {},
    divider,
    dividerHandle,
    bar,
    // The divider's own geometry observer is not what this file measures; it only has to exist.
    class {
      observe() {}
      disconnect() {}
    },
  );
  return { ...w, api, state, fits: () => fits };
}

const pointerDown = (clientY, pointerId = 1) => ({
  button: 0,
  clientY,
  pointerId,
  currentTarget: { setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} },
  preventDefault() {},
  stopPropagation() {},
});
const pointerMove = (clientY, pointerId = 1) => ({ clientY, pointerId });

test("the divider measures the panel once per drag, not once per move", () => {
  const w = dividerDrag();
  w.api.startResize(pointerDown(500));
  // Round one: press, move, paint. The drag measures the panel here — it is measured lazily, by the first balance,
  // because a gesture that is pressed and released without moving never pays for it.
  w.api.moveResize(pointerMove(510));
  w.frame();
  const afterFirstPaint = w.counters.layoutReads;
  assert.ok(afterFirstPaint >= 2, "the drag never measured the panel");
  // Round two: fifty more moves across five frames must not measure again.
  for (let f = 0; f < 5; f++) {
    for (let i = 0; i < 10; i++) w.api.moveResize(pointerMove(520 + f * 10 + i));
    w.frame();
  }
  assert.equal(w.counters.layoutReads, afterFirstPaint, "a later frame measured the panel again during the drag");
});

test("a new drag measures again, so a resized window is not measured with stale numbers", () => {
  const w = dividerDrag();
  w.api.startResize(pointerDown(500));
  w.frame();
  w.api.endResize({ pointerId: 1 });
  const reads = w.counters.layoutReads;
  w.api.startResize(pointerDown(520, 2));
  w.frame();
  assert.ok(w.counters.layoutReads > reads, "the second drag reused the first gesture's geometry");
});

test("the divider rebalances once per frame while the pointer streams", () => {
  const w = dividerDrag();
  w.api.startResize(pointerDown(500));
  w.frame();
  const before = w.fits();
  for (let f = 0; f < 20; f++) {
    for (let i = 0; i < 8; i++) w.api.moveResize(pointerMove(500 + f * 8 + i));
    w.frame();
  }
  assert.ok(w.fits() - before <= 20, `${w.fits() - before} rebalances for 20 frames: a move is fitting on its own`);
});

test("releasing the divider applies the last position, not the last painted one", () => {
  const w = dividerDrag();
  w.api.startResize(pointerDown(500));
  w.frame();
  w.api.moveResize(pointerMove(560));
  const shareBeforeRelease = w.api.state.share;
  w.api.endResize({ pointerId: 1 });
  assert.notEqual(w.api.state.share, shareBeforeRelease, "the release dropped the last move of the gesture");
  assert.equal(w.pendingFrames(), 0, "a frame outlived the drag");
});

test("the divider leaves no listener behind", () => {
  const w = dividerDrag();
  w.api.startResize(pointerDown(500));
  w.frame();
  w.api.endResize({ pointerId: 1 });
  const left = w.listeners().filter((type) => /^(pointermove|pointerup|pointercancel|blur)$/.test(type));
  assert.deepEqual(left, [], `listeners left behind: ${left.join(", ")}`);
});

/* ------------------------------------------------------------------ folders: hovering an accent line
 *
 * The accent line is 2px wide with an 8px hit zone. It is not the whole folder: a pointer crossing the sidebar
 * passes over folder labels, tab rows and icons. What the hover costs while it is *not* over the stripe is the
 * subject here — the answer must be "nothing that reads layout".
 */

// The hover block is self-contained from `LINE_HIT_WIDTH` to the end of accentHitFolder, but it calls enabled() and
// styleToggles() from outside, so those are injected ahead of it.
function accentWorld({ accentLayer = "accent" } = {}) {
  const source = read("additional/folders/ZentralColorfulFolders.uc.js");
  const start = source.indexOf("    const LINE_HIT_WIDTH = 8;");
  const end = source.indexOf("    function setLineHover(folder)", start);
  assert.ok(start > 0 && end > start, "the accent-line block moved: update this cut");
  const block = source.slice(start, end);

  const counters = { layoutReads: 0, styleReads: 0, attributeWrites: 0 };
  const ui = { direction: "ltr" };
  const view = { getComputedStyle: () => { counters.styleReads++; return { direction: ui.direction }; } };
  const rect = { left: 0, right: 200, top: 0, bottom: 40, width: 200, height: 40 };
  const makeNode = (kind, parent = null, attrs = {}) => {
    const node = {
      kind,
      parentNode: parent,
      children: [],
      localName: kind,
      tagName: kind === "zen-folder" ? "ZEN-FOLDER" : kind.toUpperCase(),
      ownerDocument: { defaultView: view },
      classList: { contains: () => false },
      getAttribute: (name) => (name === "dir" ? ui.dir || null : attrs[name] ?? null),
      hasAttribute: () => false,
      setAttribute: () => { counters.attributeWrites++; },
      removeAttribute: () => { counters.attributeWrites++; },
      getBoundingClientRect: () => { counters.layoutReads++; return rect; },
      composedPath: () => [],
    };
    if (parent) parent.children.push(node);
    return node;
  };

  const labels = makeNode("label");
  const container = makeNode("div", null, {});
  const folder = makeNode("zen-folder", null, { "bgalazka-fc-layers": accentLayer });
  folder.localName = "zen-folder";
  folder.groupContainer = container;
  const row = makeNode("div");
  labelInRow: {
    // The pointer target: a child of the folder row, not the container and not the line.
    row.parentNode = folder;
    folder.children.push(row);
    labels.parentNode = row;
  }

  const factory = new Function(
    "window",
    "enabled",
    "styleToggles",
    // Two names the block reads from the module's scope: the layer attribute it matches folders on, and a marker
    // it only compares, never reads.
    "LAYERS_ATTR",
    "MARK",
    // The block's own private names are declared inside it; only what it imports is passed in.
    `${block}\n return { accentHitFolder, isInsetAccentHit, containerDirection, LINE_HIT_WIDTH };`,
  );
  const api = factory(
    view,
    () => true,
    () => ({ accent: true, lineHover: true }),
    "bgalazka-fc-layers",
    "bgalazka-folder-colors",
  );
  const event = (target, clientX, path) => ({
    target,
    clientX,
    composedPath: () => path,
  });
  return { api, counters, folder, container, row, labels, event, view, ui };
}

// A pointer moving over a folder's tab rows: the container is in the path, the pointer is nowhere near the stripe.
// This is the shape that matters — every tab row of every accent folder, dozens of moves per second.
function crossRows({ moves = 20 } = {}) {
  const w = accentWorld();
  const path = [w.labels, w.row, w.container, w.folder];
  for (let i = 0; i < moves; i++) assert.equal(w.api.accentHitFolder(w.event(w.labels, 60 + i, path)), null);
  return w;
}

test("moving over a folder's tab rows asks for its computed style once, not once per move", () => {
  // The hit test needs the container's box to know where the pointer is. It needs the direction too — but the
  // direction of a container cannot change while a pointer is over the sidebar, so it is asked for once and
  // remembered. Twenty moves over dozens of folders is what the old code turned into hundreds of style recalcs.
  const w = crossRows();
  assert.equal(w.counters.styleReads, 1, "the computed style was asked for on every move instead of once");
  assert.equal(w.counters.layoutReads, 20, "one box read per move is the test; more than one is a repeat");
});

test("a pointer on the stripe is found, and the direction is read once for the whole gesture", () => {
  const w = accentWorld();
  const path = [w.container, w.folder];
  for (let i = 0; i < 20; i++)
    assert.equal(w.api.accentHitFolder(w.event(w.container, 4, path)), w.folder, "a pointer on the 8px stripe must hit");
  assert.equal(w.counters.styleReads, 1, "the direction was asked for 20 times; it never changes during a hover");
});

test("leaving the stripe for the rows keeps the remembered direction and stops asking", () => {
  const w = accentWorld();
  const onStripe = [w.container, w.folder];
  const onRows = [w.labels, w.row, w.container, w.folder];
  assert.equal(w.api.accentHitFolder(w.event(w.container, 4, onStripe)), w.folder);
  for (let i = 0; i < 10; i++) assert.equal(w.api.accentHitFolder(w.event(w.labels, 80 + i, onRows)), null);
  assert.equal(w.counters.styleReads, 1, "the remembered direction was not reused after the pointer left the stripe");
  // Back on the stripe: still the same direction, no third read.
  assert.equal(w.api.accentHitFolder(w.event(w.container, 6, onStripe)), w.folder);
  assert.equal(w.counters.styleReads, 1);
});

test("in a right-to-left window the stripe is on the other edge, and the cache follows a direction change", () => {
  // Zen runs on Gecko, where the UI direction is a real setting (intl.uidirection) and a document can carry its own
  // `dir`. The stripe is on the inline-start edge, so in RTL it is the right-hand one. A cache that ignored the
  // direction would highlight the wrong edge until the window was reopened.
  const w = accentWorld();
  w.ui.direction = "rtl";
  w.ui.dir = "rtl";
  const path = [w.container, w.folder];
  assert.equal(w.api.accentHitFolder(w.event(w.container, 196, path)), w.folder, "in RTL the 8px stripe is at the right edge");
  assert.equal(w.api.accentHitFolder(w.event(w.container, 4, path)), null, "the left edge is the wrong one in RTL");
  assert.equal(w.counters.styleReads, 1, "the direction was read once for the RTL gesture");
  // The UI direction is switched back; the attribute changes, so the answer must too.
  w.ui.direction = "ltr";
  w.ui.dir = "ltr";
  assert.equal(w.api.accentHitFolder(w.event(w.container, 4, path)), w.folder, "after a direction change the left edge is the stripe");
  assert.equal(w.counters.styleReads, 2, "the stale direction was reused after the attribute changed");
});

test("a pointer that never reaches the gutter never asks for a box", () => {
  // The rows of a folder that has no accent layer at all are not this feature's business: the hit test is skipped
  // before it reads anything.
  const w = accentWorld({ accentLayer: "" });
  const path = [w.labels, w.row, w.container, w.folder];
  for (let i = 0; i < 20; i++) assert.equal(w.api.accentHitFolder(w.event(w.labels, 4, path)), null);
  assert.equal(w.counters.layoutReads, 0, "a folder without an accent layer was measured anyway");
  assert.equal(w.counters.styleReads, 0, "a folder without an accent layer had its style read");
});

console.log(`\ngesture budget (${passed} passed)`);
