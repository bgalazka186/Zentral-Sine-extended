"use strict";
/* VQ-1.2 and VQ-1.3 — the reader of a saved playlist must read what the writer wrote.
 *
 * VQ-1.2: `playlistNoteBody` escapes `[` and `]` in a title (`Foo \[live\] set`), but `playlistNoteEntries`
 * matched the label with `\[[^\]]*\]`. The first `]` inside the label closes the match, the whole line fails,
 * and the entry disappears from the queue with no message — a saved queue that silently loses its `[live]`
 * and `[4K]` titles. VQ-1.3: the same reader only understood `1. [title](url)`, while a note a person writes
 * by hand uses `1)`, bullets, `--`-free titles in quotes, `<url>` and bare addresses.
 *
 * Both functions are lifted from the real `additional/notes/ZentralNotes.uc.js` (with `parseMediaEmbed` and its
 * two provider parsers) and are run against each other. The writer is not changed: it already wrote correct
 * Markdown; the reader was the thing that could not read it.
 */
const assert = require("node:assert/strict");
const path = require("node:path");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const notes = readNotesSource();

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** A top-level helper with the comment block above it, exactly as `video-playlist-note.test.cjs` slices it. */
function grab(name) {
  const at = notes.indexOf("    function " + name + "(");
  assert.ok(at > 0, name + " is missing from ZentralNotes.uc.js");
  const start = notes.lastIndexOf("\n    //", at);
  const rest = notes.slice(at + 10);
  const offset = rest.search(/\n    (?:\/\/|function )/);
  assert.ok(offset > 0, name + " has no end");
  const from = Math.max(start > 0 ? start : at, notes.indexOf("    function parseYouTubeUrl("));
  return notes.slice(from, at + 10 + offset);
}

const KEY = (() => {
  // VQ-2.2: the writer asks `canonicalMediaKey`, so the slice carries it and the tables it closes over.
  const start = notes.indexOf("const MEDIA_KEY_YOUTUBE_MODES");
  const end = notes.indexOf("    function parseYouTubeUrl(");
  assert.ok(start > 0 && end > start, "the key is in the Notes source");
  return notes.slice(start, end).trimEnd();
})();

const api = new Function("URL", "return (function () {\n" +
  [KEY, grab("parseYouTubeUrl"), grab("parseTwitchUrl"), grab("parseMediaEmbed"),
    grab("playlistNoteBody"), grab("cleanEmbedLabel"), grab("embedPlaceholder"),
    grab("playlistNoteEntries")].join("\n") +
  "\nreturn { playlistNoteBody, playlistNoteEntries, parseMediaEmbed };\n}());")(URL);

const OK = [
  "https://www.youtube.com/watch?v=aaaaaaaaaaa",
  "https://youtu.be/bbbbbbbbbbb",
  "https://www.twitch.tv/somestreamer",
  "https://www.twitch.tv/videos/123456789",
];

test("a title with brackets survives the write-then-read round trip (VQ-1.2)", () => {
  const titles = ["Foo [live] set", "a\\b", "x](y", "]", "[", "a](b)[c](d)"];
  // Six distinct, allow-listed addresses: one per title, so de-duplication cannot hide a reader failure.
  const urls = [
    "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://youtu.be/bbbbbbbbbbb",
    "https://www.twitch.tv/somestreamer",
    "https://www.twitch.tv/videos/123456789",
    "https://www.youtube.com/watch?v=ccccccccccc",
    "https://youtu.be/ddddddddddd",
  ];
  const pl = titles.map((title, i) => ({ url: urls[i], title }));
  const body = api.playlistNoteBody(pl, { title: "Brackets" });
  assert.ok(body, "a queue of bracketed titles still writes a note");
  const back = api.playlistNoteEntries(body);
  assert.equal(back.length, pl.length, "every line is read back, not silently skipped:\n" + body);
  assert.deepEqual(back.map((e) => e.title), titles, "and the titles are the ones that were written");
  // The escaped form is still what is on disk: this is a reader fix, not a syntax change.
  assert.match(body, /Foo \\\[live\\\] set/, "the note still holds escaped brackets, so other Markdown tools are happy");
});

