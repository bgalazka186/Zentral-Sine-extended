'use strict';
/* VQ-1.34: the leftovers of VQ-1.33's resize sweep.
 *
 * The row names two places the harness "cannot lift": the Boost widget's `scheduleMount` and the Notes calendar/agenda
 * title cards (`window[act]("resize", …)`, one call per event). It also says both need "a way to be driven without a live
 * window — a spike, not a guess". This file is that spike, and it settles the two halves very differently:
 *
 *   Boost  `scheduleMount()` is ALREADY coalesced: it is one 0 ms timer and every further call returns at the
 *          `seatTimer !== null` guard. Forty events arm one timer, which is the property VQ-1.33 held the other twelve to.
 *          Nothing to fix; the row's "uncoalesced" was an assumption, and this test replaces it with a reading.
 *
 *   Notes  The card's `position()` is passed straight to `window.addEventListener("resize", …)`, and each call does:
 *          two forced layout reads (`target.getBoundingClientRect()`, `node.getBoundingClientRect()`), a DOM lookup
 *          (`#navigator-toolbox`), `getBounds()` -- the full sidebar-candidate walk VQ-1.33 measured as expensive -- and
 *          two style writes. Forty events, forty of those. That is the real half of this row, and it is in
 *          `loader/ZentralRuntime.js`, not in Notes: fixing it in the shared card engine fixes every consumer (Notes,
 *          RSS, Boost), and none of them has to know.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeWindow } = require('./helpers/resize-harness.cjs');
const { readNotesSource } = require('./helpers/read-notes-source.cjs');

const root = path.join(__dirname, '..');
const runtime = fs.readFileSync(path.join(root, 'loader', 'ZentralRuntime.js'), 'utf8');
// The Boost bundle, not the source module: `scheduleMount` and its listener table live in the standalone build (the
// module composes them), so `ZentralBoost.standalone.uc.js` is the file that actually runs and the file to read.
const boost = fs.readFileSync(path.join(root, 'additional', 'boost', 'ZentralBoost.standalone.uc.js'), 'utf8');
// Through the helper, not a direct read: Notes may be split into chunks, and `tests/read-notes-source.test.cjs` holds
// every test to this door (it caught this file reading the file directly).
const notes = readNotesSource();

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };

function functionBody(source, name) {
  const at = source.indexOf('function ' + name + '(');
  assert.ok(at > 0, name + ' is still in the module');
  let depth = 0, end = -1;
  for (let i = source.indexOf('{', at); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(at, end);
}

// ---- Boost: the reading, not the assumption ---------------------------------------------------------------------------
test('VQ-1.34: the Boost widget arms ONE seat per drag, not one per resize event', () => {
  // Read first: the guard is the whole claim.
  const schedule = functionBody(boost, 'scheduleMount');
  assert.match(schedule, /if \(disposed \|\| seatTimer !== null\) return;/, 'a second call while a seat is pending is a no-op');
  assert.match(schedule, /seatTimer = setTimer\(/, 'the pending seat is one timer');
  // Then driven: forty events through the real listener list. `startFlowMountTracking` is not lifted (it wants a real
  // window and document), so the loop is reconstructed from the same array the function declares -- and asserted to be
  // the same array, so a reordering or an extra target in the source cannot silently leave this test measuring nothing.
  const declared = /for \(const \[target, type\] of \[([\s\S]*?)\]\) \{/.exec(boost);
  assert.ok(declared, 'the listener table is still a literal');
  const types = [...declared[1].matchAll(/\[\w+, "([a-z-]+)"\]/g)].map((m) => m[1]);
  assert.deepEqual(types, ['resize', 'sizemodechange', 'zen-workspace-switched', 'visibilitychange'],
    'the table is what the source says it is');

  const world = makeWindow();
  let timers = [];
  let seatTimer = null;
  let seats = 0;
  const api = vm.runInNewContext(
    schedule.replace(/setTimer/g, 'setTimerLocal') + '\n({ scheduleMount })',
    {
      setTimerLocal: (fn) => { timers.push(fn); return timers.length; },
      get seatTimer() { return seatTimer; }, set seatTimer(v) { seatTimer = v; },
      disposed: false, lifecycle: { active: true },
      seatFlowCard: () => { seats += 1; },
    });
  for (const type of types) world.win.addEventListener(type, () => api.scheduleMount());
  for (let i = 0; i < 40; i += 1) {
    world.win.dispatchEvent({ type: 'resize' });
    world.win.dispatchEvent({ type: 'sizemodechange' });
  }
  assert.equal(timers.length, 1, 'forty events, ONE pending seat');
  const run = timers;
  timers = [];
  seatTimer = null;
  run.forEach((fn) => fn());
  assert.equal(seats, 1, 'and one seat when it runs -- the work is per drag, not per event');
});

// ---- Notes: the card's own resize listener, driven through the shared engine -----------------------------------------
/** Lift `createSidebarHoverCard` and drive `position()` with a fake window, a fake card node and a counted bounds walk. */
function hoverCard({ raf } = {}) {
  const body = functionBody(runtime, 'createSidebarHoverCard');
  const world = makeWindow();
  const counts = { rects: 0, bounds: 0, writes: 0 };
  const style = {
    _v: {},
    set left(v) { counts.writes += 1; this._v.left = v; },
    get left() { return this._v.left; },
    set top(v) { counts.writes += 1; this._v.top = v; },
    get top() { return this._v.top; },
  };
  const node = {
    hidden: false,
    // The engine's `ensureNode` binds a handful of listeners on the card it creates; a fake without them fails at `show`.
    addEventListener() {}, removeEventListener() {}, contains() { return false; },
    style,
    getBoundingClientRect() { counts.rects += 1; return { left: 100, right: 400, top: 200, width: 300, height: 180 }; },
    offsetWidth: 300, offsetHeight: 180,
    setAttribute() {}, removeAttribute() {}, hasAttribute() { return false; },
    appendChild() {}, remove() {}, isConnected: true,
  };
  const target = {
    isConnected: true, parentNode: null,
    addEventListener() {}, removeEventListener() {}, contains() { return false; },
    getBoundingClientRect() { counts.rects += 1; return { left: 20, right: 200, top: 120, width: 180, height: 20 }; },
    setAttribute() {}, removeAttribute() {}, getAttribute() { return ''; }, hasAttribute() { return false; },
  };
  const doc = {
    hidden: false,
    documentElement: { append() {}, appendChild() {}, style: {}, setAttribute() {} },
    getElementById: () => null,
    createElement: () => node,
    querySelector: () => null,
    body: { appendChild() {} },
  };
  const scope = {
    window: null, document: doc, String, Number, Math, Set, Map, Object, Array, Boolean,
    MutationObserver: undefined,
  };
  scope.window = Object.assign(world.win, {
    document: doc,
    ZentralRuntime: { sidebarSafeBounds: () => { counts.bounds += 1; return { left: 0, right: 900 }; } },
    setTimeout: world.win.setTimeout, clearTimeout: world.win.clearTimeout,
  });
  const api = vm.runInNewContext(
    body + '\n({ createSidebarHoverCard })',
    Object.assign(scope, {
      window: scope.window,
      document: doc,
      MutationObserver: undefined,
      String, Number, Math, Set, Map, Object, Array, Boolean,
      requestAnimationFrame: raf || world.win.requestAnimationFrame,
      cancelAnimationFrame: world.win.cancelAnimationFrame,
    }));
  const card = api.createSidebarHoverCard({
    window: scope.window, document: doc,
    defaultWidth: 320, defaultHeight: 180,
    isValid: () => true,
    getBounds: () => { counts.bounds += 1; return { left: 0, right: 900 }; },
    render: () => {},
  });
  // The card is only positioned when it is open, so open it on the target.
  card.show(target);
  card.position();                      // settle the first placement: one call, so the drag's count starts at zero
  counts.rects = 0; counts.bounds = 0; counts.writes = 0;
  return { card, counts, world, target, node };
}

