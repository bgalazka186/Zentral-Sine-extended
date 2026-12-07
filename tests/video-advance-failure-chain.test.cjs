'use strict';
/* VQ-1.23: "a failed auto-advance leaves the queue stuck. When `ended` fires and `playWatch(next)` fails to open, the
 * queue stops and `watchEnded` stays true. Mark that entry failed and try the one after it, at most 3 entries in a row."
 *
 * THE TREE, read before writing anything:
 *
 *     function queueAdvanceTo(index) { queueAdvancePending = true; try { return playWatch(index); } finally { … = false; } }
 *     if (media.ended === true && !watchEnded) { watchEnded = true; … if (next != null) queueAdvanceTo(next); return; }
 *
 * `queueAdvanceTo` returns `playWatch`'s answer and every caller dropped it. `playWatch` answers false for an entry whose
 * player cannot open (`openWatch` catches, shows "Player unavailable", returns false), and nothing then marked the entry or
 * looked further. `watchEnded` was set BEFORE the attempt and is only cleared by a new `playWatch` — which never happened —
 * so the end-of-video branch was dead for the rest of the queue's life. That is the stuck state: a queue that looks alive
 * whose end-of-video event was consumed by an entry that never played.
 *
 * The chain keeps `queueAdvanceTo` as the ONE-ATTEMPT primitive and adds the rule on top: mark the entry that could not
 * open, try the one after it, stop after three with one sentence.
 *
 * The fake `playWatch` lives INSIDE the vm, because the real one assigns the module's own `watchIndex`; a property on the
 * scope object is shadowed by that `let` and the test would prove nothing.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");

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

function world({ items = 6, failAt = [] } = {}) {
  const list = Array.from({ length: items }, (_, i) => ({ title: "item " + i, url: "https://youtu.be/" + String(i).padStart(11, "a") }));
  const notices = [];
  const host = {
    opens: [],
    // Everything the module reaches for that is not under test.
    notifyQueue: (text) => notices.push(text),
    t: (text) => text,
    watchControls: () => {},
    markEntrySkipped: (entry) => { if (!entry || entry.skipped === true) return false; entry.skipped = true; entry.watched = false; return true; },
  };
  const api = vm.runInNewContext([
    "let watchItems = __items, watchIndex = 0, listRevision = 0, watchEnded = false;",
    "let queueAdvancePending = false, queueAdvanceDepth = 0;",
    "const MAX_QUEUE_ADVANCE_CHAIN = 3;",
    "const disposed = false;",
    "function playWatch(index) {",
    "  __host.opens.push(index);",
    "  if (__failAt.indexOf(index) >= 0) return false;",
    "  watchIndex = index;",
    "  return true;",
    "}",
    functionBody("queueAdvanceTo"),
    functionBody("queueAdvanceChain"),
    "({ chain: queueAdvanceChain, advanceTo: queueAdvanceTo,",
    "   get index() { return watchIndex; }, get depth() { return queueAdvanceDepth; } })",
  ].join("\n"), { ...host, __host: host, __items: list, __failAt: failAt });
  return { api, list, notices, host };
}

function test(name, fn) { fn(); console.log("ok -", name); }

test("VQ-1.23: a failed advance marks that entry and tries the one after it", () => {
  const w = world({ failAt: [1] });
  assert.equal(w.api.chain(1), true, "the chain moved on, so the caller sees success");
  assert.deepEqual(w.host.opens, [1, 2], "entry 1 refused, entry 2 was tried");
  assert.equal(w.list[1].skipped, true, "and the entry that could not open is marked, not left looking playable");
  assert.equal(w.api.index, 2, "the queue is now on 2");
});

test("VQ-1.23: at most three entries in a row, then one notice and a stop", () => {
  const w = world({ failAt: [1, 2, 3, 4, 5] });
  assert.equal(w.api.chain(1), false, "nothing in range could be reached");
  assert.deepEqual(w.host.opens, [1, 2, 3], "exactly three attempts, not five and not a loop");
  assert.equal(w.notices.length, 1, "one sentence, not one per failure: " + JSON.stringify(w.notices));
  assert.match(w.notices[0], /could not be played/i);
  assert.equal(w.api.index, 0, "the index does not move onto an entry that never played");
});

test("VQ-1.23: the chain never skips an entry that opens, and marks nothing it did not try", () => {
  const w = world({ failAt: [1] });
  w.api.chain(1);
  assert.equal(w.host.opens.length, 2, "stopped at the first entry that worked");
  assert.equal(w.list[2].skipped, undefined, "nothing marked beyond what was attempted");
});

test("VQ-1.23: a failure at the very end of the queue does not invent an entry", () => {
  const w = world({ items: 3, failAt: [2] });
  assert.equal(w.api.chain(2), false, "there is no entry 3");
  assert.deepEqual(w.host.opens, [2], "one attempt, and none at a row that does not exist");
  assert.equal(w.notices.length, 1);
});

test("VQ-1.23: a throwing open still leaves the depth counter at zero", () => {
  // The counter exists only to say "a chain is running"; it is decremented in a `finally`, so an embed that throws cannot
  // leave it stuck. The assertion is on the module's own binding after a real throw through the chain.
  const w = world();
  // Replace the vm-side playWatch with one that throws, by rebuilding the world with a failing seam.
  const throwing = vm.runInNewContext([
    "let watchItems = [{}, {}, {}], queueAdvanceDepth = 0, disposed = false;",
    "const MAX_QUEUE_ADVANCE_CHAIN = 3;",
    "function playWatch() { throw new Error('the embed exploded'); }",
    "function queueAdvanceTo(i) { return playWatch(i); }",
    functionBody("queueAdvanceChain"),
    "({ chain: queueAdvanceChain, get depth() { return queueAdvanceDepth; } })",
  ].join("\n"), { markEntrySkipped: () => true, notifyQueue() {}, t: (x) => x, watchControls() {}, Math, Number, String, Array, Object });
  assert.throws(() => throwing.chain(0), /exploded/);
  assert.equal(throwing.depth, 0, "a throwing open must not poison the next advance");
  assert.equal(w.api.depth, 0, "and an unrelated world is untouched");
});

test("VQ-1.23: the end-of-video path uses the chain, not the call that dropped its answer", () => {
  const ended = source.slice(source.indexOf("if (media.ended === true && !watchEnded)"), source.indexOf("// Resume position: the queue owns the embed"));
  assert.match(ended, /queueAdvanceSchedule\(next\)/, "the ended branch schedules the countdown");
  const scheduled = functionBody("queueAdvanceSchedule");
  assert.match(scheduled, /queueAdvanceChain\(/, "the countdown still goes through the failure chain");
  assert.ok(!/queueAdvanceTo\(next\)/.test(ended), "and not through the bare one-attempt call");
});
