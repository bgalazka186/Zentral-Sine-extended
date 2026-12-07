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

/** A top-level function, verbatim, by balanced braces — the parameter list is skipped so `opts = {}` is not the body. */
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

/** The ceiling and the two functions that speak about it, verbatim, from the card. */
const cap = vm.runInNewContext(
  "(function(){\n" +
    /const MAX_QUEUE_ENTRIES = \d+;/.exec(file)[0] + "\n" +
    file.slice(file.indexOf("const SKIP_WORDS = {"), file.indexOf("function summariseSkips(")) +
    lift("capQueueEntries") + "\n" + lift("summariseSkips") + "\n" + lift("queueAddNotice") + "\n" +
    "return { capQueueEntries, MAX_QUEUE_ENTRIES, queueAddNotice };\n})()", {});

/** The `start` method only, by balanced braces — `next:` appears much earlier in the file than the queue object. */
function startBody() {
  const at = file.indexOf("          start(items, opts = {}) {");
  assert.ok(at > 0, "start(items) is in the card");
  let depth = 0;
  // The BODY brace, not the first one: the signature ends with a default option object, and a walk that starts at its
    // `{` ends the method three characters later. `\) \{` is the end of the parameter list.
  for (let i = file.indexOf("{", file.indexOf(") {", at)); i < file.length; i += 1) {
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
  // VQ-1.24: `start()` folds the note's own skips into the same one notice, so this call is now joined with
  // `noteQueueNotice`; the rule is still that the sentence is built once, with the reasons, and shown once.
  assert.match(start, /queueAddNotice\(plan, offered, reasons\)/, "and says so, once, with the reasons");
  assert.equal(cap.queueAddNotice({ skipped: 1, duplicates: 0, capped: 0 }, 5, ["clip"]), "1 of 5 cannot be played: clip",
    "the refusal sentence is built in one place, from the codes");
  assert.equal(cap.queueAddNotice({ skipped: 60, duplicates: 0, capped: 60 }, 260, []),
    "Only the first 200 were queued", "a full queue says the queue is full, with the number from the constant");
  assert.equal(cap.queueAddNotice({ skipped: 0, duplicates: 0, capped: 0 }, 5, []), "",
    "and saying nothing is the only other answer");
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
  const allowAt = start.indexOf("acceptQueueItems(items)");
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
