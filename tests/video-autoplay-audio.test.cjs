"use strict";
/* 16.10 (owner: "autoplay kinda works on playlist videos but, it turns video in muted state, that is an issue").
 *
 * WHAT THIS LOCKS, and why it is not a policy test.
 *
 * The platform's autoplay policy is not the bug: an automatic advance is a timer, so an audible `play()` is refused, and
 * the actor answers a refusal with `media.muted = true; play()` -- the right answer for a button press, since the video
 * must start and the ⛔ control is right there. The bug is that the same answer was given for an advance NOTHING asked
 * for: a picture starts silently and the owner never pressed anything, so they have no reason to look for a speaker.
 *
 * The chosen branch (row 16.10, option (b)): a QUEUE-OWNED start that had to be muted is unmuted by the owner's first
 * real gesture in the card -- not by a timer, not by a poll, not by a second player. Two things are asserted, and the
 * second one is the reverse bug:
 *   1. an automatic advance that starts muted arms one gesture, and that gesture sends the SAME `unmute` the speaker
 *      button sends; the listeners come off afterwards, so a second click does not send a second unmute;
 *   2. a DELIBERATE press on a muted entry arms nothing -- a mute the owner chose must stay chosen.
 *
 * The functions are lifted from the real module by name (not by comment marker) and run against a fake card, because
 * these are the real ones: a source-shape assertion could pass while the arm never fires.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.uc.js"), "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function slice(from, to) {
  const a = src.indexOf(from);
  assert.ok(a > 0, "found " + from);
  const b = src.indexOf(to, a);
  assert.ok(b > a, to + " follows " + from);
  return src.slice(a, b);
}

/* The real 16.10 block: marks, the gesture arm, and the one door. `playWatch` is NOT lifted (it is the whole module);
 * the wiring into it is asserted separately below, because `queueMarkStarted(queueAdvancePending ? ...)` is one line of
 * a 200-line function and lifting it would mean faking half the queue. */
const BLOCK = slice("        // 16.10 (owner:", "        function playWatch(index, startSeconds) {");

function world({ muted = true, entry = { title: "next" }, browser = true } = {}) {
  const listeners = [];
  const sent = [];
  const card = {
    listeners,
    addEventListener(type, run, options) {
      listeners.push({ type, run, options });
    },
    removeEventListener(type, run) {
      const at = listeners.findIndex((l) => l.type === type && l.run === run);
      if (at >= 0) listeners.splice(at, 1);
    },
  };
  const scope = {
    watchCard: card,
    watchBrowser: browser ? { id: 1 } : null,
    watchItems: [entry],
    watchIndex: 0,
    watchState: { muted, paused: false },
    disposed: false,
    queueControl: (kind) => { sent.push(kind); return true; },
    WeakSet, Object, Array,
  };
  const api = vm.runInNewContext(
    BLOCK + "\n({ queueMarkStarted, queueNoteMutedStart, queueStartWasMuted, queueArmUnmuteGesture, " +
      "queueDropUnmuteGesture, get armed() { return queueUnmuteGesture; } })",
    scope,
  );
  return { api, scope, card, listeners, sent, entry };
}

const fire = (w, type) => {
  for (const listener of w.listeners.filter((l) => l.type === type)) {
    listener.run();
    if (listener.options?.once) {
      const at = w.listeners.indexOf(listener);
      if (at >= 0) w.listeners.splice(at, 1);
    }
  }
};

test("16.10: a queue-owned start that had to be muted is unmuted by the owner's first gesture, once", () => {
  const w = world();
  w.api.queueMarkStarted(w.entry);              // this is what playWatch() does for an advance
  assert.equal(w.api.queueNoteMutedStart(w.entry), true, "the muted start is recorded against that entry");
  assert.equal(w.api.queueStartWasMuted(w.entry), true);
  assert.equal(w.api.queueArmUnmuteGesture(w.entry), true, "and one gesture is armed");
  assert.deepEqual(w.listeners.map((l) => l.type).sort(), ["keydown", "pointerdown"],
    "two capture listeners, so a click or a key both count: " + JSON.stringify(w.listeners.map((l) => l.type)));
  assert.ok(w.listeners.every((l) => l.options?.capture === true), "capture phase: a control in the card cannot swallow it");

  fire(w, "pointerdown");
  assert.deepEqual(w.sent, ["unmute"], "the gesture unmutes through the same door the speaker button uses");
  assert.equal(w.listeners.length, 0, "and both listeners are gone: a second click sends nothing");
  fire(w, "pointerdown");
  fire(w, "keydown");
  assert.deepEqual(w.sent, ["unmute"], "still one unmute, not one per gesture");
});

test("16.10: a deliberate press on a muted entry arms nothing -- the reverse bug stays fixed", () => {
  // The owner pressed play on an entry they had muted, or on a source that starts muted. `playWatch()` marks nothing
  // for a press (no advance pending), so recording a muted start must refuse, and no listener may be installed.
  const w = world();
  w.api.queueMarkStarted(null);                 // a gesture path: playWatch() sets `null`
  assert.equal(w.api.queueNoteMutedStart(w.entry), false, "an entry the queue did not open is not recorded");
  assert.equal(w.api.queueStartWasMuted(w.entry), false);
  assert.equal(w.api.queueArmUnmuteGesture(w.entry), false, "so nothing is armed");
  assert.equal(w.listeners.length, 0, "and no listener is left on the card");
});

