"use strict";
/* VQ-1.1 — `videoseries` and `live_stream` are 11 characters, so they pass every `[\w-]{11}` id check.
 *
 * `https://www.youtube.com/embed/videoseries?list=PL…` (and `…/embed/live_stream?channel=…`) is not a video id: it is a
 * YouTube *player mode*. Building `…/embed/videoseries?autoplay=1` produces a player that loads and then shows an error,
 * and the queue treats that as "a video that did not start", so the row sits there with no explanation and the next
 * item never comes. The same literal walks past `playerURLAllowed` in the managed player, which is the second gate.
 *
 * Nothing here is allowed to be a guess: the three functions are lifted out of the real files (`watchEntry`,
 * `cleanPlayerSrc` from `additional/video/ZentralVideoPreview.uc.js`; `playerURLAllowed` plus its key table from
 * `loader/ZentralMediaPlayer.js`) and called. The valid cases in the same table are the regression half: a real id must
 * still become a player, or this "fix" would have broken every video.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const preview = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const player = fs.readFileSync(path.join(root, "loader/ZentralMediaPlayer.js"), "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** A balanced-brace slice of `function name(…) {` from a file. */
function functionSource(file, name) {
  const start = file.indexOf("function " + name + "(");
  assert.ok(start > 0, name + " is still in the file");
  let depth = 0;
  for (let i = file.indexOf("{", start); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(start, i + 1); }
  }
  throw new Error(name + " has no closing brace");
}

/** `watchEntry` with its one dependency (`watchFailed`) recorded instead of logged. */
function watchEntryWorld() {
  const refused = [];
  const sandbox = {
    URL,
    console: { warn() {}, log() {}, error() {} },
    watchFailed: (where, error) => refused.push({ where, error: String(error?.message || error || "") }),
  };
  vm.createContext(sandbox);
  // VQ-2.7: `watchEntry` now asks `explainEntry`, so the world carries the gate and the key it stands on — lifted from
  // the file, not re-implemented here (a copy would let the guard and its test drift apart).
  const keyStart = preview.indexOf("const MEDIA_KEY_YOUTUBE_MODES");
  const keyEnd = preview.indexOf("function explainEntry(item) {");
  const key = preview.slice(keyStart, keyEnd);
  const fn = vm.runInNewContext(
    "(function(){ var watchFailed = locals.watchFailed;" + constantsSource() + "\n" + key +
      functionSource(preview, "explainEntry") + "\n" + functionSource(preview, "entryDetail") + "\n" +
      // VQ-2.8: the entry's title is built by these two, so the world carries them.
      functionSource(preview, "placeholderTitle") + "\n" + functionSource(preview, "entryTitle") + "\n" +
      // VQ-2.3: the entry also reads a `t=`/`start=` time.
      functionSource(preview, "startSecondsFrom") + "\n" +
      functionSource(preview, "watchEntry") + "; return watchEntry; })()",
    { ...sandbox, locals: { watchFailed: sandbox.watchFailed } },
  );
  return { fn, refused };
}

/** The mode set and its predicate, exactly as the module declares them next to `watchEntry`. */
function constantsSource() {
  const start = preview.indexOf("const YOUTUBE_PLAYER_MODES = new Set(");
  assert.ok(start > 0, "the mode set is still declared next to watchEntry");
  const end = preview.indexOf("\n", preview.indexOf("const isYouTubePlayerMode", start));
  return preview.slice(start, end);
}

/** `cleanPlayerSrc` with `URL` and the mode set — its only two dependencies. */
function cleanSrc() {
  return vm.runInNewContext(
    "(function(){ var URL = locals.URL;" + constantsSource() + "\n" + functionSource(preview, "cleanPlayerSrc") +
      "; return cleanPlayerSrc; })()",
    { locals: { URL } },
  );
}

/** `playerURLAllowed` plus the `PLAYER_KEYS` table it reads, both from the loader. */
function allowedWorld() {
  const tableStart = player.indexOf("const PLAYER_KEYS = {");
  assert.ok(tableStart > 0, "PLAYER_KEYS is still in the loader");
  const tableEnd = player.indexOf("\n  };", tableStart) + "\n  };".length;
  const table = player.slice(tableStart, tableEnd);
  return vm.runInNewContext(
    "(function(){ " + table + "\n" + functionSource(player, "playerURLAllowed") + "\n return playerURLAllowed; })()",
    {},
  );
}

