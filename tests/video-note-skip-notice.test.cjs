'use strict';
/* VQ-1.24: "a saved or restored queue silently loses entries that fail the allow-list. When `playlistNoteEntries` or the
 * restore drops a line, the owner must see 'N lines skipped' with reason codes, not an unexplained shorter queue. Test
 * with a note containing one bad line."
 *
 * WHERE THE LOSS HAPPENS, and why it used to be invisible:
 *
 *   noteQueueEntries(n.body)            the note's own reader: a line the reader refuses is not returned at all
 *     -> queued                         and the header menu says "Play this playlist in Video" on what is left
 *       -> watchQueue.start(queued)     the card's allow-list and its ceiling run again, and refused silently
 *
 * Two filters, two silences, and the note menu cannot tell the owner which one shortened his note. The fix makes both
 * report: `playlistNoteEntries` takes a `diagnostics` array and pushes `{url, reason}` for every queue-shaped line it
 * refuses; `noteQueueEntries` carries `diagnostics` and `survivors`; the menu hands both to the card, which counts by
 * ADDRESS (`canonicalMediaKey`, the same key VQ-2.2 made one-video-one-row both sides) and prints one sentence.
 *
 * The real readers are lifted out of the two modules below, so this asserts the shipped code, not a copy.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const notes = readNotesSource();
const video = fs.readFileSync(path.join(__dirname, "..", "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");

function grab(source, name) {
  const at = source.indexOf("    function " + name + "(");
  assert.ok(at > 0, name + " is missing");
  const rest = source.slice(at + 10);
  const offset = rest.search(/\n    (?:\/\/|function )/);
  return source.slice(at, at + 10 + offset);
}
function grabLib(name) {
  // `const` helpers at the notes module's top level.
  const at = notes.indexOf("const " + name + " =");
  assert.ok(at > 0, name + " is missing");
  const end = notes.indexOf("\n    ", notes.indexOf("\n", notes.indexOf(";", at)));
  return notes.slice(at, end > at ? end : at + 400);
}

const KEY = (() => {
  const start = notes.indexOf("const MEDIA_KEY_YOUTUBE_MODES");
  const end = notes.indexOf("    function parseYouTubeUrl(");
  return notes.slice(start, end).trimEnd();
})();

// ---- the note reader ------------------------------------------------------------------------------
// `playlistNoteEntries` now carries the line pattern and the verdict helper in its own comment block, so `grab` brings
// them along -- adding the pattern a second time is a duplicate `const`, which is how the first version of this file
// failed after the helper moved.
const noteApi = new Function("URL", [
  KEY,
  grab(notes, "parseYouTubeUrl"),
  grab(notes, "parseTwitchUrl"),
  grab(notes, "parseMediaEmbed"),
  grab(notes, "cleanEmbedLabel"),
  grab(notes, "embedPlaceholder"),
  grab(notes, "playlistLineVerdict"),
  grab(notes, "playlistNoteEntries"),
  "return { playlistNoteEntries };",
].join("\n"))(URL);

const NOTE = [
  "My evening",
  "",
  "1. [Good one](https://youtu.be/aaaaaaaaaaa)",
  "2. [A blog with a video on it](https://not-video.example/1)",
  "3. [Same one again](https://youtu.be/aaaaaaaaaaa)",
  "4. [Another](https://youtu.be/bbbbbbbbbbb)",
].join("\n");

function test(name, fn) { fn(); console.log("ok -", name); }

test("VQ-1.24: one bad line is refused WITH a reason, and the good lines still read", () => {
  const diagnostics = [];
  const entries = noteApi.playlistNoteEntries(NOTE, { diagnostics });
  assert.equal(entries.length, 2, "the two distinct playable addresses: " + JSON.stringify(entries.map((e) => e.url)));
  assert.equal(diagnostics.length, 2, "and the two refused lines are reported: " + JSON.stringify(diagnostics));
  assert.deepEqual(diagnostics.map((d) => d.reason).sort(), ["duplicate", "unsupported-host"],
    "each refused line carries the reason code the card also uses");
  assert.equal(diagnostics.find((d) => d.reason === "duplicate").url, "https://youtu.be/aaaaaaaaaaa");
});

test("VQ-1.24: a caller that does not ask for diagnostics gets the same entries and nothing else", () => {
  // The reader is used by the card's "Update note" path too; asking for diagnostics must never change what it returns.
  const plain = noteApi.playlistNoteEntries(NOTE);
  const asked = noteApi.playlistNoteEntries(NOTE, { diagnostics: [] });
  assert.deepEqual(plain.map((e) => e.url), asked.map((e) => e.url));
  assert.equal(plain.length, 2);
});

test("VQ-1.24: not-https and unreadable lines carry their own codes", () => {
  const diagnostics = [];
  const body = [
    "1. [Plain http](http://youtu.be/aaaaaaaaaaa)",
    "2. [Good](https://youtu.be/bbbbbbbbbbb)",
  ].join("\n");
  const entries = noteApi.playlistNoteEntries(body, { diagnostics });
  assert.equal(entries.length, 1, "the http line is not played: the allow-list is https-only");
  assert.equal(diagnostics[0].reason, "not-https", "and says so");
});

test("VQ-1.24: a note with no bad lines reports nothing", () => {
  const diagnostics = [];
  const clean = ["1. [a](https://youtu.be/aaaaaaaaaaa)", "2. [b](https://youtu.be/bbbbbbbbbbb)"].join("\n");
  assert.equal(noteApi.playlistNoteEntries(clean, { diagnostics }).length, 2);
  assert.deepEqual(diagnostics, [], "no refusal, no sentence");
});

// ---- the sentence the owner sees ----------------------------------------------------------------
const notice = (() => {
  const at = video.indexOf("        function noteQueueNotice(");
  assert.ok(at > 0, "noteQueueNotice is in the card");
  let depth = 0, began = false, end = -1;
  for (let i = at; i < video.length; i += 1) {
    if (video[i] === "{") { depth += 1; began = true; }
    else if (video[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  const wordsAt = video.indexOf("        const SKIP_WORDS = {");
  const wordsEnd = video.indexOf("        function summariseSkips(");
  const keyFn = video.slice(video.indexOf("        function canonicalMediaKey("), video.indexOf("\n        function ", video.indexOf("        function canonicalMediaKey(") + 10));
  return new Function("URL", [
    video.slice(wordsAt, video.indexOf("        };", wordsAt) + 10),
    "const canonicalMediaKey = (url) => { try { const u = new URL(String(url)); return u.hostname + u.pathname + u.search; } catch (_) { return ''; } };",
    video.slice(at, end),
    "return noteQueueNotice;",
  ].join("\n"))(URL);
})();

test("VQ-1.24: one bad line in a three-line note reads as a sentence, not a shorter queue", () => {
  const diagnostics = [];
  const body = [
    "1. [a](https://youtu.be/aaaaaaaaaaa)",
    "2. [a blog](https://not-video.example/1)",
    "3. [b](https://youtu.be/bbbbbbbbbbb)",
  ].join("\n");
  const entries = noteApi.playlistNoteEntries(body, { diagnostics });
  const offered = entries.map((e) => e.url);
  const said = notice({ kept: offered.map((url) => ({ url })) }, { skippedLines: diagnostics, offeredKeys: offered });
  assert.equal(said, "1 of 3 cannot be played: unsupported site", "the owner's own example, in one line: " + said);
});

test("VQ-1.24: the card's OWN refusal is counted too, so the note cannot lose lines invisibly", () => {
  // The note offered three; the card kept two (say the queue was full, or one address the note accepted is one the
  // card's ceiling dropped). The sentence must still account for the third -- the note is not blamed for it.
  const offered = ["https://youtu.be/aaaaaaaaaaa", "https://youtu.be/bbbbbbbbbbb", "https://youtu.be/ccccccccccc"];
  const said = notice({ kept: [{ url: offered[0] }, { url: offered[1] }] }, { skippedLines: [], offeredKeys: offered });
  assert.equal(said, "1 of 3 cannot be played", "no reason code, because the loss was not the note's");
});

test("VQ-1.24: a queue that lost nothing says nothing", () => {
  const offered = ["https://youtu.be/aaaaaaaaaaa"];
  assert.equal(notice({ kept: [{ url: offered[0] }] }, { skippedLines: [], offeredKeys: offered }), "");
  // A queue that came from a paste, not a note, has no offeredKeys and must stay silent here.
  assert.equal(notice({ kept: [{ url: offered[0] }] }, {}), "");
});

test("VQ-1.24: two reasons in one note are both named, most common first", () => {
  const diagnostics = [
    { url: "https://a.example/1", reason: "unsupported-host" },
    { url: "https://a.example/2", reason: "unsupported-host" },
    { url: "https://youtu.be/aaaaaaaaaaa", reason: "duplicate" },
  ];
  const said = notice({ kept: [{ url: "https://youtu.be/bbbbbbbbbbb" }] }, { skippedLines: diagnostics, offeredKeys: ["https://youtu.be/bbbbbbbbbbb"] });
  assert.equal(said, "3 of 4 cannot be played: unsupported site, already queued");
});

// ---- the wiring, so the sentence is actually reachable -------------------------------------------
test("VQ-1.24: the menu asks the reader for diagnostics and passes both lists", () => {
  const menu = notes.slice(notes.indexOf("if (queue && !n.trashed)"), notes.indexOf("return noteHeader.length ?"));
  assert.match(menu, /diagnostics: true/, "the header menu asks what the note refused");
  assert.match(menu, /skippedLines:/, "and hands the refusals to the card");
  assert.match(menu, /offeredKeys:/, "with the addresses that survived, so the card can count its own losses");
});

test("VQ-1.24: start() says it once, in the same notice as the rest of the batch", () => {
  assert.match(video, /const said = \[queueAddNotice\(plan, offered, reasons\), noteQueueNotice\(plan, arguments\[1\]\)\]/,
    "one notice, both halves");
  assert.match(video, /'duplicate': 'already queued'/, "and the note's duplicate code has the card's word");
});
