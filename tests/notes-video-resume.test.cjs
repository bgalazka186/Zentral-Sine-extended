"use strict";
/* §10.4 — a Notes video remembers where it stopped, per note, across a restart.
 *
 * The owner's answer decided three things this file pins:
 *   - the position is stored PER NOTE (`meta.json` → `videoPositions`), so it survives a restart;
 *   - moving the note between folders keeps it, and so does putting the note in the Trash — only
 *     the note leaving the Trash for good drops it;
 *   - one note with two videos keeps two positions: the key is the note AND the video.
 *
 * Everything here is pure: no DOM, no prefs, no disk. The store integration (the key really lands
 * in meta.json, and a trashed note keeps it) is a separate assertion at the end, read from the
 * Notes source, so the two halves cannot drift apart.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
// The same reader every other Notes test uses: after the lazy-load split the "Notes source" is the
// main file plus its chunks, and a test must never read one file and call it the source.
const { readNotesSource } = require("./helpers/read-notes-source.cjs");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "additional/notes/ZentralNotesResume.js"), "utf8");
const win = {};
// `runInNewContext` gives the module its own `Object`, so its objects have a different prototype
// than this file's: `assert.deepEqual` then reports "same structure but not reference-equal". The
// module is loaded through `vm` for isolation, so its results are compared by their JSON, which is
// exactly what `meta.json` stores.
vm.runInNewContext(source, { window: win, URL, Number, Math, String, Object, Array, RegExp, JSON, console });
const plain = (value) => JSON.parse(JSON.stringify(value));
const same = (actual, expected, message) => assert.deepEqual(plain(actual), expected, message);
const R = win.ZentralNotesResume;

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

const NOTE = "nabc-1234", OTHER = "nzzz-9999";
const YT = "dQw4w9WgXcQ", YT2 = "aB3dE6gH9jK";

test("a position is a played whole second, and nothing else", () => {
  assert.equal(R.cleanResumeSeconds(83.9), 83);
  assert.equal(R.cleanResumeSeconds("12"), 12);
  for (const nothing of [0, -5, NaN, Infinity, null, undefined, "", "later", {}, []]) {
    assert.equal(R.cleanResumeSeconds(nothing), 0, JSON.stringify(nothing) + " is not a position");
  }
  assert.equal(R.cleanResumeSeconds(1e9), R.RESUME_MAX_SECONDS, "a stored second is bounded");
});

test("the key is the provider item, from the same allow-list the embeds use", () => {
  // Every shape of the same YouTube video is one key, so a note that links `youtu.be` and another
  // that embeds `/watch?v=` resume at the same second.
  for (const shape of [
    YT,
    "https://youtu.be/" + YT,
    "https://www.youtube.com/watch?v=" + YT,
    "https://m.youtube.com/watch?v=" + YT + "&t=30",
    "https://www.youtube.com/shorts/" + YT,
    "https://www.youtube-nocookie.com/embed/" + YT,
    "youtube:" + YT,
  ]) assert.equal(R.cleanResumeKey(shape), "youtube:" + YT, shape);
  // Twitch: a channel and a VOD are different items, and the player URL is the same item as the page.
  assert.equal(R.cleanResumeKey("https://www.twitch.tv/someone"), "twitch:channel=someone");
  assert.equal(R.cleanResumeKey("https://twitch.tv/videos/123456"), "twitch:video=123456");
  assert.equal(R.cleanResumeKey("twitch:video=123456"), "twitch:video=123456");
  assert.equal(R.cleanResumeKey("https://player.twitch.tv/?video=v123456&parent=player.twitch.tv"),
    "twitch:video=123456");
  // Nothing that cannot be played, and nothing that carries a credential, a port or another scheme.
  for (const bad of ["", "http://youtu.be/" + YT, "https://user:pw@youtu.be/" + YT,
    "https://youtu.be:8443/" + YT, "https://example.com/watch?v=" + YT, "javascript:alert(1)",
    "https://youtu.be/not-an-id"]) assert.equal(R.cleanResumeKey(bad), "", bad);
});

test("a player source gives the same key as the address it was built from", () => {
  assert.equal(R.resumeKeyForSource("https://www.youtube-nocookie.com/embed/" + YT + "?autoplay=1"),
    "youtube:" + YT);
  assert.equal(R.resumeKeyForSource("https://player.twitch.tv/?channel=someone&parent=player.twitch.tv&autoplay=true"),
    "twitch:channel=someone");
  assert.equal(R.resumeKeyForSource("https://player.twitch.tv/?video=v99&parent=player.twitch.tv"),
    "twitch:video=99");
});

test("one note with two videos keeps two positions, and the table is never mutated", () => {
  const empty = {};
  const one = R.withResumePosition(empty, NOTE, "youtube:" + YT, 83.9);
  same(empty, {}, "the table handed in is not touched");
  const two = R.withResumePosition(one, NOTE, "twitch:channel=someone", 30);
  same(two, { [NOTE]: { ["youtube:" + YT]: 83, ["twitch:channel=someone"]: 30 } });
  assert.equal(R.resumeSeconds(two, NOTE, "youtube:" + YT), 83);
  assert.equal(R.resumeSeconds(two, NOTE, "twitch:channel=someone"), 30);
  // The same video in another note is another position: that is the "per note" the owner asked for.
  const shared = R.withResumePosition(two, OTHER, "youtube:" + YT, 12);
  assert.equal(R.resumeSeconds(shared, OTHER, "youtube:" + YT), 12);
  assert.equal(R.resumeSeconds(shared, NOTE, "youtube:" + YT), 83);
  assert.equal(R.resumeSeconds(shared, "nnot-a-note-1", "youtube:" + YT), 0, "an unknown note starts at 0");
});

test("a finished video, a zero and a missing note all mean \"start from the beginning\"", () => {
  const table = R.withResumePosition({}, NOTE, "youtube:" + YT, 83);
  same(R.withResumePosition(table, NOTE, "youtube:" + YT, 0), {}, "0 removes the entry");
  assert.equal(R.resumeSeconds({}, NOTE, "youtube:" + YT), 0);
  // A poll reporting the same second twice is a no-op: meta.json must not be marked dirty for it.
  same(R.withResumePosition(table, NOTE, "youtube:" + YT, 83), plain(table));
});

test("the table is bounded, drops junk, and forgets a note on request", () => {
  let table = {};
  for (let i = 0; i < R.RESUME_MAX_ENTRIES + 25; i++) {
    table = R.withResumePosition(table, "nid" + i.toString(36).padStart(4, "0") + "-aaaa", "youtube:" + YT, i + 1);
  }
  const count = Object.keys(table).length;
  assert.equal(count, R.RESUME_MAX_ENTRIES, "the bound holds: " + count);
  // The junk that a hand-edited or damaged file can contain is dropped, never carried forward.
  const cleaned = R.cleanResumeTable({ ...table, "not-a-note": { ["youtube:" + YT]: 10 }, [NOTE]: { "http://x": 5, ["youtube:" + YT2]: 7 } });
  assert.equal(Object.hasOwn(cleaned, "not-a-note"), false);
  same(cleaned[NOTE], { ["youtube:" + YT2]: 7 });
  same(R.cleanResumeTable(null), {});
  // Forget one note out of a full table: the OTHERS stay (a forget must not empty the file).
  const forgotten = R.withoutNotePositions(cleaned, NOTE);
  assert.equal(Object.hasOwn(forgotten, NOTE), false, "the note's table is gone");
  assert.equal(Object.keys(forgotten).length, Object.keys(cleaned).length - 1, "every other note stays");
  assert.equal(R.withResumePosition(cleaned, NOTE, "youtube:" + YT2, 0)[NOTE], undefined);
});

test("the store keeps the position while the note is only in the Trash", () => {
  const notes = readNotesSource();
  // 1. the key is a per-note map, so `mergeMeta` merges it per note instead of letting one window win.
  assert.match(notes, /const META_PER_NOTE_KEYS = Object\.freeze\(\[[^\]]*"videoPositions"/,
    "videoPositions is merged per note across windows");
  // 2. it is read back from meta.json (otherwise a restart loses every position).
  assert.match(notes, /meta\.videoPositions = RESUME\.cleanResumeTable\(raw\.videoPositions\)/);
  // 3. trashing a note does NOT clear it (the owner's answer: trash clears it only when it is emptied).
  const trash = notes.slice(notes.indexOf("        trash(id) {"), notes.indexOf("        restore(id) {"));
  assert.ok(trash.length > 0);
  assert.equal(/videoPositions/.test(trash), false, "trash(id) must not touch positions");
  // 4. leaving the Trash for good does clear it, at the one door every permanent delete uses.
  const removeFiles = notes.slice(notes.indexOf("      function removeNoteFiles(id) {"),
    notes.indexOf("      // \"Delete to the system Trash\""));
  assert.match(removeFiles, /forgetVideoPositions\(id\)/,
    "removeNoteFiles is the single place a note stops existing");
  passed++;
  console.log("ok - the store keeps the position through Trash and drops it on permanent delete");
});

console.log(`\nnotes-video-resume (${passed} passed)`);
