"use strict";
/* VQ-2.8 — an unlabelled entry is numbered, never named after its URL path.
 *
 * `watchEntry` fell back to `u.pathname`, so a queue row read "watch" or "/embed/…" — the address leaking into a place
 * that should read like a name. And every unlabelled video in a note was "YouTube video", which tells the owner
 * nothing about which one is which. Both become "YouTube video 3" / "Twitch video 3": numbered by position in the
 * batch, so two rows are never identical and never a URL.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/* ---------------- Video ---------------- */
const file = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");

function lift(source, name) {
  const at = source.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} is missing`);
  let parens = 0, from = source.indexOf("(", at);
  for (let i = from; i < source.length; i += 1) {
    if (source[i] === "(") parens += 1;
    else if (source[i] === ")") { parens -= 1; if (parens === 0) { from = i; break; } }
  }
  let depth = 0;
  for (let i = source.indexOf("{", from); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) return source.slice(at, i + 1); }
  }
  throw new Error(`${name} has no closing brace`);
}

const titles = vm.runInNewContext(`(function(){ ${lift(file, "placeholderTitle")}
  ${lift(file, "entryTitle")}
  return { placeholderTitle, entryTitle }; })()`, {});
const placeholderTitle = titles.placeholderTitle, entryTitle = titles.entryTitle;

test("a placeholder is the provider and a number, in words", () => {
  assert.equal(placeholderTitle("yt", 3), "YouTube video 3");
  assert.equal(placeholderTitle("tw:v", 2), "Twitch video 2");
  assert.equal(placeholderTitle("tw:c", 1), "Twitch channel 1");
});

test("a missing or nonsense position still gives a name, never 'undefined'", () => {
  for (const n of [0, -1, undefined, null, NaN, "x"]) {
    const title = placeholderTitle("yt", n);
    assert.match(title, /^YouTube video( \d+)?$/, String(n) + " -> " + title);
    assert.doesNotMatch(title, /undefined|NaN|null/);
  }
});

test("a real title wins, trimmed, and never becomes a placeholder", () => {
  assert.equal(entryTitle({ title: "  A talk  " }, "yt", 3), "A talk");
  assert.equal(entryTitle({ title: "" }, "yt", 3), "YouTube video 3");
  assert.equal(entryTitle({}, "tw:c", 2), "Twitch channel 2");
});

test("the entry's title is not built from the pathname any more", () => {
  const at = file.indexOf("return { src, url: u.href, title:");
  assert.ok(at > 0, "the entry builder is where this test expects it");
  const line = file.slice(at, file.indexOf("\n", at));
  assert.doesNotMatch(line, /pathname/, "no URL path in a title: " + line);
  assert.match(line, /entryTitle\(/, "it goes through the one title function");
});

/* ---------------- Notes ---------------- */
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const notes = readNotesSource();

test("two unlabelled embeds in a note are two different rows", () => {
  const seam = {};
  const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
  win.window = win;
  vm.runInNewContext(notes, {
    window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
    Number, Map, Set, String, Array, Object, console,
  });
  const body = "![](https://youtu.be/aaaaaaaaaaa)\n\ntext\n\n![](https://youtu.be/bbbbbbbbbbb)";
  const entries = seam.core.noteQueueEntries(body);
  assert.equal(entries.length, 2);
  // Cross-realm, so compare the data (the notes module runs in its own vm context).
  assert.equal(JSON.stringify(entries.map((e) => e.title)), JSON.stringify(["YouTube video 1", "YouTube video 2"]),
    "numbered in reading order, so the owner can tell which is which: " + JSON.stringify(entries.map((e) => e.title)));
});

test("a labelled embed keeps its label", () => {
  const seam = {};
  const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
  win.window = win;
  vm.runInNewContext(notes, {
    window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
    Number, Map, Set, String, Array, Object, console,
  });
  const body = "![A talk](https://youtu.be/aaaaaaaaaaa)\n\n![](https://youtu.be/bbbbbbbbbbb)";
  const entries = seam.core.noteQueueEntries(body);
  assert.equal(JSON.stringify(entries.map((e) => e.title)), JSON.stringify(["A talk", "YouTube video 1"]),
    "the placeholder counts only the unnamed ones, so the label and the number do not collide");
});

console.log(`\nmedia-placeholder-titles (${passed} passed)`);