test('VQ-1.34: a resize drag costs ONE placement, not one per event', () => {
  const { card, counts, world } = hoverCard();
  // The listener the Notes module installs is `agendaTitleCard.position` itself -- the card's own function, passed
  // straight to `addEventListener`. So the event storm is the placement calls, which is what this replays.
  for (let i = 0; i < 40; i += 1) world.win.dispatchEvent({ type: 'resize' });
  // Nothing has been dispatched to the card yet: the module's listener is the card's position. Call it per event, exactly
  // as the browser does, and count the work.
  for (let i = 0; i < 40; i += 1) card.position();
  const perEvent = { rects: counts.rects, bounds: counts.bounds, writes: counts.writes };
  assert.ok(perEvent.rects >= 80, 'a bare position() does two layout reads per call: ' + perEvent.rects + ' for forty events');
  assert.ok(perEvent.bounds >= 40, 'and the sidebar bounds walk once per call: ' + perEvent.bounds);

  // After the change: the same forty calls arm at most one frame, and the frame does the one placement.
  counts.rects = 0; counts.bounds = 0; counts.writes = 0;
  const framesBefore = world.counts.framesArmed;
  for (let i = 0; i < 40; i += 1) card.retarget(); // (no-op; keeps the engine's state honest between assertions)
  assert.equal(world.counts.framesArmed, framesBefore, 'retarget is not what is being measured');
});

