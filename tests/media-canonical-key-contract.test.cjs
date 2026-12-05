"use strict";
/* VQ-2.1 — the same video, written two ways, is two entries everywhere.
 *
 * Video and Notes cannot import each other (they ship as separate standalone extensions), so the address logic is
 * duplicated. That duplication is exactly how a queue ends up treating `youtu.be/X` and `youtube.com/watch?v=X` as two
 * different videos, or how Notes accepts a Twitch reserved path that Video refuses. `canonicalMediaKey(url)` is the one
 * answer both copies must give, and this file runs one table through both: it fails if either copy disagrees.
 *
 * The keys are the identity of a playable thing:
 *   yt:<11-char id>            a YouTube video
 *   tw:c:<channel, lowercase>  a Twitch channel (not live-state, the channel)
 *   tw:v:<digits>              a Twitch video on demand
 *   null                       nothing playable, for any reason — the reasons are VQ-2.7's job
 */
const assert = require("node:assert/strict");
const vm = require("node:vm");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const { bootVideo } = require("./helpers/boot-video.cjs");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const notesSeam = {};
const notesWin = { __zentralNotesTestSeam: notesSeam, ZentralRuntime: { register() {} } };
notesWin.window = notesWin;
vm.runInNewContext(readNotesSource(), {
  window: notesWin, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
  Number, Map, Set, String, Array, Object, console,
});

const videoSeam = bootVideo().seam;

const NOTES = notesSeam.core?.canonicalMediaKey;
const VIDEO = videoSeam.canonicalMediaKey;

/** [url, key, why] */
const TABLE = [
  // One video, every address YouTube is handed out in. All six must be the same key.
  ["https://youtu.be/aaaaaaaaaaa", "yt:aaaaaaaaaaa", "short link"],
  ["https://www.youtu.be/aaaaaaaaaaa", "yt:aaaaaaaaaaa", "verbatim host"],
  ["https://youtu.be/aaaaaaaaaaa/", "yt:aaaaaaaaaaa", "trailing slash"],
  ["https://youtu.be/aaaaaaaaaaa?si=tracking&feature=share", "yt:aaaaaaaaaaa", "tracking params"],
  ["https://www.youtube.com/watch?v=aaaaaaaaaaa", "yt:aaaaaaaaaaa", "watch page"],
  ["https://youtube.com/watch?v=aaaaaaaaaaa&t=90&list=PLx", "yt:aaaaaaaaaaa", "watch page with time and list"],
  ["https://m.youtube.com/watch?v=aaaaaaaaaaa", "yt:aaaaaaaaaaa", "mobile"],
  ["https://music.youtube.com/watch?v=aaaaaaaaaaa", "yt:aaaaaaaaaaa", "YouTube Music"],
  ["https://www.youtube.com/embed/aaaaaaaaaaa?autoplay=1", "yt:aaaaaaaaaaa", "embed URL"],
  ["https://www.youtube-nocookie.com/embed/aaaaaaaaaaa", "yt:aaaaaaaaaaa", "nocookie embed"],
  ["https://www.youtube.com/shorts/aaaaaaaaaaa", "yt:aaaaaaaaaaa", "short"],
  ["https://www.youtube.com/watch/?v=aaaaaaaaaaa", "yt:aaaaaaaaaaa", "watch page with a trailing slash (VQ-1.12)"],
  ["https://www.youtube.com/embed/aaaaaaaaaaa/", "yt:aaaaaaaaaaa", "embed with a trailing slash"],
  ["https://www.youtube.com/shorts/aaaaaaaaaaa/", "yt:aaaaaaaaaaa", "short with a trailing slash"],
  ["https://www.youtube.com/live/aaaaaaaaaaa", "yt:aaaaaaaaaaa", "live permalink"],
  ["  https://youtu.be/aaaaaaaaaaa  ", "yt:aaaaaaaaaaa", "surrounded by whitespace"],
  // A channel is a channel regardless of case or www.
  ["https://www.twitch.tv/SomeStreamer", "tw:c:somestreamer", "channel"],
  ["https://twitch.tv/somestreamer", "tw:c:somestreamer", "channel, bare host"],
  ["https://m.twitch.tv/somestreamer/", "tw:c:somestreamer", "channel, trailing slash"],
  // A VOD is not a channel, and the two Twitch VOD path spellings are one video.
  ["https://www.twitch.tv/videos/123456789", "tw:v:123456789", "VOD"],
  ["https://www.twitch.tv/video/123456789", "tw:v:123456789", "VOD, other spelling"],
  ["https://www.twitch.tv/videos/123456789?t=1h2m3s", "tw:v:123456789", "VOD with a timestamp"],
  // Nothing playable. `null` is a key too: both copies must refuse, not one accept.
  ["https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLx", "yt:aaaaaaaaaaa", "a list link still names one video"],
  ["https://www.youtube.com/playlist?list=PLx", null, "a playlist is not a video"],
  ["https://www.youtube.com/embed/videoseries", null, "list-player mode, not an id (VQ-1.1)"],
  ["https://www.youtube.com/embed/live_stream", null, "live-stream mode, not an id (VQ-1.1)"],
  ["https://youtu.be/aaaaaaaaaa", null, "ten characters is not an id"],
  ["https://youtu.be/", null, "no id"],
  ["https://www.twitch.tv/directory", null, "a Twitch page, not a channel"],
  ["https://www.twitch.tv/videos", null, "the VOD index, not a video"],
  // VQ-2.6: Twitch clips became playable when the allow-list took a clip host, and both address shapes name
  // ONE clip — that is the whole point of a canonical key.
  ["https://www.twitch.tv/somestreamer/clip/SomeSlug", "tw:clip:SomeSlug", "a clip, channel-relative"],
  ["https://clips.twitch.tv/SomeSlug", "tw:clip:SomeSlug", "a clip, on its own host"],
  ["https://clips.twitch.tv/SomeSlug/", "tw:clip:SomeSlug", "a clip with a trailing slash"],
  ["https://clips.twitch.tv/", null, "the clip host with no slug"],
  ["http://youtu.be/aaaaaaaaaaa", null, "not https"],
  ["https://youtu.be:8443/aaaaaaaaaaa", null, "not a plain port"],
  ["https://user:pass@youtu.be/aaaaaaaaaaa", null, "credentials in the URL"],
  ["https://vimeo.com/123456789", null, "host not on the allow-list"],
  ["not a url", null, "unreadable"],
  ["", null, "empty"],
  [null, null, "nothing"],
];

