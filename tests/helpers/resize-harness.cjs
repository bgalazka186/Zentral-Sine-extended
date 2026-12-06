'use strict';
/* A fake WINDOW for the resize-cost tests.
 *
 * The property this measures is not "how long does it take" -- a Node timer cannot answer that about Gecko's layout. It is
 * the one that IS answerable from the source: HOW MANY TIMES DOES A PIECE OF WORK HAPPEN per window-resize event. A drag
 * of the window edge emits dozens of `resize` events; a handler that arms one frame per event, or worse measures per
 * event, is the difference between one layout pass and forty.
 *
 * So: one `window` object, a listener table that can dispatch an event N times, and a `requestAnimationFrame` whose
 * callbacks only run when the test says so (`flushFrames`). Everything a module touches is counted.
 */
function makeWindow({ now = () => 0 } = {}) {
  const listeners = new Map();
  const counts = {
    dispatched: new Map(),      // per event type: how many times it was dispatched
    listenerCalls: 0,
    framesArmed: 0,
    framesRun: 0,
    cancelled: 0,
    timeouts: 0,
    clearedTimeouts: 0,
  };
  let frameQueue = [];
  let nextFrameId = 1;
  const timeouts = new Map();
  let nextTimeoutId = 1;

  const target = {
    addEventListener(type, fn, opts) {
      let list = listeners.get(type);
      if (!list) { list = []; listeners.set(type, list); }
      if (!list.some((entry) => entry.fn === fn)) list.push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const at = list.findIndex((entry) => entry.fn === fn);
      if (at >= 0) list.splice(at, 1);
    },
    dispatchEvent(event) {
      const type = typeof event === "string" ? event : event?.type;
      if (!type) return true;
      counts.dispatched.set(type, (counts.dispatched.get(type) || 0) + 1);
      const payload = typeof event === "string" ? { type } : event;
      for (const entry of (listeners.get(type) || []).slice()) {
        counts.listenerCalls += 1;
        // A real `dispatchEvent` swallows a throwing listener into an error event; so does this, but the test can see it.
        try { entry.fn(payload); } catch (error) { (counts.errors ||= []).push(error); }
      }
      return true;
    },
    listenerCount(type) { return (listeners.get(type) || []).length; },
    listeners(type) { return (listeners.get(type) || []).map((entry) => entry.fn); },
  };

  // The frame queue is deliberately separate from the listener table: arming is a cost, and running is the layout.
  const requestAnimationFrame = (fn) => {
    counts.framesArmed += 1;
    frameQueue.push({ id: nextFrameId, fn });
    return nextFrameId++;
  };
  const cancelAnimationFrame = (id) => {
    counts.cancelled += 1;
    frameQueue = frameQueue.filter((entry) => entry.id !== id);
  };
  const flushFrames = (rounds = 1) => {
    for (let round = 0; round < rounds; round += 1) {
      const queued = frameQueue;
      frameQueue = [];
      for (const entry of queued) { counts.framesRun += 1; entry.fn(); }
    }
    return counts.framesRun;
  };

  const setTimeout = (fn, delay) => {
    counts.timeouts += 1;
    const id = nextTimeoutId++;
    timeouts.set(id, { fn, delay });
    return id;
  };
  const clearTimeout = (id) => {
    if (timeouts.delete(id)) counts.clearedTimeouts += 1;
  };
  // Fire the timers the test asks for, regardless of delay: the source's delays are facts, not scheduling behaviour here.
  const fireTimeouts = (predicate = () => true) => {
    let fired = 0;
    for (const [id, entry] of [...timeouts.entries()]) {
      if (!predicate(entry)) continue;
      timeouts.delete(id);
      entry.fn();
      fired += 1;
    }
    return fired;
  };

  const win = {
    ...target,
    requestAnimationFrame,
    cancelAnimationFrame,
    setTimeout,
    clearTimeout,
    innerWidth: 1400,
    innerHeight: 900,
    fullScreen: false,
    document: { hidden: false },
    performance: { now },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ display: "block", paddingLeft: "0px", paddingRight: "0px" }),
  };

  return { win, counts, flushFrames, fireTimeouts, target, listeners, pendingTimeouts: () => timeouts.size, pendingFrames: () => frameQueue.length };
}

/* Drag the window edge: N `resize` events, then the frames that follow them, then any trailing timers.
 * This is the shape of every assertion in the resize tests -- "one drag, one pass". */
function resizeDrag(win, { events = 40, frames = 3, timers = true } = {}) {
  for (let i = 0; i < events; i += 1) win.dispatchEvent({ type: "resize" });
  return { frames, timers };
}

module.exports = { makeWindow, resizeDrag };
