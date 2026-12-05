"use strict";
/* VQ-2.2 — the same video, written two ways, is one entry.
 *
 * VQ-2.1 gave the identity (`canonicalMediaKey`). This is where it has to be *used*: the Video card's add model, the
 * Notes queue merge, and the saved-playlist writer all compared raw strings, so a queue could hold `youtu.be/X` and
 * `youtube.com/watch?v=X` as two rows, and a saved queue could write both lines.
 *
 * A skipped duplicate shows "Already queued" — the owner must be able to tell "I already have this" from "that link is
 * broken". `video.queue.allow_duplicates` (default off) turns the behaviour off.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const root = path.join(__dirname, "..");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/* ---------------- Notes: the merge and the writer ---------------- */
const seam = {};
const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
win.window = win;
vm.runInNewContext(readNotesSource(), {
  window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
  Number, Map, Set, String, Array, Object, console,
});
const notes = seam.core;

test("a note listing one video two ways queues it once", () => {
  const body = [
    "1. [Short link](https://youtu.be/aaaaaaaaaaa)",
    "2. [Long link](https://www.youtube.com/watch?v=aaaaaaaaaaa&t=30)",
    "3. [Another](https://youtu.be/bbbbbbbbbbb)",
  ].join("\n");
  const entries = notes.noteQueueEntries(body);
  assert.equal(JSON.stringify(entries.map((e) => e.url)),
    JSON.stringify(["https://youtu.be/aaaaaaaaaaa", "https://youtu.be/bbbbbbbbbbb"]), "two videos, two rows");
});

test("a saved queue writes one line even when the queue held two spellings", () => {
  const body = notes.playlistNoteBody([
    { url: "https://youtu.be/aaaaaaaaaaa", title: "short" },
    { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: "long" },
    { url: "https://www.twitch.tv/SomeStreamer", title: "live" },
    { url: "https://twitch.tv/somestreamer", title: "same live, other case" },
  ], { title: "Watch queue" });
  const lines = body.split("\n").filter((line) => /^\d+\./.test(line));
  assert.equal(lines.length, 2, "one YouTube line and one Twitch line:\n" + lines.join("\n"));
});

test("the note reader still reads what the writer wrote, after key-based de-duplication", () => {
  const items = [
    { url: "https://youtu.be/aaaaaaaaaaa", title: "one" },
    { url: "https://www.youtube.com/watch?v=bbbbbbbbbbb", title: "two" },
    { url: "https://www.twitch.tv/somestreamer", title: "three" },
  ];
  const back = notes.playlistNoteEntries(notes.playlistNoteBody(items, { title: "Q" }));
  assert.equal(back.length, 3);
  assert.equal(JSON.stringify(back.map((e) => notes.canonicalMediaKey(e.url))),
    JSON.stringify(["yt:aaaaaaaaaaa", "yt:bbbbbbbbbbb", "tw:c:somestreamer"]));
});

/* ---------------- Video: the add model ---------------- */
const file = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");

test("the Video add model asks the key, and the notice says 'Already queued'", () => {
  const planAt = file.indexOf("function planQueueAdd(");
  const plan = file.slice(planAt, file.indexOf("function queueAddNotice("));
  assert.match(plan, /canonicalMediaKey\(entry\.url\)/, "de-duplication is by key");
  assert.match(plan, /allowDuplicates/, "the preference reaches the planner");
  const add = file.slice(file.indexOf("add(items, opts = {}) {"), file.indexOf("next: () => playWatch", file.indexOf("add(items, opts = {}) {")));
  assert.match(add, /notifyQueue\(/, "a skip is said out loud");
});

test("'Already queued' and 'cannot be played' are different sentences, chosen per reason", () => {
  const at = file.indexOf("function queueAddNotice(");
  let depth = 0, body = "";
  for (let i = file.indexOf("{", at); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) { body = file.slice(at, i + 1); break; } }
  }
  assert.match(body, /Already queued/, "duplicates get their own words");
  assert.match(body, /summariseSkips\(reasons/, "unplayable items go through the reason summary (VQ-1.7)");
  assert.match(file.slice(file.indexOf("function summariseSkips("), file.indexOf("function queueAddNotice(")),
    /cannot be played/, "and that summary is where the sentence lives");

});
