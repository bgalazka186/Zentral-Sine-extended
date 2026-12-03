// <Zentral> shared pause switch: "is the user gaming? then stop doing background work".
// <owner>Every module with a repeating timer: the video preview, the widgets, RSS, Notes, the panel fallback poll, and
//   ZentralBoost, which is what turns it on and off. Loaded once by the runtime in the full pack, which publishes it
//   as `ZentralRuntime.performance`; a standalone package uses the switch in loader/standalone/ZentralStandaloneShim.js.
// <contract>`paused` is a boolean, `subscribe(fn)` returns an unsubscribe function and is called synchronously on every
//   change, `setPaused(bool)` is idempotent, and `snapshot()` says what changed when. A module subscribes at start and
//   re-arms its timers itself: nothing here touches a timer, a pref or the DOM, so the switch is testable on its own.
// <cleanup>None of its own. `reset()` exists for a test and for a full pack being torn down while paused.
//
// OW-94 (plan B7.1): the plan asks for `ZentralRuntime.performance = { paused, setPaused, onChange }`. A getter for
// `paused` on a shared object would be a lie the moment a module cached it, so `paused` is a method (`isPaused()`) and
// `snapshot()` carries the value; both names the plan used (`setPaused`, `onChange`) are kept verbatim.
//
// P4 (Hardcore Performance Mode): two owners can want the same pause at once — Game Mode and the hardcore level — and
// the first one to leave must not resume the other one's modules. `setPaused` keeps its meaning (Game Mode's own
// flag) and a second owner takes a NAMED HOLD: `hold(name)` / `release(name)` / `isHeld(name)`. The effective value is
// "the flag is set or any hold exists", listeners are told only when that effective value flips, and `snapshot()`
// reports both halves (`gamePaused`, `holds`) so a diagnostic can say who is holding.
//
// The one rule that matters: a subscribed module must NOT re-arm while paused, and must re-arm when it resumes. A
// module that ignores the switch is not made slower by it — it is simply not paused, which is what the test in
// `tests/ow-94-pause.test.cjs` refuses to let happen silently.
(function () {
  "use strict";

  function createPerformanceSwitch({ now = () => Date.now() } = {}) {
    let paused = false;
    const holds = new Set();
    let lastChangeAt = 0;
    let changes = 0;
    const listeners = new Set();

    const isPaused = () => paused || holds.size > 0;
    const snapshot = () => ({
      paused: isPaused(),
      changes,
      lastChangeAt,
      gamePaused: paused,
      holds: [...holds],
    });

    // One place that counts a change and tells the listeners; the caller has already changed the state.
    function notify() {
      changes += 1;
      lastChangeAt = now();
      const state = snapshot();
      // A copy: a listener may unsubscribe itself (or another) while being notified.
      for (const listener of [...listeners]) {
        try {
          listener(state.paused, state);
        } catch (error) {
          try {
            console.warn("[Zentral] pause listener failed", error);
          } catch (_) {}
        }
      }
      return state;
    }

    function setPaused(next) {
      const target = Boolean(next);
      if (target === paused) return snapshot();
      // The flag flips, but a hold may keep the effective pause unchanged: that is not a change for the listeners.
      const before = isPaused();
      paused = target;
      return isPaused() === before ? snapshot() : notify();
    }

    // A hold that does not change the effective value is silent: adding the second hold while Game Mode already
    // pauses must not wake every listener for nothing, and releasing one of two holds must not resume anything.
    function hold(name) {
      const key = String(name || "");
      if (!key || holds.has(key)) return snapshot();
      const before = isPaused();
      holds.add(key);
      return isPaused() === before ? snapshot() : notify();
    }

    function release(name) {
      const key = String(name || "");
      if (!holds.delete(key)) return snapshot();
      return isPaused() ? snapshot() : notify();
    }

    function subscribe(listener) {
      if (typeof listener !== "function") return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    }

    return Object.freeze({
      isPaused,
      setPaused,
      // `toggle()` is what the Boost switch and the shortcut call: both want "the other state", not "true".
      toggle: () => setPaused(!paused),
      subscribe,
      // The plan's name for `subscribe`. Kept because a module written from the plan's text will call it.
      onChange: subscribe,
      snapshot,
      hold,
      release,
      isHeld: (name) => holds.has(String(name || "")),
      listenerCount: () => listeners.size,
      reset() {
        paused = false;
        holds.clear();
        changes = 0;
        lastChangeAt = 0;
        listeners.clear();
      },
    });
  }

  window.ZentralPerformanceSwitch = { create: createPerformanceSwitch };
})();