const MODE_URLS = [
  "https://www.youtube.com/embed/videoseries?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI",
  "https://www.youtube.com/embed/videoseries",
  "https://www.youtube.com/embed/live_stream?channel=UCBR8-60-B28hp2BmDPdntcQ",
  "https://www.youtube-nocookie.com/embed/videoseries?list=PL1234567890",
  "https://youtube.com/embed/live_stream",
  // The id-shaped path a user can paste directly: the 11-character literal sits where an id goes.
  "https://www.youtube.com/embed/videoseries",
];

test("a player-mode path is refused by watchEntry, with a reason", () => {
  const { fn, refused } = watchEntryWorld();
  for (const url of MODE_URLS) {
    const entry = fn({ url });
    assert.equal(entry, null, url + " must not become a queue entry");
  }
  assert.ok(refused.length >= MODE_URLS.length, "every refusal is reported (" + refused.length + " reasons)");
  // VQ-2.7 gave refusals a vocabulary, and a player mode is `bad-id`: the path is id-shaped and the id is not a video.
  // The old free-text reason ("not a video") was replaced by the code, so the assertion follows the code.
  assert.ok(
    refused.every((line) => line.where === "bad-id"),
    "the reason is the code, not a sentence: " + JSON.stringify(refused.map((r) => r.where)),
  );
});

test("the playlist list-only page and a channel page stay refused as before", () => {
  const { fn } = watchEntryWorld();
  assert.equal(fn({ url: "https://www.youtube.com/playlist?list=PL1234567890" }), null, "/playlist?list= is not a video");
  assert.equal(fn({ url: "https://www.youtube.com/@somechannel" }), null, "a channel handle is not a video");
});

test("a real id still becomes a player — the guard is a rejection, not a lock-out", () => {
  const { fn, refused } = watchEntryWorld();
  const cases = [
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"],
    ["https://youtu.be/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=30", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"],
  ];
  for (const [url, src] of cases) {
    const entry = fn({ url });
    assert.ok(entry, url + " must still be playable");
    assert.equal(entry.src, src, url + " builds the same src as before");
  }
  assert.deepEqual(refused, [], "no refusal for a valid id");
});

test("an id-shaped literal that is not an id is refused one word at a time", () => {
  // The check may not be a list of two magic strings forever: any 11-character player mode must not reach a player.
  // These are YouTube's own embed modes; a video id is base64url and these words are not.
  const { fn } = watchEntryWorld();
  for (const word of ["videoseries", "live_stream"]) {
    assert.equal(fn({ url: "https://www.youtube.com/embed/" + word }), null, word + " is a mode, not a video");
  }
});

test("cleanPlayerSrc refuses to build a player URL for a mode path", () => {
  const clean = cleanSrc();
  for (const url of [
    "https://www.youtube-nocookie.com/embed/videoseries?autoplay=1",
    "https://www.youtube-nocookie.com/embed/videoseries",
    "https://www.youtube-nocookie.com/embed/live_stream?autoplay=1",
  ]) {
    assert.equal(clean(url, false), null, url + " must not be turned into a player URL");
  }
  // And a real id is rebuilt exactly as before.
  assert.equal(
    clean("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&mute=1", false),
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1",
  );
});

test("the managed player's allow-list refuses a mode path — the second gate", () => {
  const allowed = allowedWorld();
  for (const src of [
    "https://www.youtube-nocookie.com/embed/videoseries?autoplay=1",
    "https://www.youtube-nocookie.com/embed/live_stream?autoplay=1",
    "https://www.youtube-nocookie.com/embed/videoseries?autoplay=1&list=PL123",
  ]) {
    assert.equal(allowed(src), false, src + " must fail the allow-list");
  }
  assert.equal(allowed("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"), true,
    "a real id with autoplay is still the one shape the player accepts");
});

test("the refusal is announced once, not as a returning error loop", () => {
  const { fn, refused } = watchEntryWorld();
  fn({ url: "https://www.youtube.com/embed/videoseries" });
  fn({ url: "https://www.youtube.com/embed/videoseries" });
  assert.equal(refused.length, 2, "one reason per refused item, so 'N of M cannot be played' can count them");
});

console.log(`\nvideo-embed-id-guard (${passed} passed)`);
