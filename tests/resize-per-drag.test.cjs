'use strict';
/* WINDOW RESIZE, MEASURED THE ONLY WAY NODE CAN: WORK PER EVENT.
 *
 * The owner: "check for performance on all window resizes in different resizes". A window drag emits dozens of `resize`
 * events -- one per frame at best, more when the compositor is busy. What matters is not how long one handler takes but
 * HOW MANY TIMES the work happens: forty layout passes where one would do is the difference between a smooth edge drag
 * and a stuttering one, and it is invisible in a screenshot.
 *
 * `tests/helpers/resize-harness.cjs` is a fake window with a listener table, a counted `requestAnimationFrame` and a
 * counted `setTimeout`, so a drag can be replayed and the work counted. These tests lift the REAL handlers out of the
 * real files and drive them -- not a copy of the pattern.
 *
 * The state of the tree when this file was written (2026-12-03), surveyed rather than assumed:
 *
 *   coalesced already   Video queueBigClamp; the enlarged clone's windowResize (160 ms settle); Notes' sheet `kick`
 *                       (frame + trailing timer), `scheduleAllLayout`, the calendar big picture's 1100 ms settle, the
 *                       menu-close-on-resize; Library's `schedule`; the hover reveal edge; PanelGeometry's edge flush;
 *                       ZentralPanels' push sync (timer guard); the widgets' measure.
 *   NOT coalesced       the floating-panel `apply()` loop   -> 2 layout passes per host PER EVENT
 *                       Settings' `updatePosition()`         -> the full candidate walk + 5 style writes PER EVENT
 *                       PanelPosition's window listener      -> `reposition()` beside its own coalesced burst
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { makeWindow, resizeDrag } = require("./helpers/resize-harness.cjs");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const preview = read("additional/video/ZentralVideoPreview.uc.js");
const notes = read("additional/notes/ZentralNotes.uc.js");
const floating = read("extension/panels/floating/ZentralPanelEnhancements.js");
const settingsShell = read("extension/settings/controllers/ZentralSettingsShell.js");
const panelPosition = read("zentral/apps/controllers/ZentralPanelPosition.js");
const library = read("additional/library/ZentralLibraryResize.uc.js");
const hover = read("extension/panels/interaction/ZentralPanelHover.js");

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log("ok -", name); };

/* `vm.runInNewContext` code finds `requestAnimationFrame` as a GLOBAL, not as a property of the context object -- which
 * is why every lifted body below is handed one explicitly. Hoping the scope object's `window` would be consulted is how
 * the first version of the floating-panel test armed frames that nothing ever ran. */
function getRAf(w) {
  const raf = (fn) => w.win.requestAnimationFrame(fn);
  raf.cancel = (id) => w.win.cancelAnimationFrame(id);
  return raf;
}

