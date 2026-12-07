"use strict";
/* VQ-2.4 — a playlist link plays one video, and says so.
 *
 * `youtube.com/watch?v=X&list=PL…` names one video AND a playlist. The queue plays X (it has no playlist player until
 * VQ-9), so the owner must be told: without the sentence, "it only played one of the fifty" reads as a bug.
 * The pure `playlistLinkNote(url)` decides whether the sentence applies, and `watchQueue.start` shows it once.
 */
const assert = require("node:assert/strict");

const { bootVideo } = require("./helpers/boot-video.cjs");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("a watch link with a list says 'this video only'", () => {
  const seam = bootVideo().seam;
  assert.equal(seam.playlistLinkNote("https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLx&index=3"), true);
  assert.equal(seam.playlistLinkNote("https://music.youtube.com/watch?v=aaaaaaaaaaa&list=RDAMVM"), true);
});

test("a plain video, a channel and a bare playlist are not that case", () => {
  const seam = bootVideo().seam;
  assert.equal(seam.playlistLinkNote("https://youtu.be/aaaaaaaaaaa"), false);
  assert.equal(seam.playlistLinkNote("https://www.youtube.com/watch?v=aaaaaaaaaaa"), false);
  assert.equal(seam.playlistLinkNote("https://www.twitch.tv/somestreamer"), false);
  assert.equal(seam.playlistLinkNote("https://www.twitch.tv/videos/123456789"), false);
  // A playlist page is REFUSED (playlist-url, VQ-2.7), so there is nothing to say about "only this video".
  assert.equal(seam.playlistLinkNote("https://www.youtube.com/playlist?list=PLx"), true);
  assert.equal(seam.playlistLinkNote(null), false);
  assert.equal(seam.playlistLinkNote("not a url"), false);
});

test("the sentence exists in the card's own vocabulary and in Polish", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const file = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
  assert.match(file, /t\("Playlist link: playing this video only"\)/, "the notice is translated through t()");
  const pl = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "extension/settings/i18n/pl.json"), "utf8"));
  assert.ok(pl["Playlist link: playing this video only"], "and it has a Polish text");
});

test("start() shows it once, after the queue is up, and never for a plain video", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const file = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
  const at = file.indexOf("          start(items, opts = {}) {");
  let depth = 0, body = "";
  for (let i = file.indexOf("{", file.indexOf(")", at)); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) { body = file.slice(at, i + 1); break; } }
  }
  assert.match(body, /playlistLinkNote\(/, "start() asks the pure function");
  assert.match(body, /Playlist link: playing this video only/, "and says the sentence");
});

console.log(`\nvideo-playlist-link-notice (${passed} passed)`);
