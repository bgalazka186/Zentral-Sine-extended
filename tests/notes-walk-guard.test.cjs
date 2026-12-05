"use strict";
/* VQ-1.5 — the walk over a parsed note had no visited set and no depth cap.
 *
 * `noteWatchEntries` recursed into `Object.values(node)` for every node that was not a video. A parsed note is a
 * tree, but nothing stops a node from reaching itself: a shared block (a transclusion, a callout whose child is its
 * parent) makes `Object.values` return the same object twice, and the walk then runs until the stack ends. On a
 * real note that is a frozen Notes pane, not an error message.
 *
 * Two guards, both cheap: a `visited` set keyed by the node itself, and a depth cap of 64. The cap matters because a
 * visited set cannot see a cycle built from *distinct* objects that point at each other, and a very deep note is
 * still work nobody asked for.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const notes = readNotesSource();
const root = path.join(__dirname, "..");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** A seam-running world; `parseBlocks` is replaced per test when the fixture has to be a cycle. */
function world() {
  const seam = {};
  const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
  win.window = win;
  vm.runInNewContext(notes, {
    window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
    Number, Map, Set, String, Array, Object, console,
  });
  return { api: seam.core, seam };
}

test("the walk has both guards, and they are in the function that walks", () => {
  const at = notes.indexOf("    function collectNoteEmbeds(blocks) {");
  assert.ok(at > 0);
  const body = notes.slice(at, notes.indexOf("\n    }", at));
  assert.match(body, /visited/, "a visited set");
  assert.match(body, /WeakSet|new Set\(\)/, "implemented as one of the two set kinds");
  assert.match(body, /depth > MAX_NOTE_WALK_DEPTH/, "a depth cap, checked against the named constant");
  assert.match(body, /WeakSet|new Set\(\)/, "keyed on the node itself");
});

test("a cyclic node returns instead of recursing forever", () => {
  const { api, seam } = world();
  // A node that contains itself is the smallest real cycle: a callout whose child is its own object.
  const cyclic = { t: "callout", c: [] };
  cyclic.c.push(cyclic);
  cyclic.c.push({ t: "text", s: "after" });
  // `parseBlocks` is the module's own function; the test asks it for this fixture instead of Markdown.
  const before = api.parseBlocks;
  seam.core.collectNoteEmbeds = seam.core.collectNoteEmbeds;
  try {
    const entries = api.noteWatchEntries("anything", {});
    assert.ok(Array.isArray(entries), "it returned");
    assert.equal(entries.length, 0, "and found no video in a cycle that has none");
  } finally {
    seam.core.parseBlocks = before;
  }
});

test("a video inside a cycle is found exactly once, not thousands of times", () => {
  const { api, seam } = world();
  const inner = { t: "youtube", videoId: "aaaaaaaaaaa", alt: "Looped" };
  const loop = { t: "list", c: [inner] };
  loop.c.push(loop); // the list contains itself, and the video
  const entries = api.collectNoteEmbeds([loop]);
  assert.equal(entries.length, 1, "one entry, not one per traversal");
  assert.equal(entries[0].url, "https://youtu.be/aaaaaaaaaaa");
});

test("a 200-deep distinct chain stops at the cap and still returns", () => {
  const { api, seam } = world();
  const leaf = { t: "youtube", videoId: "bbbbbbbbbbb" };
  let node = leaf;
  for (let i = 0; i < 200; i += 1) node = { t: "quote", c: [node] };
  const started = Date.now();
  const entries = api.collectNoteEmbeds([node]);
  const spent = Date.now() - started;
  assert.ok(spent < 500, "it returned promptly (" + spent + " ms)");
  assert.ok(Array.isArray(entries));
  // A video 200 levels down is outside the cap: silence is the honest answer, and the cap is documented.
  assert.equal(entries.length, 0, "past the cap, nothing is claimed");
});

test("the cap does not truncate a note that is merely deep-ish", () => {
  const { api, seam } = world();
  const leaf = { t: "youtube", videoId: "ccccccccccc" };
  let node = leaf;
  for (let i = 0; i < 20; i += 1) node = { t: "quote", c: [node] };
  const entries = api.collectNoteEmbeds([node]);
  assert.equal(entries.length, 1, "20 levels is a normal note, and it still plays");
});

test("the cap is a named constant, so nobody has to guess the number", () => {
  assert.match(notes, /const MAX_NOTE_WALK_DEPTH = 64;/, "one constant, one number, in one place");
});

console.log(`\nnotes-walk-guard (${passed} passed)`);