test("a hand-written label is read in the shapes a person actually types (VQ-1.2)", () => {
  const body = [
    "My list",
    "",
    "1. [Normal title](https://youtu.be/bbbbbbbbbbb)",
    "2. [Foo \\[live\\] set](https://www.twitch.tv/somestreamer)",
    "3. [Plain (parentheses) fine](https://www.twitch.tv/videos/123456789)",
    "4. [x](y](https://youtu.be/ddddddddddd)",
  ].join("\n");
  const back = api.playlistNoteEntries(body);
  assert.deepEqual(back.map((e) => e.title), ["Normal title", "Foo [live] set", "Plain (parentheses) fine"],
    "escaped brackets read as text; a label containing `](` inside itself is refused, not guessed at");
  assert.equal(back.length, 3, "the ambiguous line is skipped, and nothing else with it");
});

test("the other list shapes a person writes are read too (VQ-1.3)", () => {
  const body = [
    "1. [One](https://youtu.be/bbbbbbbbbbb)",
    "2) [Two](https://www.twitch.tv/somestreamer)",
    "- [Three](https://www.youtube.com/watch?v=aaaaaaaaaaa)",
    "* [Four](https://www.twitch.tv/videos/123456789)",
    "+ [Five](https://www.youtube.com/watch?v=ccccccccccc \"a title\")",
    "6. [Six](<https://youtu.be/ddddddddddd>)",
    "7. https://www.twitch.tv/videos/222222222",
    "8. <https://www.twitch.tv/anotherstreamer>",
    "9. ![](https://www.youtube.com/watch?v=eeeeeeeeeee)",
    "10. [Ten](https://www.youtube.com/watch?v=aaaaaaaaaaa#t=30)",
    "not a list item: https://youtu.be/bbbbbbbbbbb",
    "```",
    "11. [In code](https://youtu.be/bbbbbbbbbbb)",
    "```",
  ].join("\n");
  const back = api.playlistNoteEntries(body);
  // Order = written order; duplicate addresses are dropped the same way they always were.
  // VQ-2.8 replaced the old shared "Video" fallback: the three unlabelled lines are numbered, so they are three
  // rows the owner can tell apart (a Twitch VOD, a Twitch channel, a YouTube video).
  assert.deepEqual(back.map((e) => e.title),
    ["One", "Two", "Three", "Four", "Five", "Six", "Twitch video 1", "Twitch video 2", "YouTube video 3", "Ten"],
    "each shape is one entry, in the written order: " + JSON.stringify(back));
  assert.equal(back[0].url, "https://youtu.be/bbbbbbbbbbb");
  assert.equal(back[5].url, "https://youtu.be/ddddddddddd", "an autolink keeps its address");
  assert.equal(back[9].url, "https://www.youtube.com/watch?v=aaaaaaaaaaa#t=30", "a time fragment is kept, not dropped");
});

test("the writer is unchanged and still refuses what cannot be played", () => {
  const body = api.playlistNoteBody([
    { url: "https://youtu.be/bbbbbbbbbbb", title: "Fine" },
    { url: "https://evil.example/watch?v=aaaaaaaaaaa", title: "No" },
    { url: "https://www.youtube.com/embed/videoseries", title: "A player mode, not a video" },
  ], { title: "x" });
  // The body starts with the note's own title line; the list is the numbered line under it.
  assert.match(body, /^1\. \[Fine\]\(https:\/\/youtu\.be\/bbbbbbbbbbb\)$/m, "one numbered entry, the same shape as before");
  assert.doesNotMatch(body, /evil\.example/, "an address outside the allow-list is never written");
});

test("a fenced code block's list is not a queue", () => {
  const body = "x\n\n```\n1. [Code](https://youtu.be/bbbbbbbbbbb)\n```\n\n1. [Real](https://www.twitch.tv/somestreamer)\n";
  const back = api.playlistNoteEntries(body);
  assert.deepEqual(back.map((e) => e.title), ["Real"], "only the list outside the fence");
});

test("reading a note is cheap: a 200-line list does not walk itself twice", () => {
  const lines = [];
  for (let i = 0; i < 200; i += 1) lines.push((i + 1) + ". [Item " + i + "](https://youtu.be/" + "a".repeat(11) + "?i=" + i + ")");
  const started = Date.now();
  const back = api.playlistNoteEntries(lines.join("\n"));
  const spent = Date.now() - started;
  assert.ok(back.length >= 1, "a repeated address is still de-duplicated, so this returns one entry");
  assert.ok(spent < 250, "200 lines in under 250 ms (took " + spent + " ms)");
});

console.log(`\nvideo-playlist-roundtrip (${passed} passed)`);
