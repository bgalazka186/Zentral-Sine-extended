"use strict";
/* VQ-2.9 — the add model: `insertQueueEntries` decides where an entry goes and what the queue's index does.
 *
 * The bug this prevents is not hypothetical: `'next'` inserting at or before the playing index without moving the index
 * would make the card's "now playing" point at the wrong row, and its Next button skip a video. The index must follow
 * the entry, never the array position — and the lease/browser are not touched at all, which is why insertion cannot
 * restart the player.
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
  // The body starts after the parameter list, not at the first `{`: a default like `opts = {}` would otherwise be
  // taken for the body and the lift would stop one brace early.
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

const insertQueueEntries = vm.runInNewContext(`(function(){ ${lift("insertQueueEntries")}\nreturn insertQueueEntries; })()`, {});
/** VQ-2.1's key, lifted from the same file: the add model depends on it, so the test uses the real one. */
function keyBlock() {
  const start = file.indexOf("const MEDIA_KEY_YOUTUBE_MODES");
  const end = file.indexOf("function watchEntry(item) {");
  assert.ok(start > 0 && end > start, "the key is in the card");
  return file.slice(start, end).trimEnd();
}

const planQueueAdd = vm.runInNewContext(`(function(){
  ${keyBlock()};
  const MAX_QUEUE_ENTRIES = 200;
  ${lift("capQueueEntries")}
  ${lift("planQueueAdd")}
  ${lift("queueAddNotice")}
  return { planQueueAdd, queueAddNotice };
})()`, { URL });
const plan = planQueueAdd.planQueueAdd, notice = planQueueAdd.queueAddNotice;
const A = { title: "A" }, B = { title: "B" }, C = { title: "C" }, X = { title: "X" }, Y = { title: "Y" };
const titles = (list) => list.map((e) => e.title).join("");

test("'end' appends and never moves the index", () => {
  const r = insertQueueEntries([A, B, C], [X], "end", 1);
  assert.equal(titles(r.items), "ABCX");
  assert.equal(r.moved, 0, "the playing entry is still at index 1");
  assert.equal(r.added, 1);
});

test("'next' inserts after the playing entry", () => {
  const r = insertQueueEntries([A, B, C], [X, Y], "next", 1);
  assert.equal(titles(r.items), "ABXYC");
  assert.equal(r.moved, 0, "inserting after the cursor does not move it");
});

test("'next' on the last entry appends", () => {
  const r = insertQueueEntries([A, B], [X], "next", 1);
  assert.equal(titles(r.items), "ABX");
  assert.equal(r.moved, 0);
});

test("'next' at index 0 inserts after the playing entry, so the same entry stays playing", () => {
  const r = insertQueueEntries([A], [X, Y], "next", 0);
  assert.equal(titles(r.items), "AXY", "inserted right after the playing entry");
  assert.equal(r.moved, 0, "A is still at 0 — the insert went after it");
});

test("an index that is out of range is clamped, never a crash", () => {
  assert.equal(titles(insertQueueEntries([A], [X], "next", 99).items), "AX");
  assert.equal(titles(insertQueueEntries([A], [X], "next", -5).items), "XA", "a negative index is clamped to 0, not counted from the end");
  assert.equal(titles(insertQueueEntries([A], [X], "end", undefined).items), "AX");
});

test("nothing to insert is a no-op, and the input array is not mutated", () => {
  const original = [A, B];
  const r = insertQueueEntries(original, [], "next", 0);
  assert.equal(titles(r.items), "AB");
  assert.equal(r.added, 0);
  insertQueueEntries(original, [X], "next", 0);
  assert.equal(titles(original), "AB", "the caller's array is left alone");
});

test("a non-array queue or entry list is treated as empty, not thrown at", () => {
  assert.equal(insertQueueEntries(null, [X], "end", 0).added, 1);
  assert.equal(insertQueueEntries(undefined, undefined, "next", 0).added, 0);
});

const yt = (id, title) => ({ url: "https://youtu.be/" + id, src: "https://www.youtube-nocookie.com/embed/" + id, title });
const V1 = yt("aaaaaaaaaaa", "one"), V2 = yt("bbbbbbbbbbb", "two"), V3 = yt("ccccccccccc", "three");