test("16.10: an advance or a mute in the meantime wins over a stale arm", () => {
  // The owner advances by hand (or presses ⛔) before touching the picture. The armed gesture must not then unmute the
  // wrong thing: the run() checks the entry and the live mute state before it sends anything.
  const first = world();
  first.api.queueMarkStarted(first.entry);
  first.api.queueNoteMutedStart(first.entry);
  first.api.queueArmUnmuteGesture(first.entry);
  first.scope.watchState.muted = false;         // already unmuted by other means
  fire(first, "pointerdown");
  assert.deepEqual(first.sent, [], "an already-unmuted player is not unmuted again: no phantom write");

  const second = world();
  second.api.queueMarkStarted(second.entry);
  second.api.queueNoteMutedStart(second.entry);
  second.api.queueArmUnmuteGesture(second.entry);
  second.scope.watchItems[0] = { title: "a different entry" };   // the queue moved on
  fire(second, "pointerdown");
  assert.deepEqual(second.sent, [], "a gesture that belongs to a different entry is ignored");
});

test("16.10: the arm is dropped on every teardown, and only ever installed once", () => {
  const w = world();
  w.api.queueMarkStarted(w.entry);
  w.api.queueNoteMutedStart(w.entry);
  assert.equal(w.api.queueArmUnmuteGesture(w.entry), true);
  assert.equal(w.api.queueArmUnmuteGesture(w.entry), false, "a second arm is a no-op, not a second pair");
  assert.equal(w.listeners.length, 2);
  assert.equal(w.api.queueDropUnmuteGesture(), true, "teardown removes what it added");
  assert.equal(w.listeners.length, 0);
  assert.equal(w.api.armed, null);
  assert.equal(w.api.queueDropUnmuteGesture(), false, "and dropping twice is harmless");
});

test("16.10: the wiring -- an advance states that it is one, and playWatch reads that answer", () => {
  // The distinction lives at the call site, not in a guess: the two automatic advances (end of video, failed entry)
  // go through `queueAdvanceTo()`, a press calls `playWatch()` directly.
  const advance = slice("        function queueAdvanceTo(index) {", "        function playWatch(index, startSeconds) {");
  assert.match(advance, /queueAdvancePending = true/, "the advance marks itself before opening the next entry");
  assert.match(advance, /playWatch\(index\)/, "and opens it through the one function every entry goes through");
  assert.match(advance, /finally \{ queueAdvancePending = false; \}/, "clearing the mark even when the open fails");
  const opening = slice("        function playWatch(index, startSeconds) {", "          const entry = watchItems[index];");
  assert.match(opening, /queueMarkStarted\(queueAdvancePending \? watchItems\[index\] : null\)/,
    "playWatch marks an entry only when an advance opened it");
  // Both automatic advances use the wrapper, and the poster/gesture paths do not.
  const ended = slice("            if (media.ended === true && !watchEnded) {", "            // Resume position:");
  // VQ-1.23 changed the CALL, not the rule: the end-of-video advance must still be an automatic advance (so
  // `queueAdvancePending` marks the entry as auto-opened), but it now goes through `queueAdvanceChain`, which honours
  // `playWatch`'s answer instead of dropping it. Asserting the old literal would pin the bug this row fixes.
  assert.match(ended, /queueAdvanceSchedule\(next\)/, "the end-of-video advance schedules its countdown");
  const scheduled = slice("        function queueAdvanceSchedule(index) {", "        // An automatic advance:");
  assert.match(scheduled, /queueAdvanceChain\(/, "after the countdown it goes through the chain that reacts to a failed open");
  assert.doesNotMatch(ended, /playWatch\(next\)/, "and no longer a bare playWatch");
  const skipStart = src.indexOf("        function maybeSkipFailed() {");
  assert.ok(skipStart > 0, "maybeSkipFailed exists");
  // The window ends at the function's closing brace, not at a fixed 1400 characters: VQ-1.20 added the permanence
  // decision to this function and pushed the two assertions below past the old cut, so a test that had always passed
  // started reading half a function. A brace match follows the function wherever it grows.
  const skip = (() => {
    let depth = 0, end = -1;
    for (let i = src.indexOf("{", skipStart); i < src.length; i += 1) {
      if (src[i] === "{") depth += 1;
      else if (src[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
    }
    return src.slice(skipStart, end);
  })();
  // Same rule as the ended branch above: it is still an automatic advance, now through the chain (VQ-1.23).
  assert.match(skip, /queueAdvance(?:Chain|To)\(watchIndex \+ 1\)/, "the failed-entry advance is an advance too");
  assert.match(skip, /queueAdvanceChain\b/, "and it reacts when the entry after a failed one cannot open either");
  // The muted start is what arms it, and it is read from THIS poll's media object -- not from `watchState`, whose
  // fields are still the previous read at that point in the function.
  const read = slice("            // A started-muted picture says so", "            if (typeof media.paused === 'boolean'");
  assert.match(read, /if \(media\.muted === true && media\.paused === false\)/,
    "a muted, playing entry arms the gesture, read from this poll");
  assert.doesNotMatch(read, /watchState\.paused === false/, "not from a state field this poll has not written yet");
  assert.match(read, /queueNoteMutedStart\(watchItems\[watchIndex\]\)/);
});

test("16.10: nothing here polls, and no second unmute path is invented", () => {
  assert.doesNotMatch(BLOCK, /setInterval|requestAnimationFrame|performance\.now/,
    "no clock: the gesture is the clock");
  const unmutes = [...BLOCK.matchAll(/queueControl\('unmute'\)/g)];
  assert.equal(unmutes.length, 1, "one unmute call, through queueControl -- the door the speaker button uses");
  assert.doesNotMatch(BLOCK, /sendTransport\(/, "and it does not talk to the actor directly");
});

console.log("\nvideo-autoplay-audio (" + passed + " passed)");
