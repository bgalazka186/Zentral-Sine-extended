"use strict";
/* VQ-1.22: "Shuffle cannot be undone. `shuffleUpcoming` overwrites the order of the upcoming items. Keep one level of
 * 'order before shuffle' and add an undo icon that shows for 30 s or until the next order change. Test that undo restores
 * the exact order and that a manual move clears it."
 *
 * The tree agreed with the row on every point, and the module already had the two pieces this needs — one level of
 * "the queue before this start" (`queueUndo`, offered through the card's existing ↶ button) and `queueOrderTouched`,
 * the fact that says "a custom order exists" — so the fix is to use them for a shuffle instead of nulling them:
 *
 *     function shuffleUpcoming() { queueOrderTouched = true; queueUndo = null; …Fisher-Yates… }
 *
 * The `queueUndo = null` there was the bug: shuffling DESTROYED the undo it had just made possible, and there was no
 * snapshot of the pre-shuffle order at all. Now a shuffle keeps the order it replaced, the existing ↶ restores it, and a
 * manual move (↑ ↓) clears it — which is the row's own acceptance line.
 *
 * The real `shuffleUpcoming` and the real undo pair are lifted with their braces balanced, so this tests the module's
 * functions rather than a re-implementation of them.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function functionBody(name) {
  const start = source.indexOf("        function " + name + "(");
  assert.ok(start > 0, name + " is still in the module");
  let depth = 0, end = -1;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(start, end);
}

function world({ size = 7, index = 0, order = null } = {}) {
  const items = order
    ? order.map((n) => ({ title: "item " + n, url: "https://youtu.be/" + String(n).padStart(11, "a") }))
    : Array.from({ length: size }, (_, i) => ({ title: "item " + i, url: "https://youtu.be/" + String(i).padStart(11, "a") }));
  const notices = [];
  // A deterministic "random": a shuffle must scramble for the test to mean anything, and Math.random in a fixture makes
  // the failure message impossible to reproduce.
  let seed = 0;
  const timers = [];
  const scope = {
    setTimeout: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return { unref() {} }; },
    clearTimeout: (handle) => { const hit = timers.find((t) => t.handle === handle); if (hit) hit.cleared = true; },
    watchItems: items,
    watchIndex: index,
    listRevision: 0,
    watchControls: () => {},
    notifyQueue: (text) => notices.push(text),
    t: (text) => text,
    refreshCard: () => {},
    watchHistory: [],
    watchCard: { querySelector: () => null },
    Math: Object.assign(Object.create(Math), { random: () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) }),
    Number, String, Array, Object, Map, Set,
  };
  const api = vm.runInNewContext([
    "let queueUndo = null;",
    "let queueShuffleUndo = null;",
    "const QUEUE_SHUFFLE_UNDO_MS = 30000;",
    "let queueShuffleUndoTimer = null;",
    "let queueOrderTouched = false;",
    "let watchCard = null;",
    functionBody("queueWorthKeeping"),
    functionBody("keepQueueForUndo"),
    functionBody("undoQueueStart"),
    functionBody("shuffleUpcoming"),
    functionBody("queueShuffleTail"),   // U01: the Fisher-Yates loop is shared with the shuffle mode
    functionBody("queueDropShuffleUndo"),
    functionBody("queueArmShuffleUndo"),
    functionBody("queueOrderSnapshot"),
    functionBody("queueUndoShuffle"),
    "({ shuffleUpcoming, undoQueueStart, queueOrderSnapshot, queueUndoShuffle,",
    "   get order() { return [...watchItems].map(e => Number(/item (\\d+)/.exec(e.title)[1])); },",
    "   get touched() { return queueOrderTouched; },",
    "   get undo() { return queueUndo; }, get shuffleUndo() { return queueShuffleUndo; },",
    "   get items() { return watchItems; } })",
  ].join("\n"), scope);
  // Arrays built inside the vm context have that context's Array.prototype, and `deepEqual` (strict) compares
  // prototypes -- two identical lists would fail on that alone. Everything leaves through `Array.from` here, once.
  const orderNow = () => Array.from(api.order);
  const snapshotNow = () => (api.shuffleUndo ? Array.from(api.shuffleUndo.items) : null);
  return { api, notices, items, orderNow, snapshotNow, timers };
}

test("VQ-1.22: a shuffle keeps the exact order it replaced", () => {
  const w = world({ size: 7 });
  const before = w.orderNow();
  w.api.shuffleUpcoming();
  const after = w.orderNow();
  assert.notDeepEqual(after, before, "the tail really was shuffled (a fix for an undo nobody can see is no test)");
  assert.equal(after[0], before[0], "the entry being watched does not move");
  assert.deepEqual([...after].sort((a, b) => a - b), [...before].sort((a, b) => a - b), "nothing lost or duplicated");
  assert.ok(w.api.shuffleUndo, "the order before the shuffle is kept, one level");
  assert.deepEqual(w.snapshotNow().map((e) => Number(/item (\d+)/.exec(e.title)[1])), before,
    "and it is the exact order that was on screen before the shuffle");
});

test("VQ-1.22: undo restores the exact order, not a sorted or re-derived one", () => {
  const w = world({ order: [0, 5, 1, 6, 2, 4, 3] });
  const before = w.orderNow();
  w.api.shuffleUpcoming();
  assert.notDeepEqual(w.orderNow(), before);
  assert.equal(w.api.queueUndoShuffle(), true, "the shuffle undo is its own door");
  assert.deepEqual(w.orderNow(), before, "restored to the order that was there, in full");
  assert.equal(w.api.shuffleUndo, null, "and it is one level: the restore consumes it");
  assert.equal(w.notices.pop(), "Queue order restored", "with a sentence that says which undo happened");
});

test("VQ-1.22: a manual move clears the shuffle undo, because undoing now would throw that move away", () => {
  // The row's second acceptance line. ↑/↓ already do `queueOrderTouched = true; queueUndo = null;` -- so the assertion is
  // that a shuffle's undo is the same kind of thing, and is dropped the same way.
  const w = world({ size: 6 });
  w.api.shuffleUpcoming();
  assert.ok(w.api.shuffleUndo, "there is something to undo");
  const moveAt = source.indexOf("function queueMove(");
  assert.ok(moveAt > 0, "the move pair is still one function");
  let depth = 0, end = -1;
  for (let i = source.indexOf("{", moveAt); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1; else if (source[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  const move = source.slice(moveAt, end);
  assert.match(move, /queueUndo = null/, "a manual move drops the shuffle undo");
  assert.match(move, /queueOrderTouched = true/, "and states that the order is now the owner's");
});

test("VQ-1.22: shuffling twice does not stack a second level, and it is still one undo", () => {
  const w = world({ size: 8 });
  const original = w.orderNow();
  w.api.shuffleUpcoming();
  const once = w.orderNow();
  w.api.shuffleUpcoming();
  // The second shuffle's snapshot is the FIRST shuffle's result: one level, so undo goes back one step, not two.
  w.api.queueUndoShuffle();
  assert.deepEqual(w.orderNow(), once, "one step back");
  assert.notDeepEqual(w.orderNow(), original, "not all the way to before the first shuffle: the row asked for one level");
});

test("VQ-1.22: the offer lives 30 s, then the icon goes away without restoring anything", () => {
  const w = world({ size: 6 });
  w.api.shuffleUpcoming();
  assert.equal(w.timers.length, 1, "one timer, not one per render");
  assert.equal(w.timers[0].ms, 30000, "the row's 30 s");
  assert.ok(w.api.shuffleUndo, "offered immediately");
  const shuffled = w.orderNow();
  w.timers[0].fn();                     // the clock runs out
  assert.equal(w.api.shuffleUndo, null, "the offer is gone");
  assert.deepEqual(w.orderNow(), shuffled, "and the queue was NOT silently un-shuffled: expiry drops the offer only");
});

test("VQ-1.22: one undo control answers the most local pending fact first", () => {
  // Three things can be waiting on the card's single ↶. The click order is the promise: a shuffle's order is more local
  // than an entry removal, which is more local than the whole queue it replaced.
  const at = source.indexOf("undo.addEventListener('click'");
  assert.ok(at > 0, "the undo control is still one listener");
  const body = source.slice(at, source.indexOf("});", at));
  const order = ["queueShuffleUndo", "queueRemovePending", "undoQueueStart"].map((name) => body.indexOf(name));
  assert.ok(order.every((i) => i >= 0), "all three doors are still named in the listener");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "shuffle, then removal, then the replaced queue");
});

test("VQ-1.22: an unshuffled queue offers no undo, so ↶ keeps meaning 'the queue I replaced'", () => {
  const w = world({ size: 5 });
  assert.equal(w.api.shuffleUndo, null, "a fresh queue has nothing to undo");
  assert.equal(w.api.queueUndoShuffle(), false, "and the undo refuses instead of inventing an order");
  assert.equal(w.notices.length, 0, "silently: an icon is not shown, so there is nothing to explain");
  assert.deepEqual(w.orderNow(), [0, 1, 2, 3, 4], "the queue is untouched by a refused undo");
});

console.log("\nvideo-shuffle-undo (" + passed + " passed)");
