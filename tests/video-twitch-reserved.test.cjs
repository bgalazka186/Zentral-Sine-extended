"use strict";
/* VQ-2.5 — Twitch's own pages are not channels, and the list must stay true.
 *
 * Twitch's reserved top-level paths decide whether a one-word URL is a streamer or one of Twitch's own pages. The old
 * list lived inside `watchEntry` and contained `jobs` twice while missing `dashboard`, `moderator`, `u`, `team`,
 * `login`, `signup`, `embed`, `clips`, `bits`, `gift`, `redeem` and `broadcast` — so `twitch.tv/dashboard` was queued
 * as a channel called "dashboard". One exported Set now, no duplicates, and a table that fails the day a name is
 * dropped. A VOD's `?t=` is read like YouTube's (VQ-2.3).
 */
const assert = require("node:assert/strict");

const { bootVideo } = require("./helpers/boot-video.cjs");
const seam = bootVideo().seam;
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const why = (url) => seam.explainEntry({ url }).reason;
const key = (url) => seam.canonicalMediaKey(url);

test("the list has no duplicates", () => {
  const source = require("node:fs").readFileSync(
    require("node:path").join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8").replace(/\/\/.*$/gm, "");
  const at = source.indexOf("const MEDIA_KEY_TWITCH_RESERVED");
  const block = source.slice(at, source.indexOf("]);", at));
  const names = [...block.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(names.length > 20, "the list is read (" + names.length + " names)");
  const duplicates = names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(duplicates, [], "a duplicate is a name nobody notices is missing");
});

test("every reserved name is refused as a channel, and not refused as a page it is not", () => {
  const names = ["dashboard","moderator","u","team","login","signup","embed","clips","bits","gift","redeem",
    "broadcast","directory","videos","settings","subscriptions","inventory","wallet","drops","search","p",
    "downloads","jobs","turbo","friends","following","store","prime","legal","privacy","about","creatorcamp",
    "security","collections","product","purchases","messages","popout"];
  for (const name of names) {
    assert.equal(why("https://www.twitch.tv/" + name), "reserved-path", name + " must be a Twitch page, not a channel");
    assert.equal(key("https://www.twitch.tv/" + name), null, name + " must not become a queue key");
  }
});

test("a real channel is still a channel, including one that resembles a reserved word", () => {
  for (const name of ["somestreamer", "gamesdonequick", "shroud", "streamer_1"]) {
    assert.equal(key("https://www.twitch.tv/" + name), "tw:c:" + name, name);
  }
});

test("a VOD's time is read, in Twitch's own h/m/s form", () => {
  assert.equal(seam.startSecondsFrom("https://www.twitch.tv/videos/123456789?t=1h2m3s"), 3723);
  assert.equal(seam.startSecondsFrom("https://www.twitch.tv/videos/123456789?t=90"), 90);
  assert.equal(seam.startSecondsFrom("https://www.twitch.tv/videos/123456789"), 0);
  // The time is not identity.
  assert.equal(key("https://www.twitch.tv/videos/123456789?t=1h2m3s"), "tw:v:123456789");
});

test("a channel page keeps its place: /videos, /clips and /about are pages of a channel, not videos", () => {
  for (const path of ["somestreamer/videos", "somestreamer/clips", "somestreamer/about", "somestreamer/schedule"]) {
    const reason = why("https://www.twitch.tv/" + path);
    assert.ok(reason === "bad-id" || reason === "clip", path + " -> " + reason);
    assert.equal(key("https://www.twitch.tv/" + path), null, path + " is not a single video");
  }
});

console.log(`\nvideo-twitch-reserved (${passed} passed)`);
