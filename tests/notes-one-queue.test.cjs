"use strict";
/* VQ-1.4 — two menu rows, two readers, two different queues for one note.
 *
 * "Play embeds in Video" walked the parsed tree (`noteWatchEntries`): it found `![](…)`, ```` ```youtube ```` blocks
 * and an embedded player, in tree order. "Play this playlist in Video" read numbered lines (`playlistNoteEntries`).
 * A note that has both therefore gave the owner two different queues from the same note, and the row he chose
 * decided which half he lost. One function, `noteQueueEntries`, returns list lines plus embeds in **document
 * order**, deduplicated, and both rows call it.
 *
 * The module publishes its own test seam (`window.__zentralNotesTestSeam.core`), so this test calls the real
 * functions with the real parser instead of re-assembling them — that is the only way the block/line merge below
 * can be believed.
 */
const assert = require("node:assert/strict");
const vm = require("node:vm");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const notes = readNotesSource();
const seam = {};
const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
win.window = win;
vm.runInNewContext(notes, {
  window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
  Number, Map, Set, String, Array, Object, console,
});
const api = seam.core;

// Objects from the notes module's vm realm have that realm's prototypes, so `deepEqual` compares them by
// identity. Compare the data, not the realm.
const same = (actual, expected, message) => assert.equal(JSON.stringify(actual), JSON.stringify(expected), message);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const NOTE = [
  "# Evening",
  "",
  "1. [First list item](https://youtu.be/aaaaaaaaaaa)",
  "2. [Second list item](https://www.twitch.tv/somestreamer)",
  "",
  "Some prose between the list and the embed.",
  "",
  "![](https://youtu.be/bbbbbbbbbbb)",
  "",
  "3. [Last list item](https://www.twitch.tv/videos/123456789)",
].join("\n");

test("both readers are still there, and each one alone loses half of this note", () => {
  const embeds = api.noteWatchEntries(NOTE, {});
  const list = api.playlistNoteEntries(NOTE);
  same(embeds.map((e) => e.url), ["https://youtu.be/bbbbbbbbbbb"], "the tree reader finds only the embed");
  // VQ-1.3 gave the line reader the other Markdown shapes, so a bare `![](address)` line is a line too — which
  // is exactly why the embed is de-duplicated rather than played twice below.
  same(list.map((e) => e.url), [
    "https://youtu.be/aaaaaaaaaaa",
    "https://www.twitch.tv/somestreamer",
    "https://youtu.be/bbbbbbbbbbb",
    "https://www.twitch.tv/videos/123456789",
  ], "the line reader sees the list lines and the bare image line");
});

test("one function returns both, in document order", () => {
  const queue = api.noteQueueEntries(NOTE, {});
  same([...queue.map((e) => e.url)], [
    "https://youtu.be/aaaaaaaaaaa",
    "https://www.twitch.tv/somestreamer",
    "https://youtu.be/bbbbbbbbbbb",
    "https://www.twitch.tv/videos/123456789",
  ], "list line, list line, embed, list line — the order they appear in the note");
  // An embed with no label carries the reader's existing fallback; VQ-2.8/VQ-7.3 improve it, not this task.
  same(queue.map((e) => e.title), ["First list item", "Second list item", "Video", "Last list item"]);
});

test("the same address written twice is queued once", () => {
  const note = [
    "1. [Once](https://youtu.be/bbbbbbbbbbb)",
    "",
    "![](https://youtu.be/bbbbbbbbbbb)",
    "",
    "2. [Also once](https://www.twitch.tv/somestreamer)",
    "3. [Same again](https://www.twitch.tv/somestreamer)",
  ].join("\n");
  const queue = api.noteQueueEntries(note, {});
  same(queue.map((e) => e.url), ["https://youtu.be/bbbbbbbbbbb", "https://www.twitch.tv/somestreamer"],
    "one entry per address, whichever way it was written");
  assert.equal(queue[0].title, "Once", "the first written title wins");
});

test("the two forms of one video are still two entries — that is VQ-2.2, not this task", () => {
  // Recorded deliberately: de-duplication here is by address, and `youtu.be/X` and `youtube.com/watch?v=X` are two
  // strings for one video. Canonical keys (`yt:<id>`) are VQ-2.1/VQ-2.2 and will collapse these; asserting it now
  // would either fail or make this test lie about what is implemented.
  const queue = api.noteQueueEntries(
    "1. [A](https://youtu.be/aaaaaaaaaaa)\n2. [B](https://www.youtube.com/watch?v=aaaaaaaaaaa)", {});
  assert.equal(queue.length, 2, "two addresses until VQ-2.2 dedupes by canonical key");
});

test("a note with no playable thing gives an empty queue, not an error", () => {
  same(api.noteQueueEntries("Just prose, no media.", {}), []);
  same(api.noteQueueEntries("", {}), []);
});

test("a saved queue round-trips through the same function", () => {
  const items = [
    { url: "https://youtu.be/aaaaaaaaaaa", title: "Foo [live] set" },
    { url: "https://www.twitch.tv/somestreamer", title: "Live: someone" },
  ];
  const body = api.playlistNoteBody(items, { title: "Watch queue" });
  const queue = api.noteQueueEntries(body, {});
  same(queue.map((e) => [e.url, e.title]), items.map((i) => [i.url, i.title]),
    "what was saved is what both rows would start");
});

test("both menu rows now call the same function", () => {
  // The seam, checked where it is written: two rows, one reader, so the two can no longer disagree.
  const start = notes.indexOf("const queue = window.ZentralVideoPreview?.watchQueue;");
  const end = notes.indexOf("return noteHeader.length ? [...noteHeader, ...items] : items;", start);
  assert.ok(start > 0 && end > start, "the menu block is still where it was");
  const block = notes.slice(start, end);
  const calls = block.match(/noteQueueEntries\(/g) || [];
  // One read, two rows: the point is that the note is read once, so neither row can disagree with the other.
  assert.equal(calls.length, 1, "the note is read once through `noteQueueEntries` (found " + calls.length + ")");
  const starts = (block.match(/queue\.start\(queued/g) || []).length;
  assert.equal(starts, 2, "both rows start that same queue (found " + starts + ")");
  assert.doesNotMatch(block, /noteWatchEntries\(/, "the embed reader is no longer called directly from the menu");
  assert.doesNotMatch(block, /playlistNoteEntries\(/, "and neither is the list reader");
  assert.match(block, /Play embeds in Video/);
  assert.match(block, /Play this playlist in Video/);
});

console.log(`\nnotes-one-queue (${passed} passed)`);
