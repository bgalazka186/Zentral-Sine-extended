"use strict";
/* Round 9, §2.3 second half: "also make the playlist into a note". TODO 2.3 covered ONE pasted
 * link becoming one embedded player. A queue is the thing the owner actually keeps -- and a note is
 * the only surface that survives a restart -- so a queue has to be writable as Markdown and
 * readable back as a queue.
 *
 * The design decision this test holds: NO new syntax. The note is a title line, an optional
 * italic date and `1. [title](address)` per entry, so every existing export, the parser and the
 * reader already handle it. Addresses go through the same allow-list as an embed, in both
 * directions, so a saved line is always playable and a hand-edited note cannot smuggle a URL in.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const notes = readNotesSource();
const video = fs.readFileSync(path.join(__dirname, "..", "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");

// The pure functions are at the notes module's top level, next to the other 2.3 helpers.
function grab(name) {
  const at = notes.indexOf("    function " + name + "(");
  assert.ok(at > 0, name + " is missing from ZentralNotes.uc.js");
  // Up to the next top-level function of the same indentation, INCLUDING the comments above it
  // (the module documents each helper right before it, and a slice that starts at "function"
  // leaves those comments attached to the previous helper).
  const start = notes.lastIndexOf("\n    //", at);
  const rest = notes.slice(at + 10);
  const offset = rest.search(/\n    (?:\/\/|function )/);
  assert.ok(offset > 0, name + " has no end");
  // The comment block above `parseYouTubeUrl` is now part of the key slice, so it must not be carried twice.
  const from = Math.max(start > 0 ? start : at, notes.indexOf("    function parseYouTubeUrl("));
  return notes.slice(from, at + 10 + offset);
}

const KEY = (() => {
  // VQ-2.2: the writer now asks `canonicalMediaKey`, so the slice must carry it AND the two look-up tables it closes
  // over — a lifted function that references an identifier it cannot see is the "helper outside the slice" trap.
  const start = notes.indexOf("const MEDIA_KEY_YOUTUBE_MODES");
  const end = notes.indexOf("    function parseYouTubeUrl(");
  assert.ok(start > 0 && end > start, "the key is in the Notes source");
  return notes.slice(start, end).trimEnd();
})();
const src = [
  KEY,
  grab("parseYouTubeUrl"),
  grab("parseTwitchUrl"),
  grab("parseMediaEmbed"),
  grab("playlistNoteBody"),
  // VQ-2.8: an unlabelled line gets a numbered placeholder, so the reader needs the two helpers that name it.
  grab("cleanEmbedLabel"),
  grab("embedPlaceholder"),
  grab("playlistNoteEntries"),
].join("\n");

// The module's helpers are declarations, so they are returned by the wrapper's own tail -- a bare
// `({a, b})` as a statement would be parsed as a block, not an object.
const wrap = "return (function () {\n" + src + "\nreturn { playlistNoteBody, playlistNoteEntries, parseMediaEmbed };\n}());";

// The only things the four pure functions need from their module.
const api = new Function("URL", wrap)(URL);

const items = [
  { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: "A talk" },
  { url: "https://www.twitch.tv/somestreamer", title: "Live: someone" },
  { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: "A talk, again" }, // duplicate
  { url: "https://evil.example/watch?v=aaaaaaaaaaa", title: "Not allowed" },
  { url: "https://www.twitch.tv/videos/123456789", title: "A VOD" },
];

{
  const body = api.playlistNoteBody(items, { title: "Watch queue", at: Date.UTC(2026, 11, 2) });
  assert.ok(body, "a queue with playable entries becomes a body");
  const lines = body.trim().split("\n");
  assert.equal(lines[0], "Watch queue", "the first line is the note's title");
  assert.equal(lines[1], "", "then a blank line");
  assert.match(lines[2], /^\*.*\*$/, "then an italic date line: " + lines[2]);
  props: {
    const numbered = lines.filter((l) => /^\d+\.\s/.test(l));
    assert.equal(numbered.length, 3, "three playable, de-duplicated entries: " + numbered.join(" | "));
    assert.match(numbered[0], /^1\. \[A talk\]\(https:\/\/www\.youtube\.com\/watch\?v=aaaaaaaaaaa\)$/);
    assert.match(numbered[1], /somestreamer/);
    assert.match(numbered[2], /videos\/123456789/);
  }
  assert.ok(!body.includes("evil.example"), "an address outside the allow-list is never written");
  assert.ok(!body.includes("again"), "a duplicate address is written once");
  console.log("ok - a queue becomes a plain Markdown list, allow-listed and de-duplicated");
}

{
  const body = api.playlistNoteBody(items, { title: "Watch queue" });
  const back = api.playlistNoteEntries(body);
  assert.equal(back.length, 3, "the note is a queue again");
  assert.deepEqual(back.map((e) => e.title), ["A talk", "Live: someone", "A VOD"], "in the written order");
  assert.equal(back[0].url, "https://www.youtube.com/watch?v=aaaaaaaaaaa", "addresses are unchanged");
  console.log("ok - reading the note back gives the same queue, in the same order");
}

{
  // A hand-edited list: a bad address is skipped, an unknown title is kept, other prose is ignored.
  const hand = [
    "My evening",
    "",
    "1. [Someone](https://www.twitch.tv/someone)",
    "2. [Nope](https://not-video.example/1)",
    "3. [Nice](https://youtu.be/bbbbbbbbbbb)",
    "not a list item https://youtu.be/ccccccccccc",
  ].join("\n");
  const back = api.playlistNoteEntries(hand);
  assert.equal(back.length, 2, "only numbered, allow-listed lines: " + JSON.stringify(back));
  assert.equal(back[0].title, "Someone");
  assert.equal(back[1].url, "https://youtu.be/bbbbbbbbbbb");
  console.log("ok - a hand-written playlist note is read with the same allow-list");
}

{
  assert.equal(api.playlistNoteBody([], { title: "x" }), null, "an empty queue writes nothing");
  assert.equal(api.playlistNoteBody([{ url: "https://example.com/1" }], { title: "x" }), null,
    "a queue with no playable entry writes nothing rather than an empty note");
  console.log("ok - nothing playable means no note at all, not an empty one");
}

{
  // The two directions are wired, on both sides of the seam.
  const save = video.slice(video.indexOf("function saveQueueToNote()"), video.indexOf("// The Queue owns playback"));
  assert.match(save, /zentral-notes-save-playlist/, "the video card announces the queue");
  assert.match(save, /items: watchItems\.map/, "with every item's address and title");
  assert.match(save, /detail\.ok/, "and it reads the reply instead of assuming success");
  assert.match(save, /notifyQueue\(/, "so the owner is told what happened");
  assert.match(video, /Save playlist to a note/, "the row is named");
  // The panel gained VQ-6.14's ⤾ between them; what matters is that the save button is in this row, not the exact tail.
  assert.match(video, /queue\.append\(big, toNote,/, "and it is in the queue panel");

  const listener = notes.slice(notes.indexOf('"zentral-notes-save-playlist", (event)'),
    notes.indexOf("// Link support for the read pane"));
  assert.match(listener, /playlistNoteBody\(/, "the sheet builds the body with the pure helper");
  assert.match(listener, /store\.create\(/, "and creates ONE note");
  assert.match(listener, /detail\.ok = true/, "writing the reply the sender reads");
  assert.match(listener, /reason = "nothing-playable"/, "and the refusal, with a reason");
  assert.match(listener, /reason = "write-failed"/, "including a failed write");

  // VQ-1.4 replaced the two readers with one (`noteQueueEntries`), so the row a saved playlist is offered under is
  // now fed by the same read as "Play embeds in Video". The claim this test makes is unchanged: the row exists and
  // it is fed by a reader that reads the note's own body.
  const play = notes.slice(notes.indexOf("const queue = window.ZentralVideoPreview?.watchQueue;"),
    notes.indexOf("return noteHeader.length ? [...noteHeader, ...items] : items;"));
  assert.match(play, /noteQueueEntries\(n\.body/, "and a saved playlist is offered back to the player");
  assert.match(play, /Play this playlist in Video/);
  console.log("ok - both ends of the seam exist and neither assumes the other succeeded");
}


{
  // VQ-1.3: the reader learned every shape a person or this writer produces. Until it did, a note whose list was
  // hand-edited (a `)` instead of a `.`, a `-` bullet, a link with a "title" part, an angle-bracketed address, or the
  // `![](url)` form the Notes embed itself writes) read as an EMPTY queue -- the entries were there, visible, and the
  // player said there was nothing to play.
  const shapes = [
    "1. [One](https://www.youtube.com/watch?v=aaaaaaaaaaa)",
    "2) [Two](https://www.youtube.com/watch?v=bbbbbbbbbbb)",
    "- [Three](https://www.youtube.com/watch?v=ccccccccccc)",
    "* [Four](https://www.youtube.com/watch?v=ddddddddddd)",
    "+ [Five](https://www.youtube.com/watch?v=eeeeeeeeeee)",
    '[Six](https://www.youtube.com/watch?v=fffffffffff "a hover title")',
    "[Seven](<https://www.youtube.com/watch?v=ggggggggggg>)",
    "<https://www.youtube.com/watch?v=hhhhhhhhhhh>",
    "https://www.youtube.com/watch?v=iiiiiiiiiii",
    "![](https://www.youtube.com/watch?v=jjjjjjjjjjj)",
    "![](https://i.ytimg.com/vi/kkkkkkkkkkk/default.jpg)",
  ];
  const read = api.playlistNoteEntries(shapes.join("\n"));
  assert.deepEqual(read.map((e) => e.title).slice(0, 10),
    ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "YouTube video 1", "YouTube video 2", "YouTube video 3"],
    "every shape is one entry, in WRITTEN order -- including the three unlabelled ones, numbered as the writer numbers them");
  // The eleventh line is an IMAGE on a host that is not a player: `![](url)` is accepted only when the url is playable.
  assert.equal(read.length, 10, "an `![](url)` whose address is not a video is not an entry: " + read.length);
  // Written order, not grouped by shape: a queue is played in the order it reads.
  assert.deepEqual(read.map((e) => e.url),
    ["https://www.youtube.com/watch?v=aaaaaaaaaaa", "https://www.youtube.com/watch?v=bbbbbbbbbbb",
      "https://www.youtube.com/watch?v=ccccccccccc", "https://www.youtube.com/watch?v=ddddddddddd",
      "https://www.youtube.com/watch?v=eeeeeeeeeee", "https://www.youtube.com/watch?v=fffffffffff",
      "https://www.youtube.com/watch?v=ggggggggggg", "https://www.youtube.com/watch?v=hhhhhhhhhhh",
      "https://www.youtube.com/watch?v=iiiiiiiiiii", "https://www.youtube.com/watch?v=jjjjjjjjjjj"],
    "and the addresses come out in the same order");
  // Prose that merely mentions a link is still prose: a sentence is not a queue line.
  assert.deepEqual(api.playlistNoteEntries("I liked [this talk](https://www.youtube.com/watch?v=aaaaaaaaaaa) a lot."), [],
    "a sentence is not an entry");
  // The writer's own output round-trips through the widened reader, unchanged.
  const body = api.playlistNoteBody(items, { title: "Watch queue" });
  assert.equal(api.playlistNoteEntries(body).length, 3, "the writer's body still reads back as its three entries");
}
console.log("\nvideo-playlist-note (6 passed)");