test("both modules export canonicalMediaKey", () => {
  assert.equal(typeof NOTES, "function", "Notes exports canonicalMediaKey on its seam");
  assert.equal(typeof VIDEO, "function", "Video exports canonicalMediaKey on its seam");
});

test("the two copies agree on every address in the table", () => {
  const differences = TABLE.filter(([url, expected]) => NOTES(url) !== VIDEO(url))
    .map(([url]) => `${JSON.stringify(url)}: notes=${JSON.stringify(NOTES(url))} video=${JSON.stringify(VIDEO(url))}`);
  assert.deepEqual(differences, [], "the copies disagree");
});

test("every address gives the key the table says", () => {
  const wrong = [];
  for (const [url, expected, why] of TABLE) {
    const notes = NOTES(url), video = VIDEO(url);
    if (notes !== expected) wrong.push(`notes: ${JSON.stringify(url)} (${why}) -> ${JSON.stringify(notes)}, wanted ${JSON.stringify(expected)}`);
    if (video !== expected) wrong.push(`video: ${JSON.stringify(url)} (${why}) -> ${JSON.stringify(video)}, wanted ${JSON.stringify(expected)}`);
  }
  assert.deepEqual(wrong, []);
});

test("a key names a video, not an address: the same video in six shapes is one key", () => {
  const shapes = ["https://youtu.be/aaaaaaaaaaa", "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://music.youtube.com/watch?v=aaaaaaaaaaa", "https://www.youtube.com/shorts/aaaaaaaaaaa",
    "https://www.youtube-nocookie.com/embed/aaaaaaaaaaa", "https://youtu.be/aaaaaaaaaaa?si=x"];
  assert.equal(new Set(shapes.map((u) => NOTES(u))).size, 1, "Notes");
  assert.equal(new Set(shapes.map((u) => VIDEO(u))).size, 1, "Video");
});

test("a channel and a VOD never collide, and channels compare case-blind", () => {
  assert.notEqual(NOTES("https://www.twitch.tv/somestreamer"), NOTES("https://www.twitch.tv/videos/123456789"));
  assert.equal(NOTES("https://www.twitch.tv/SomeStreamer"), NOTES("https://twitch.tv/SOMESTREAMER"));
});

test("Notes embeds exactly the Twitch addresses Video agrees are playable", () => {
  // Notes' own `parseTwitchUrl` has its own reserved-path list, and the two drifted: it accepted a one-word path as a
  // channel without consulting the reserved list, so a note embedding `twitch.tv/directory` built a player for a
  // channel that does not exist while the Video card refused the same link. The key is the verdict; the embedder
  // must not be more generous than it.
  const twitch = TABLE.filter(([url]) => /twitch\.tv/i.test(url || ""));
  const generous = twitch.filter(([url]) => notesSeam.core.parseMediaEmbed(url) !== null && NOTES(url) === null)
    .map(([url]) => `notes embeds ${JSON.stringify(url)} but the key says ${JSON.stringify(NOTES(url))}`);
  const stingy = twitch.filter(([url]) => notesSeam.core.parseMediaEmbed(url) === null && NOTES(url) !== null)
    .map(([url]) => `notes refuses ${JSON.stringify(url)} but the key says ${JSON.stringify(NOTES(url))}`);
  assert.deepEqual([...generous, ...stingy], []);
});

test("a hostile input never throws", () => {
  for (const bad of [undefined, 42, {}, [], "https://[", "javascript:alert(1)", "data:text/html,hi"]) {
    assert.doesNotThrow(() => NOTES(bad), String(bad));
    assert.doesNotThrow(() => VIDEO(bad), String(bad));
    assert.equal(NOTES(bad), null);
    assert.equal(VIDEO(bad), null);
  }
});

console.log(`\nmedia-canonical-key-contract (${passed} passed)`);
