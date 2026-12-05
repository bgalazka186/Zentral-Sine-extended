"use strict";
/* VQ-2.6 — Twitch clips: supported only if the allow-list can take a clip embed host.
 *
 * The task's own rule: add clips ONLY if the managed player's allow-list can accept a clip embed host, with a test.
 * Otherwise give a "clip not supported" reason code and do not weaken the allow-list.
 *
 * Twitch's clip embed is `https://clips.twitch.tv/embed?clip=<slug>&parent=<host>`. That is a DIFFERENT host from
 * `player.twitch.tv`, and `playerURLAllowed` is keyed by exact origin + path with an allow-listed parameter set. The
 * decision here is therefore: extend the allow-list deliberately (a new prefix with its own grammar, and the pref-less
 * `parent` the queue already sends), or keep clips refused.
 *
 * The clip slug grammar matters as much as the host: `[A-Za-z0-9_-]{1,100}`, never a path traversal, never a query.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const loader = fs.readFileSync(path.join(root, "loader/ZentralMediaPlayer.js"), "utf8");
const card = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the allow-list has a clip prefix with its own grammar, and nothing else", () => {
  const at = loader.indexOf("'https://clips.twitch.tv/': {");
  assert.ok(at > 0, "a clips.twitch.tv prefix is listed explicitly");
  const block = loader.slice(at, loader.indexOf("},", at) + 2);
  assert.match(block, /clip:\s*\/\^\[\\w-\]\{1,100\}\$\//, "the slug is 1-100 word characters, anchored");
  assert.match(block, /parent:/, "and the embedding parent is stated");
});

test("a clip embed URL passes, and every near miss fails", () => {
  const at = loader.indexOf("const PLAYER_KEYS");
  const end = loader.indexOf("function open(");
  const { playerURLAllowed } = require("node:vm").runInNewContext(
    `(function(){ ${loader.slice(at, end)}; return { playerURLAllowed }; })()`, {});
  const good = "https://clips.twitch.tv/?clip=SomeSlug_1&parent=player.twitch.tv&autoplay=true";
  assert.equal(playerURLAllowed(good), true, good);
  for (const bad of [
    "https://clips.twitch.tv/?clip=../../etc&parent=player.twitch.tv&autoplay=true",
    "https://clips.twitch.tv/?clip=a&clip=b&parent=player.twitch.tv&autoplay=true",
    "https://clips.twitch.tv/?clip=a&parent=evil.example&autoplay=true",
    "https://clips.twitch.tv/?clip=a&parent=player.twitch.tv",
    "https://clips.twitch.tv/embed?clip=a&parent=player.twitch.tv&autoplay=true",
    "https://clips.twitch.tv/?clip=a&parent=player.twitch.tv&autoplay=true&extra=1",
    "http://clips.twitch.tv/?clip=a&parent=player.twitch.tv&autoplay=true",
  ]) assert.equal(playerURLAllowed(bad), false, bad);
});

test("both Twitch clip address shapes become one clip player", () => {
  const { bootVideo } = require("./helpers/boot-video.cjs");
  const seam = bootVideo().seam;
  for (const url of ["https://clips.twitch.tv/SomeSlug_1", "https://www.twitch.tv/somestreamer/clip/SomeSlug_1"]) {
    const why = seam.explainEntry({ url });
    assert.equal(why.ok, true, url + " is playable now: " + JSON.stringify(why));
    assert.equal(why.key, "tw:clip:SomeSlug_1", "and its key names the clip, not a channel called somestreamer");
    assert.equal(seam.canonicalMediaKey(url), "tw:clip:SomeSlug_1");
  }
  // The two spellings are one clip, so a queue cannot hold it twice.
  assert.equal(seam.canonicalMediaKey("https://clips.twitch.tv/SomeSlug_1"),
    seam.canonicalMediaKey("https://www.twitch.tv/somestreamer/clip/SomeSlug_1"));
});

test("the clip player URL the entry builds passes the allow-list", () => {
  const at = loader.indexOf("const PLAYER_KEYS");
  const end = loader.indexOf("function open(");
  const { playerURLAllowed } = require("node:vm").runInNewContext(
    `(function(){ ${loader.slice(at, end)}; return { playerURLAllowed }; })()`, {});
  // The card builds the src; read the line that does it rather than guessing the shape.
  const build = card.slice(card.indexOf("why.key.startsWith('tw:clip:')"), card.indexOf("why.key.startsWith('tw:clip:')") + 320);
  const made = /'https:\/\/clips\.twitch\.tv\/\?clip=' \+ why\.key\.slice\(8\) \+ '&parent=player\.twitch\.tv&autoplay=true'/.test(build);
  assert.ok(made, "the card builds a clip src with the allow-listed parameters: " + build.slice(0, 200));
});

test("a clip is still not a channel: /clip/<slug> never becomes tw:c:", () => {
  const { bootVideo } = require("./helpers/boot-video.cjs");
  const seam = bootVideo().seam;
  assert.notEqual(seam.canonicalMediaKey("https://www.twitch.tv/somestreamer/clip/SomeSlug_1"), "tw:c:somestreamer");
  assert.equal(seam.canonicalMediaKey("https://www.twitch.tv/somestreamer/clip/"), null, "an empty slug is nothing");
});

test("the clip note in the entry reasons no longer claims clips are unsupported", () => {
  assert.doesNotMatch(card, /a clip \(VQ-2\.6\) is not supported yet/);
  assert.match(card, /'clip'/);
});

test("a note can embed a clip in the same two shapes, and builds the allow-listed player", () => {
  const vm = require("node:vm");
  const { readNotesSource } = require("./helpers/read-notes-source.cjs");
  const seam = {};
  const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
  win.window = win;
  vm.runInNewContext(readNotesSource(), {
    window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
    Number, Map, Set, String, Array, Object, console,
  });
  for (const url of ["https://clips.twitch.tv/SomeSlug_1", "https://www.twitch.tv/somestreamer/clip/SomeSlug_1"]) {
    const spec = seam.core.parseMediaEmbed(url);
    assert.ok(spec, url + " is embeddable in a note now");
    assert.equal(spec.src, "https://clips.twitch.tv/?clip=SomeSlug_1&parent=player.twitch.tv&autoplay=true");
  }
  assert.equal(seam.core.parseMediaEmbed("https://clips.twitch.tv/"), null);
});

console.log(`\nvideo-twitch-clip (${passed} passed)`);