/* A block of source, brace-matched from `marker`. */
function lift(source, marker) {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, "start marker not found: " + marker);
  let depth = 0, began = false, end = -1;
  for (let i = at; i < source.length; i += 1) {
    if (source[i] === "{") { depth += 1; began = true; }
    else if (source[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  assert.ok(end > at, "end of block not found: " + marker);
  return source.slice(at, end);
}

// ---- the harness itself ---------------------------------------------------------------------------
test("the harness counts a drag as a drag: 40 events, one listener, one frame each", () => {
  const w = makeWindow();
  let calls = 0;
  w.win.addEventListener("resize", () => { calls += 1; w.win.requestAnimationFrame(() => {}); });
  resizeDrag(w.win, { events: 40 });
  assert.equal(calls, 40, "the listener ran once per event, as a real one does");
  assert.equal(w.counts.framesArmed, 40, "and armed a frame per event");
  w.flushFrames();
  assert.equal(w.counts.framesRun, 40, "the harness runs what was armed");
});

// ---- 1. the floating panel ------------------------------------------------------------------------
test("floating panel: a resize drag applies geometry ONCE per host, not once per event", () => {
  const w = makeWindow();
  const applied = [];
  let synced = 0;
  const teardown = [];
  const lifecycle = {
    requestAnimationFrame: getRAf(w),
    cancelAnimationFrame: w.win.cancelAnimationFrame,
    own: (fn) => teardown.push(fn),
    listen: (target, type, fn, opts) => target.addEventListener(type, fn, opts),
  };
  // The shipped registration, with only this module's collaborators supplied.
  // Lift the WHOLE `lifecycle.listen(...)` expression. Slicing from the arrow's `{` gives a body whose braces are not
  // matched (the `=> {` opened it, and the slice starts after it), which the vm rejects as a syntax error -- the first
  // version of this test did exactly that.
  const registration = (() => {
    const at = floating.indexOf('lifecycle.listen(window, "resize", () => {');
    assert.ok(at > 0, "the floating-panel resize registration is still there");
    let depth = 0, began = false, end = -1;
    for (let i = at; i < floating.length; i += 1) {
      if (floating[i] === "(") depth += 1;
      else if (floating[i] === ")") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
      else if (floating[i] === "(") began = true;
      if (floating[i] === "(") began = true;
    }
    return floating.slice(at, end);
  })();
  const scope = {
    lifecycle,
    window: w.win,
    destroyed: false,
    hosts: new Map([["a", { id: "a" }], ["b", { id: "b" }]]),
    endGesture: () => {},
    apply: (host) => applied.push(host.id),
    schedule: () => { synced += 1; },
  };
  // The teardown is registered SEPARATELY in the module (one `lifecycle.own` per concern), so lifting only the listener
  // would leave the test with an empty teardown list and a "cancel" assertion that could never fail. Both ship.
  const teardownBlock = (() => {
    const at = floating.indexOf("lifecycle.own(() => {\n        if (resizePassFrame !== null)");
    assert.ok(at > 0, "the frame-cancel teardown is still there");
    let depth = 0, began = false, end = -1;
    for (let i = at; i < floating.length; i += 1) {
      if (floating[i] === "(") { depth += 1; began = true; }
      else if (floating[i] === ")") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
    }
    assert.ok(end > at, "the teardown block ends");
    return floating.slice(at, end);
  })();
  vm.runInNewContext("let resizePassFrame = null;\n" + registration + "\n" + teardownBlock, scope);
  assert.equal(teardown.length, 1, "the module registered its frame-cancel teardown");
  resizeDrag(w.win, { events: 40 });
  assert.equal(applied.length, 0, "nothing is applied before the frame");
  w.flushFrames();
  assert.equal(applied.length, 2, "two hosts, one pass each: got " + applied.length + " for a 40-event drag");
  assert.equal(synced, 1, "and the sync ran once");
  // The guard must release after the frame, or the panel stops moving for the rest of the session.
  resizeDrag(w.win, { events: 5 });
  w.flushFrames();
  assert.equal(applied.length, 4, "the second drag applied both hosts again");
  // And teardown cancels an armed frame rather than letting it run against a destroyed module.
  w.win.dispatchEvent({ type: "resize" });
  for (const fn of teardown) fn();
  w.flushFrames();
  assert.equal(applied.length, 4, "a cancelled frame does not run");
});

// ---- 2. Settings ----------------------------------------------------------------------------------
test("settings shell: a resize drag repositions the modal once, not once per event", () => {
  const w = makeWindow();
  let updates = 0;
  const shell = { modal: {}, updatePosition: () => { updates += 1; } };
  const openBody = lift(settingsShell, "if (!this._resizeHandler) {");
  vm.runInNewContext(openBody.replace(/this\./g, "shell."), {
    window: w.win,
    requestAnimationFrame: getRAf(w),
    shell,
  });
  w.win.addEventListener("resize", shell._resizeHandler);
  resizeDrag(w.win, { events: 40 });
  assert.equal(updates, 0, "no reposition before the frame");
  w.flushFrames();
  assert.equal(updates, 1, "40 events, one reposition: got " + updates);
  // A modal closed between the event and the frame must not be measured.
  w.win.dispatchEvent({ type: "resize" });
  shell.modal = null;
  w.flushFrames();
  assert.equal(updates, 1, "nothing is written for a modal that is gone");
  // Closing cancels an armed frame.
  shell.modal = {};
  w.win.dispatchEvent({ type: "resize" });
  shell._cancelResizeFrame();
  w.flushFrames();
  assert.equal(updates, 1, "the close cancelled the frame");
});

// ---- 3. PanelPosition -----------------------------------------------------------------------------
test("panel position: a resize drag arms one frame, and never queues behind a reveal", () => {
  const w = makeWindow();
  let placed = 0;
  const binding = /this\._windowResizeListener = ([^;]+);/.exec(panelPosition);
  assert.ok(binding, "the window resize listener is still assigned in one place");
  assert.equal(binding[1].trim(), "onWindowResize", "one named handler, not a direct reposition() per event");
  // The shipped handler in a vm context that keeps `resizeFrame` between events, exactly as the module's closure does.
  const handler = lift(panelPosition, "const onWindowResize = () => {")
    .replace(/this\._isTrackingPosition/g, "self._isTrackingPosition")
    .replace(/this\._windowResizeFrame/g, "self._windowResizeFrame");
  const context = vm.createContext({
    requestAnimationFrame: getRAf(w),
    reposition: () => { placed += 1; },
    self: { _isTrackingPosition: true, _windowResizeFrame: null },
  });
  vm.runInContext("var resizeFrame = null;", context);
  vm.runInContext(handler + "\n__onResize = onWindowResize;", context);
  w.win.addEventListener("resize", () => vm.runInContext("__onResize();", context));
  resizeDrag(w.win, { events: 40 });
  assert.equal(w.counts.framesArmed, 1, "forty events arm one frame: got " + w.counts.framesArmed);
  assert.equal(placed, 0, "nothing is placed before the frame");
  w.flushFrames();
  assert.equal(placed, 1, "one placement for a 40-event drag: got " + placed);
  // The guard is released, so the next drag works.
  w.win.dispatchEvent({ type: "resize" });
  w.flushFrames();
  assert.equal(placed, 2, "the next drag places again");
  // And it is NOT the reveal-aware burst: that path is what defers a placement until a slide ends.
  assert.match(panelPosition, /const onWindowResize = \(\) => \{\s*if \(resizeFrame !== null\) return;\s*resizeFrame = requestAnimationFrame/,
    "a plain frame, not triggerBurst()");
  const burst = lift(panelPosition, "const triggerBurst = () => {");
  assert.match(burst, /if \(!rafId\) \{\s*rafId = requestAnimationFrame\(rafLoop\)/,
    "the burst remains the reveal-aware path it was");
});

// ---- what was already right, held for the future ---------------------------------------------------
test("video: queueBigClamp arms one frame per drag and does one clamp", () => {
  const w = makeWindow();
  let stops = 0;
  const clamp = lift(preview, "function queueBigClamp() {");
  const scope = {
    window: w.win,
    requestAnimationFrame: getRAf(w),
    queueBigClampTick: null,
    queueBigClampNow: () => { stops += 1; return true; },
    watchCard: null,
  };
  w.win.addEventListener("resize", () => vm.runInNewContext(clamp + "\nqueueBigClamp();", scope));
  resizeDrag(w.win, { events: 40 });
  assert.equal(stops, 0, "nothing runs before the frame");
  w.flushFrames();
  assert.equal(stops, 1, "one clamp for the whole drag: got " + stops);
});

test("notes sheet: kick arms one frame and one trailing settle timer per drag", () => {
  const w = makeWindow();
  let painted = 0;
  const kick = lift(notes, "const kick = () => {");
  // `tick` is the frame body `kick` arms; define it as the module does so the armed frame actually paints.
  // `notes` is 40k lines and has more than one `tick`; this is the SHEET's, which is the one `kick` arms.
  const tick = lift(notes, "const tick = () => {\n            frame = 0;\n            cb();");
  const scope = {
    window: w.win,
    requestAnimationFrame: getRAf(w),
    clearTimeout: w.win.clearTimeout,
    setTimeout: w.win.setTimeout,
    frame: 0,
    settleTimer: 0,
    cb: () => { painted += 1; },
  };
  w.win.addEventListener("resize", () => vm.runInNewContext(tick + "\n" + kick + "\nkick();", scope));
  resizeDrag(w.win, { events: 40 });
  w.flushFrames();
  assert.equal(painted, 1, "one frame of work for the drag: got " + painted);
  assert.equal(w.pendingTimeouts(), 1, "and one trailing settle timer, not forty: pending " + w.pendingTimeouts());
  w.fireTimeouts();
  assert.equal(painted, 2, "the settle timer answers the end of the native slide, once");
});

test("library: schedule coalesces a drag into one update", () => {
  const w = makeWindow();
  let updates = 0;
  const schedule = lift(library, "function schedule() {");
  const scope = {
    window: w.win,
    requestAnimationFrame: getRAf(w),
    enabled: true,
    disposed: false,
    frame: null,
    update: () => { updates += 1; },
  };
  w.win.addEventListener("resize", () => vm.runInNewContext(schedule + "\nschedule();", scope));
  resizeDrag(w.win, { events: 40 });
  w.flushFrames();
  assert.equal(updates, 1, "one layout pass for the drag: got " + updates);
});

test("hover reveal edge: one geometry update per drag", () => {
  const w = makeWindow();
  let geometry = 0;
  const handler = lift(hover, "const onRevealEdgeResize = () => {");
  const scope = {
    window: w.win,
    requestAnimationFrame: getRAf(w),
    revealResizeFrame: 0,
    updateRevealEdgeGeometry: () => { geometry += 1; },
  };
  w.win.addEventListener("resize", () => vm.runInNewContext(handler + "\nonRevealEdgeResize();", scope));
  resizeDrag(w.win, { events: 40 });
  w.flushFrames();
  assert.equal(geometry, 1, "one measurement for the drag: got " + geometry);
});

console.log("\n" + passed + " resize-per-drag checks passed");