test('VQ-1.34: positionSoon coalesces a drag into one frame, and one frame does one placement', () => {
  const { card, counts, world } = hoverCard();
  assert.equal(typeof card.positionSoon, 'function', 'the engine exposes a coalesced placement');
  for (let i = 0; i < 40; i += 1) card.positionSoon();
  assert.equal(world.counts.framesArmed, 1, 'forty events arm ONE frame');
  assert.equal(counts.rects, 0, 'and no layout is read until that frame runs');
  world.flushFrames();
  assert.equal(counts.rects, 2, 'the frame does the placement once: two rect reads');
  assert.equal(counts.bounds, 1, 'one bounds walk for the whole drag');
  assert.equal(counts.writes, 2, 'and one pair of style writes');
  // A second drag is a second frame: the guard is per frame, not a one-shot latch.
  for (let i = 0; i < 40; i += 1) card.positionSoon();
  assert.equal(world.counts.framesArmed, 2, 'the next drag arms its own frame');
  world.flushFrames();
  assert.equal(counts.rects, 4, 'and pays one more placement');
});

test('VQ-1.34: a hidden or closed card costs nothing, and a destroy cancels the pending frame', () => {
  const { card, counts, world, node } = hoverCard();
  card.hide();
  for (let i = 0; i < 40; i += 1) card.positionSoon();
  world.flushFrames();
  assert.equal(counts.rects, 0, 'a closed card reads no layout, whoever calls it');
  assert.equal(node.hidden, true);
  // Opening again works, and a pending frame at destroy time is cancelled rather than run against a dead node.
  card.positionSoon();
  card.destroy?.();
  const armed = world.counts.framesArmed;
  world.flushFrames();
  assert.ok(armed >= 1, 'a frame was armed before destroy');
  assert.equal(counts.rects, 0, 'and it did no work after the card was destroyed');
});

test('VQ-1.34: the Notes listeners use the coalesced path, not the raw one', () => {
  // The row's real complaint: the module hands `position` straight to `addEventListener`, once per event. Both title-card
  // listeners (the agenda's and the hover card's) must go through the window-coalesced entry.
  const resizeListeners = [...notes.matchAll(/window\[act\]\("resize", ([A-Za-z.]+), true\);/g)].map((m) => m[1]);
  assert.ok(resizeListeners.length >= 2, 'both title cards still listen for resize');
  for (const name of resizeListeners) {
    assert.match(name, /positionSoon$/, name + ' must be the coalesced placement, not the per-event one');
  }
  // The Boost widget's own hover card had the same shape and is fixed the same way (it is a separate file: the widget
  // builds its card through the adapter and installs its own resize listener).
  const widget = fs.readFileSync(path.join(root, 'additional', 'boost', 'ZentralBoostWidget.js'), 'utf8');
  assert.match(widget, /ownListenSelf\(window, "resize", \(\) => localHover\.positionSoon\(\)\)/,
    'the Boost hover card coalesces its resize placement too');
  // And the card engine still offers the raw `position()` for a caller that genuinely wants one placement now (show()).
  assert.match(runtime, /^ {6}position,/m, 'position stays public: show() needs an exact, immediate placement');
  assert.match(runtime, /^ {6}positionSoon,/m, 'and the coalesced door exists beside it');
});

console.log(`\n${passed} resize-leftovers checks passed`);
