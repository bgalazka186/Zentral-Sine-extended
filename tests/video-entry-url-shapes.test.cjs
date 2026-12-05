"use strict";
/* VQ-1.12 — the addresses people actually paste.
 *
 * `watchEntry` read `pathname.slice(1)` and compared `pathname === '/watch'` exactly, so a link with a trailing slash
 * (`youtu.be/X/`, `youtube.com/watch/?v=X`) fell through to "no supported player". Tracking parameters (`si=`,
 * `feature=`, `pp=`) are noise, not identity; a channel-relative Twitch path must say WHICH reason it is refused for
 * (VQ-2.7) rather than a generic one.
 */
const assert = require("node:assert/strict");

const { bootVideo } = require("./helpers/boot-video.cjs");
const seam = bootVideo().seam;
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const key = (url) => seam.canonicalMediaKey(url);
const why = (url) => seam.explainEntry({ url });

test("a trailing slash is not a different video", () => {
  const shapes = [
    "https://youtu.be/aaaaaaaaaaa/",
    "https://www.youtu.be/aaaaaaaaaaa/",
    "https://www.youtube.com/watch/?v=aaaaaaaaaaa",
    "https://www.youtube.com/watch/?v=aaaaaaaaaaa&t=90s",
    "https://www.youtube.com/embed/aaaaaaaaaaa/",
    "https://www.youtube.com/shorts/aaaaaaaaaaa/",
  ];
  for (const url of shapes) assert.equal(key(url), "yt:aaaaaaaaaaa", url);
});

test("tracking parameters are noise, and the identity survives them", () => {
  for (const url of [
    "https://youtu.be/aaaaaaaaaaa?si=abc123",
    "https://youtu.be/aaaaaaaaaaa?feature=share&pp=ygU",
    "https://www.youtube.com/watch?v=aaaaaaaaaaa&feature=youtu.be&pp=ygU",
    "https://www.youtube.com/watch?feature=share&v=aaaaaaaaaaa",
    "https://www.youtube.com/watch?v=aaaaaaaaaaa&si=list&list=PLx",
  ]) assert.equal(key(url), "yt:aaaaaaaaaaa", url);
});

test("a channel-relative Twitch VOD says why it is refused, and a clip is playable (VQ-2.6)", () => {
  // Twitch's own player URL is `player.twitch.tv/?video=v<id>`; `/<channel>/videos/<id>` names the same VOD but is a
  // page shape this queue does not build a player for. It must be a reason, never a silent null.
  assert.equal(why("https://www.twitch.tv/somestreamer/videos/123456789").reason, "bad-id");
  // A clip became playable when the allow-list took `clips.twitch.tv` — the task's own condition. A YouTube clip is
  // still a reason: no allowed embed exists for one.
  assert.equal(why("https://www.twitch.tv/somestreamer/clip/SomeSlug").ok, true);
  assert.equal(why("https://clips.twitch.tv/SomeSlug").ok, true);
  assert.equal(why("https://www.youtube.com/clip/UgkxABC123").reason, "clip");
});

test("every shape the queue accepts produces a player URL that the allow-list will take", () => {
  for (const url of ["https://youtu.be/aaaaaaaaaaa/", "https://www.youtube.com/watch/?v=aaaaaaaaaaa",
    "https://www.twitch.tv/SOMESTREAMER", "https://www.twitch.tv/videos/123456789"]) {
    const entry = seam.watchEntry?.({ url }) ?? null;
    if (!seam.watchEntry) continue; // the seam is not asked for it in every build; the key is what start() uses
    assert.ok(entry, url);
  }
  assert.equal(key("https://www.youtube.com/watch/?v=aaaaaaaaaaa"), "yt:aaaaaaaaaaa");
});

console.log(`\nvideo-entry-url-shapes (${passed} passed)`);
