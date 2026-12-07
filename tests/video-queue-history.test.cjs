"use strict";
/* VQ-1.15 + VQ-1.16 — Previous is not "the array neighbour", and the ends are not silent.
 *
 * 1.15: `previous` is `playWatch(watchIndex - 1)`, so after jumping from 1 to 5 or after a shuffle it goes to whatever
 *       sits before the current entry, not to what was actually playing. The code even claimed "Previous still follows
 *       history". A queue-local history stack (max 50) that Previous pops, falling back to array order when empty.
 * 1.16: Next on the last item and Previous on the first returned `false` in silence. Say "last item" / "first item".
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function lift(name) {
  const at = file.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} is in the card`);
  let parens = 0, from = file.indexOf("(", at);
  for (let i = from; i < file.length; i += 1) {
    if (file[i] === "(") parens += 1;
    else if (file[i] === ")") { parens -= 1; if (parens === 0) { from = i; break; } }
  }
  let depth = 0;
  for (let i = file.indexOf("{", from); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(at, i + 1); }
  }
  throw new Error(`${name} has no closing brace`);
}

/** A queue's history: push the entry you are leaving, pop it when Previous asks. */
const history = vm.runInNewContext(`(function(){
  const MAX_QUEUE_HISTORY = ${/const MAX_QUEUE_HISTORY = (\d+);/.exec(file)?.[1] || 0};
  ${lift("pushHistory")}
  ${lift("popHistory")}
  return { pushHistory, popHistory, MAX_QUEUE_HISTORY };
})()`, {});

test("the stack is bounded, and 50 is the bound", () => {
  assert.equal(history.MAX_QUEUE_HISTORY, 50);
});

test("push then pop returns what was playing, newest first", () => {
  let stack = [];
  stack = history.pushHistory(stack, 1);
  stack = history.pushHistory(stack, 5);
  const first = history.popHistory(stack);
  assert.equal(first.entry, 5, "the most recent jump is the first step back");
  assert.equal(first.stack.length, 1);
  const second = history.popHistory(first.stack);
  assert.equal(second.entry, 1);
});

test("an empty stack is not an error, and says it fell back", () => {
  const empty = history.popHistory([]);
  assert.equal(empty.entry, null);
  assert.equal(empty.fallback, true, "the caller uses array order when there is no history");
});

test("the stack never grows past 50, and drops the oldest", () => {
  let stack = [];
  // Distinct indexes only: pushing the same number twice is deliberately not history.
  for (let i = 0; i < 80; i += 1) stack = history.pushHistory(stack, i * 2);
  assert.equal(stack.length, 50);
  assert.equal(stack[0], 60, "the oldest 30 pushes were dropped");
  assert.equal(stack.at(-1), 158);
});

test("the same entry twice in a row is not history", () => {
  let stack = history.pushHistory([], 3);
  stack = history.pushHistory(stack, 3);
  assert.equal(stack.length, 1, "a re-open of the same entry is not a place to go back to");
});

test("pushHistory does not mutate the array it is given", () => {
  const original = [1];
  const next = history.pushHistory(original, 2);
  assert.deepEqual(original, [1]);
  assert.deepEqual(next, [1, 2]);
});

test("the queue uses the stack for Previous and still falls back to array order", () => {
  // Both surfaces: the card's own arrows and the sidebar list's (`queueView`).
  const uses = [...file.matchAll(/previous: \(\) => (\w+)\(/g)].map((m) => m[1]);
  assert.ok(uses.length >= 2, "both surfaces have a Previous");
  assert.deepEqual([...new Set(uses)], ["queuePrevious"], "and neither is the bare neighbour call");
  const fn = file.slice(file.indexOf("function queuePrevious("), file.indexOf("function queuePrevious(") + 1200);
  assert.match(fn, /popHistory\(watchHistory\)/, "and it pops the stack");
  assert.match(fn, /playWatch\(watchIndex\s*-\s*1\)/, "falling back to array order when the stack is empty");
});

test("a jump records where the owner was; opening from history records the way back", () => {
  const jump = file.slice(file.indexOf("function queueJump("), file.indexOf("function queueMove("));
  assert.match(jump, /watchHistory = pushHistory\(watchHistory, here\)/, "a jump is history");
  const back = file.slice(file.indexOf("function playWatchHistory("), file.indexOf("function playWatchHistory(") + 700);
  assert.match(back, /const here = watchIndex/, "the place we leave is remembered");
  assert.match(back, /pushHistory\(watchHistory, here\)/, "so Previous can cross back");
});

test("a new queue has no past", () => {
  const start = file.slice(file.indexOf("          start(items, opts = {}) {"), file.indexOf("          // VQ-2.9: add to the queue"));
  assert.match(start, /watchHistory = \[\]/, "the stack is reset with the list");
});

test("the ends speak instead of returning false in silence", () => {
  const at = file.indexOf("function queueNext(");
  assert.ok(at > 0, "queueNext exists");
  const fn = file.slice(at, file.indexOf("function queuePrevious("));
  assert.match(fn, /notifyQueue\(t\("last item"\)\)|notifyQueue\("last item"\)/, "Next on the last item says so");
  const back = file.slice(file.indexOf("function queuePrevious("), file.indexOf("function queuePrevious(") + 1400);
  assert.match(back, /first item/, "Previous on the first item says so");
  const wrapper = file.slice(file.indexOf("next: () => queueNext()"), file.indexOf("next: () => queueNext()") + 80);
  assert.match(wrapper, /queueNext/, "the queue's own Next uses it");
});

test("auto-advance does not push history, or Previous after an ended video would go back to it", () => {
  const advance = file.slice(file.indexOf("if (watchItems[watchIndex + 1]) playWatch(watchIndex + 1);"),
    file.indexOf("if (watchItems[watchIndex + 1]) playWatch(watchIndex + 1);") + 200);
  assert.doesNotMatch(advance, /pushHistory/, "the end of a video is not a jump");
});

console.log(`\nvideo-queue-history (${passed} passed)`);
