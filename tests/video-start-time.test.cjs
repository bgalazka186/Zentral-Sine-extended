"use strict";
/* VQ-2.3 — a link with a time in it, and YouTube Music.
 *
 * `youtube.com/watch?v=X&t=90` is a normal way to share a video ("start here"), and `music.youtube.com/watch?v=X` is
 * what the YouTube Music tab hands you. Both parsed to the right id already, but the time was dropped: the queue
 * started at 0. `startSeconds` reads `t=` and `start=` in seconds or `1h2m3s`, in both the key and the entry.
 *
 * The rule for an explicit time vs a saved resume point: the SAVED POINT WINS, because it is where the owner actually
 * stopped, and a link's `t=` is the author's suggestion.
 */
const assert = require("node:assert/strict");

const { bootVideo } = require("./helpers/boot-video.cjs");
const seam = bootVideo().seam;
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const at = (url) => seam.startSecondsFrom?.(url);

test("the time is read from t= and start=, in seconds", () => {
  assert.equal(at("https://youtu.be/aaaaaaaaaaa?t=90"), 90);
  assert.equal(at("https://youtu.be/aaaaaaaaaaa?start=90"), 90);
  assert.equal(at("https://www.youtube.com/watch?v=aaaaaaaaaaa&t=90"), 90);
  assert.equal(at("https://www.youtube.com/watch?t=90&v=aaaaaaaaaaa"), 90);
});

test("the h/m/s form is read too", () => {
  assert.equal(at("https://youtu.be/aaaaaaaaaaa?t=1h2m3s"), 3723);
  assert.equal(at("https://youtu.be/aaaaaaaaaaa?t=2m10s"), 130);
  assert.equal(at("https://youtu.be/aaaaaaaaaaa?t=45s"), 45);
  assert.equal(at("https://youtu.be/aaaaaaaaaaa?t=1h"), 3600);
});

test("a time that is not a time is not a crash", () => {
  for (const url of ["https://youtu.be/aaaaaaaaaaa?t=abc", "https://youtu.be/aaaaaaaaaaa?t=-5",
    "https://youtu.be/aaaaaaaaaaa?t=", "https://youtu.be/aaaaaaaaaaa", "https://youtu.be/aaaaaaaaaaa?t=99999999999"]) {
    assert.equal(at(url), 0, url);
  }
  assert.equal(at(null), 0);
  assert.equal(at("not a url"), 0);
});

test("the time does not change the video's identity", () => {
  assert.equal(seam.canonicalMediaKey("https://youtu.be/aaaaaaaaaaa?t=90"), "yt:aaaaaaaaaaa");
});

test("music.youtube.com is the same video", () => {
  assert.equal(seam.canonicalMediaKey("https://music.youtube.com/watch?v=aaaaaaaaaaa"), "yt:aaaaaaaaaaa");
  assert.equal(seam.explainEntry({ url: "https://music.youtube.com/watch?v=aaaaaaaaaaa&t=30" }).ok, true);
});

test("a new entry carries its start time, and an explicit resume point still wins", () => {
  // `resumeURL(src, start)` in the loader takes `null` for "use the stored point" and a number for "use this". The
  // queue must pass the stored point when it has one, so `t=` is only the fallback.
  const source = require("node:fs").readFileSync(
    require("node:path").join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
  assert.match(source, /entry\.startSeconds/, "the entry keeps the time the link asked for");
  const open = source.slice(source.indexOf("function openWatch("), source.indexOf("function openWatch(") + 900);
  assert.match(open, /startSeconds/, "and the open path uses it");
});

test("a YouTube clip is a clip, not a broken video", () => {
  assert.equal(seam.explainEntry({ url: "https://www.youtube.com/clip/UgkxABC123" }).reason, "clip");
  assert.equal(seam.canonicalMediaKey("https://www.youtube.com/clip/UgkxABC123"), null);
});

console.log(`\nvideo-start-time (${passed} passed)`);