test("the same video written two ways is one entry (VQ-2.2)", () => {
  const long = { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", src: "s", title: "the long form" };
  const p = plan([V1], [long]);
  assert.equal(p.kept.length, 0, "not queued twice");
  assert.equal(p.duplicates, 1);
  assert.equal(p.skipped, 1);
});

test("a channel and a VOD are different things, and case is not a difference", () => {
  const chan = { url: "https://www.twitch.tv/SomeStreamer", src: "c", title: "chan" };
  const same = { url: "https://twitch.tv/somestreamer", src: "c2", title: "chan again" };
  const vod = { url: "https://www.twitch.tv/videos/123456789", src: "v", title: "vod" };
  assert.equal(plan([chan], [same]).duplicates, 1);
  assert.equal(plan([chan], [vod]).duplicates, 0);
});

test("allowDuplicates lets the same video be queued twice, on purpose", () => {
  const p = plan([V1], [V1, V2], { allowDuplicates: true });
  assert.equal(p.kept.length, 2);
  assert.equal(p.duplicates, 0);
});

test("the cap is applied to the result, not to the request", () => {
  const full = Array.from({ length: 199 }, (_, i) => yt(String(i).padStart(11, "z"), "z" + i));
  const p = plan(full, [V1, V2, V3]);
  assert.equal(p.kept.length, 1, "one seat left");
  assert.equal(p.capped, 2);
  assert.equal(p.skipped, 2);
});

test("a queue already at the cap keeps nothing and says so", () => {
  const full = Array.from({ length: 200 }, (_, i) => yt(String(i).padStart(11, "z"), "z" + i));
  const p = plan(full, [V1]);
  assert.equal(p.kept.length, 0);
  assert.equal(p.capped, 1);
  assert.equal(notice(p, 1), "Only the first 200 were queued", "a full queue says the queue is full, not that the video is bad");
});

test("the notice counts everything skipped, in one sentence", () => {
  assert.equal(notice(plan([V1], [V1, V2]), 2), "Already queued", "a duplicate says so, and does not claim to be unplayable");
  assert.equal(notice(plan([V1], [V2]), 1), "", "nothing skipped, nothing said");
  assert.equal(notice(plan([], []), 0), "");
});

test("plan() judges duplicates and room only; unplayable items are dropped earlier, by the allow-list", () => {
  // `queueAdd` maps items through `watchEntry` first, which is where an unreadable URL is refused (with VQ-2.7's
  // reason). `plan` must not pretend to be that gate: it only counts what would collide and what would not fit.
  const p = plan([], [V1, { url: "not a url", title: "junk" }, null, V2]);
  assert.equal(p.kept.length, 3, "null is dropped, the other three are the caller's to have already vetted");
  assert.equal(p.skipped, 0, "nothing was skipped for a duplicate or for room");
});

test("start() and add() go through the same planner, key and ceiling", () => {
  // The claim in the comment is checked, because "one add model" is only true if the code says so.
  const queue = file.slice(file.indexOf("const watchQueue = {"), file.indexOf("state: () =>", file.indexOf("const watchQueue = {")));
  assert.match(queue, /const plan = planQueueAdd\(\[\], accepted, arguments\[1\]\)/, "start() plans from empty");
  assert.match(queue, /const plan = planQueueAdd\(watchItems, accepted, opts\)/, "add() plans against the live queue");
  assert.equal((queue.match(/acceptQueueItems\(items\)/g) || []).length, 2,
    "both paths use the one allow-list, and it reports reasons as well as entries");
  assert.match(queue, /insertQueueEntries\(watchItems, plan\.kept, opts\.where, watchIndex\)/,
    "a running queue is edited in place, not restarted");
  assert.match(queue, /if \(placed\.moved\) watchIndex \+= placed\.moved/, "the index follows the playing entry");
});

test("a running queue is never restarted by an add (the code checks before it starts)", () => {
  const at = file.indexOf("add(items, opts = {}) {");
  assert.ok(at > 0, "watchQueue.add exists");
  // From the body brace after the parameter list — `opts = {}` contains braces of its own.
  let depth = 0, end = at;
  const body = file.indexOf(") {", at) + 2;
  for (let i = body; i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) { end = i; break; } }
  }
  assert.ok(end > at, "the method body was found");
  const add = file.slice(at, end);
  const runningCheck = add.indexOf("if (!watchCard || !watchItems.length)");
  const start = add.indexOf("watchQueue.start(");
  assert.ok(runningCheck > 0 && start > runningCheck, "start() is reached only when no queue is running");
  assert.doesNotMatch(add.slice(0, runningCheck), /watchQueue\.start\(/, "nothing starts before the guard");
});

console.log(`\nvideo-queue-add (${passed} passed)`);
