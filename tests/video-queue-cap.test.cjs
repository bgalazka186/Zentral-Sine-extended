"use strict";
/* VQ-1.6 — a queue has no ceiling.
 *
 * `watchQueue.start(items)` mapped every item through `watchEntry` and assigned the result to `watchItems`. Nothing
 * bounded the length, so "Queue unread videos" on a long feed, or a stored note with a thousand lines, builds a
 * thousand rows and a thousand ticks in the card. 200 is the ceiling; it lives in one named constant so VQ-2.9's
 * `queueAdd` cannot drift from it.
 *
 * `capQueueEntries` is lifted from the real file and called — and the call site in `start()` is checked, because a
 * pure function nobody uses is not a cap.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const file = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** The constant and the function, verbatim, from the card. */
const cap = vm.runInNewContext(
  "(function(){\n" +
    /const MAX_QUEUE_ENTRIES = \d+;/.exec(file)[0] + "\n" +
    (() => {
      const at = file.indexOf("function capQueueEntries(entries) {");
      assert.ok(at > 0, "capQueueEntries is in the card");
      let depth = 0;
      for (let i = file.indexOf("{", at); i < file.length; i += 1) {
        if (file[i] === "{") depth += 1;
        else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(at, i + 1); }
      }
      throw new Error("capQueueEntries has no closing brace");
    })() +
    "\n" + (() => {
      const at = file.indexOf("function queueAddNotice(plan, offered) {");
      assert.ok(at > 0, "queueAddNotice is in the card");
      let depth = 0;
      for (let i = file.indexOf("{", file.indexOf(")", at)); i < file.length; i += 1) {
        if (file[i] === "{") depth += 1;
        else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(at, i + 1); }
      }
      throw new Error("queueAddNotice has no closing brace");
    })() +
    "\nreturn { capQueueEntries, MAX_QUEUE_ENTRIES, queueAddNotice };\n})()", {});

/** The `start` method only, by balanced braces — `next:` appears much earlier in the file than the queue object. */
function startBody() {
  const at = file.indexOf("          start(items) {");
  assert.ok(at > 0, "start(items) is in the card");
  let depth = 0;
  for (let i = file.indexOf("{", at); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(at, i + 1); }
  }
  throw new Error("start(items) has no closing brace");
}

const entry = (i) => ({ url: "https://youtu.be/" + String(i).padStart(11, "a"), title: "item " + i });

test("the cap is 200, named, and used by start()", () => {
  assert.equal(cap.MAX_QUEUE_ENTRIES, 200);
  const start = startBody();
  // VQ-2.9 moved the ceiling into `planQueueAdd` so `start` and `add` share it; `start` still asks the planner, and
  // still shows the sentence, with the number from the constant.
  assert.match(start, /const plan = planQueueAdd\(\[\], accepted, arguments\[1\]\)/, "start() caps the accepted entries");
  assert.match(start, /const said = queueAddNotice\(plan, accepted\.length\)/, "and says so, once");
  assert.equal(cap.queueAddNotice({ skipped: 2 }, 5), "2 of 5 cannot be played",
    "the sentence is built in one place, from the plan's count");
  assert.equal(cap.queueAddNotice({ skipped: 0 }, 5), "", "and saying nothing is the only other answer");
});

test("260 entries become the first 200, and 60 are reported dropped", () => {
  const { entries, dropped } = cap.capQueueEntries(Array.from({ length: 260 }, (_, i) => entry(i)));
  assert.equal(entries.length, 200);
  assert.equal(dropped, 60);
  assert.equal(entries[199].title, "item 199", "the first 200, in order");
});

test("at or under the cap nothing is dropped and nothing is said", () => {
  for (const n of [0, 1, 199, 200]) {
    const { entries, dropped } = cap.capQueueEntries(Array.from({ length: n }, (_, i) => entry(i)));
    assert.equal(entries.length, n);
    assert.equal(dropped, 0, n + " entries are not a drop");
  }
});

test("the cap counts playable entries, because it runs after the allow-list", () => {
  const start = startBody();
  const allowAt = start.indexOf("items.map(watchEntry).filter(Boolean)");
  const capAt = start.indexOf("planQueueAdd([], accepted");
  assert.ok(allowAt > 0 && capAt > allowAt, "the allow-list runs first, the cap second");
});

test("a non-list is not an error", () => {
  // A value from the lifted function's realm has that realm's prototypes, so compare the data.
  for (const input of [null, undefined, 42, "nope"]) {
    const result = cap.capQueueEntries(input);
    assert.equal(JSON.stringify(result), JSON.stringify({ entries: [], dropped: 0 }), String(input));
  }
});

test("the number is shared, not typed twice", () => {
  const uses = file.match(/MAX_QUEUE_ENTRIES/g) || [];
  assert.ok(uses.length >= 2, "the constant is referenced, not hard-coded again (found " + uses.length + ")");
  assert.doesNotMatch(startBody(), /\b200\b/, "the call site does not repeat the literal");
});

console.log(`\nvideo-queue-cap (${passed} passed)`);
